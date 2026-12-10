import type {
  BrowserCapabilities,
  SensorManager as ISensorManager,
  SensorProvider,
  SensorStatusSnapshot,
  VideoDeviceInfo,
} from '../contracts';

export function detectBrowserCapabilities(): BrowserCapabilities {
  const hasWindow = typeof window !== 'undefined';
  const hasNavigator = typeof navigator !== 'undefined';

  let hasWebGL2 = false;
  let hasRequestVideoFrameCallback = false;
  if (typeof document !== 'undefined') {
    try {
      hasWebGL2 = Boolean(document.createElement('canvas').getContext('webgl2'));
      hasRequestVideoFrameCallback = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    } catch {
      hasWebGL2 = false;
    }
  }

  return {
    hasMediaDevices: Boolean(hasNavigator && navigator.mediaDevices?.getUserMedia),
    hasWebWorker: typeof Worker !== 'undefined',
    hasOffscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    hasMediaStreamTrackProcessor:
      typeof globalThis !== 'undefined' && 'MediaStreamTrackProcessor' in globalThis,
    hasRequestVideoFrameCallback,
    hasWebGL2,
    hasWebGPU: Boolean(hasNavigator && 'gpu' in navigator),
    hasSpeechRecognition: Boolean(
      hasWindow && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)
    ),
    hardwareConcurrency:
      hasNavigator && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : 4,
  };
}

function stopMediaStreamTracks(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.onended = null;
    try {
      track.stop();
    } catch {
      // ignora erro de track já encerrada
    }
  }
}

export class SensorManager implements ISensorManager {
  readonly capabilities: BrowserCapabilities;
  private videoStream: MediaStream | null = null;
  private audioStream: MediaStream | null = null;
  private readonly providers = new Map<string, SensorProvider>();
  private status: SensorStatusSnapshot;
  private readonly onStatusChange?: (snapshot: SensorStatusSnapshot) => void;

  /** Contadores de geração para invalidar qualquer getUserMedia pendente após stop() ou nova chamada. */
  private cameraGen = 0;
  private micGen = 0;
  private disposed = false;
  private deviceChangeBound = false;

  private readonly handleDeviceChange = (): void => {
    if (this.disposed) return;
    const videoTrack = this.videoStream?.getVideoTracks()[0];
    if (videoTrack && videoTrack.readyState === 'ended') {
      this.handleExternalCameraEnd('Dispositivo de vídeo desconectado.');
    }
    const audioTrack = this.audioStream?.getAudioTracks()[0];
    if (audioTrack && audioTrack.readyState === 'ended') {
      this.handleExternalMicEnd('Dispositivo de áudio desconectado.');
    }
  };

  constructor(options?: { onStatusChange?: (snapshot: SensorStatusSnapshot) => void }) {
    this.capabilities = detectBrowserCapabilities();
    this.onStatusChange = options?.onStatusChange;
    this.status = {
      cameraPermission: 'unknown',
      microphonePermission: 'unknown',
      cameraPhase: 'idle',
      microphonePhase: 'idle',
      cameraActive: false,
      microphoneActive: false,
      activeDeviceId: null,
      resolution: null,
      actualStreamFps: null,
      lastError: null,
    };

    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.addEventListener === 'function'
    ) {
      navigator.mediaDevices.addEventListener('devicechange', this.handleDeviceChange);
      this.deviceChangeBound = true;
    }
  }

  getStatus(): SensorStatusSnapshot {
    return { ...this.status };
  }

  async listVideoDevices(): Promise<readonly VideoDeviceInfo[]> {
    if (!this.capabilities.hasMediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return [];
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'videoinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Câmera ${idx + 1}`,
      }));
  }

  async startCamera(options?: {
    deviceId?: string;
    width?: number;
    height?: number;
    frameRate?: number;
  }): Promise<MediaStream | null> {
    if (this.disposed) return null;
    if (!this.capabilities.hasMediaDevices) {
      const error = 'API navigator.mediaDevices.getUserMedia indisponível neste navegador.';
      this.patchStatus({
        cameraPermission: 'error',
        cameraPhase: 'idle',
        cameraActive: false,
        lastError: error,
      });
      throw new Error(error);
    }

    const requestGen = ++this.cameraGen;
    stopMediaStreamTracks(this.videoStream);
    this.videoStream = null;

    this.patchStatus({
      cameraPhase: 'initializing',
      cameraActive: false,
      resolution: null,
      actualStreamFps: null,
      lastError: null,
    });

    const videoConstraints: MediaTrackConstraints = {
      width: { ideal: options?.width ?? 640 },
      height: { ideal: options?.height ?? 360 },
      frameRate: { ideal: options?.frameRate ?? 30, max: 30 },
      facingMode: options?.deviceId ? undefined : 'user',
      deviceId: options?.deviceId ? { exact: options.deviceId } : undefined,
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false,
      });

      if (this.disposed || requestGen !== this.cameraGen) {
        stopMediaStreamTracks(stream);
        return null;
      }

      this.videoStream = stream;
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings();

      if (track) {
        track.onended = () => {
          if (this.videoStream === stream && requestGen === this.cameraGen) {
            this.handleExternalCameraEnd('Stream da webcam encerrada externamente.');
          }
        };
      }

      this.patchStatus({
        cameraPermission: 'granted',
        cameraPhase: 'active',
        cameraActive: true,
        activeDeviceId: settings?.deviceId ?? options?.deviceId ?? null,
        resolution:
          settings?.width && settings?.height
            ? { width: settings.width, height: settings.height }
            : null,
        actualStreamFps: typeof settings?.frameRate === 'number' ? settings.frameRate : null,
        lastError: null,
      });

      return stream;
    } catch (err) {
      if (this.disposed || requestGen !== this.cameraGen) {
        return null;
      }

      const isDenied =
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      const message = err instanceof Error ? err.message : String(err);

      this.patchStatus({
        cameraPermission: isDenied ? 'denied' : 'error',
        cameraPhase: 'idle',
        cameraActive: false,
        resolution: null,
        actualStreamFps: null,
        lastError: message,
      });
      throw err;
    }
  }

  stopCamera(): void {
    this.cameraGen++;
    if (this.status.cameraPhase !== 'idle' || this.videoStream !== null) {
      this.patchStatus({ cameraPhase: 'stopping' });
      stopMediaStreamTracks(this.videoStream);
      this.videoStream = null;
      this.patchStatus({
        cameraPhase: 'idle',
        cameraActive: false,
        resolution: null,
        actualStreamFps: null,
      });
    }
  }

  async startMicrophone(): Promise<MediaStream | null> {
    if (this.disposed) return null;
    if (!this.capabilities.hasMediaDevices) {
      const error = 'API de microfone indisponível neste navegador.';
      this.patchStatus({
        microphonePermission: 'error',
        microphonePhase: 'idle',
        microphoneActive: false,
        lastError: error,
      });
      throw new Error(error);
    }

    const requestGen = ++this.micGen;
    stopMediaStreamTracks(this.audioStream);
    this.audioStream = null;

    this.patchStatus({
      microphonePhase: 'initializing',
      microphoneActive: false,
      lastError: null,
    });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });

      if (this.disposed || requestGen !== this.micGen) {
        stopMediaStreamTracks(stream);
        return null;
      }

      this.audioStream = stream;
      const track = stream.getAudioTracks()[0];
      if (track) {
        track.onended = () => {
          if (this.audioStream === stream && requestGen === this.micGen) {
            this.handleExternalMicEnd('Stream do microfone encerrada externamente.');
          }
        };
      }

      this.patchStatus({
        microphonePermission: 'granted',
        microphonePhase: 'active',
        microphoneActive: true,
        lastError: null,
      });

      return stream;
    } catch (err) {
      if (this.disposed || requestGen !== this.micGen) {
        return null;
      }
      const isDenied =
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      const message = err instanceof Error ? err.message : String(err);

      this.patchStatus({
        microphonePermission: isDenied ? 'denied' : 'error',
        microphonePhase: 'idle',
        microphoneActive: false,
        lastError: message,
      });
      throw err;
    }
  }

  stopMicrophone(): void {
    this.micGen++;
    if (this.status.microphonePhase !== 'idle' || this.audioStream !== null) {
      this.patchStatus({ microphonePhase: 'stopping' });
      stopMediaStreamTracks(this.audioStream);
      this.audioStream = null;
      this.patchStatus({
        microphonePhase: 'idle',
        microphoneActive: false,
      });
    }
  }

  getActiveVideoStream(): MediaStream | null {
    return this.videoStream;
  }

  getActiveAudioStream(): MediaStream | null {
    return this.audioStream;
  }

  registerProvider(provider: SensorProvider): void {
    if (!this.disposed) this.providers.set(provider.id, provider);
  }

  unregisterProvider(id: string): void {
    this.providers.delete(id);
  }

  async disposeAll(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.stopCamera();
    this.stopMicrophone();

    if (
      this.deviceChangeBound &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.removeEventListener === 'function'
    ) {
      navigator.mediaDevices.removeEventListener('devicechange', this.handleDeviceChange);
      this.deviceChangeBound = false;
    }

    const providers = [...this.providers.values()];
    this.providers.clear();
    for (const provider of providers) {
      try {
        await provider.dispose();
      } catch {
        // descarte garantido de todos os providers mesmo sob falha
      }
    }
  }

  private handleExternalCameraEnd(reason: string): void {
    stopMediaStreamTracks(this.videoStream);
    this.videoStream = null;
    this.patchStatus({
      cameraPhase: 'idle',
      cameraActive: false,
      resolution: null,
      actualStreamFps: null,
      lastError: reason,
    });
  }

  private handleExternalMicEnd(reason: string): void {
    stopMediaStreamTracks(this.audioStream);
    this.audioStream = null;
    this.patchStatus({
      microphonePhase: 'idle',
      microphoneActive: false,
      lastError: reason,
    });
  }

  private patchStatus(partial: Partial<SensorStatusSnapshot>): void {
    this.status = { ...this.status, ...partial };
    this.onStatusChange?.(this.getStatus());
  }
}
