import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type {
  RawHandDetection,
  VisionWorkerInboundMessage,
  VisionWorkerOutboundMessage,
} from '../contracts';
import { sharedClock } from '../time/Clock';

interface DedicatedWorkerScopeLike {
  onmessage: ((event: MessageEvent<VisionWorkerInboundMessage>) => void | Promise<void>) | null;
  postMessage(message: VisionWorkerOutboundMessage, transfer?: Transferable[]): void;
}

const workerScope = globalThis as unknown as DedicatedWorkerScopeLike;

let landmarker: HandLandmarker | null = null;
let lastVideoTimestampMs = 0;
let activeDelegate: 'GPU' | 'CPU' | null = null;
let cachedVision: { wasmLoaderPath: string; wasmBinaryPath: string } | null = null;
let cachedModelBytes: Uint8Array | null = null;
let cachedNumHands: 1 | 2 = 2;
let cachedMinDetection = 0.5;
let cachedMinPresence = 0.5;
let cachedMinTracking = 0.5;
let gpuFallbackAttempted = false;

function post(msg: VisionWorkerOutboundMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    workerScope.postMessage(msg, transfer);
  } else {
    workerScope.postMessage(msg);
  }
}

const ALLOWED_WASM_LOADER_PATH =
  /^\/mediapipe\/\d+\.\d+\.\d+\/wasm\/vision_wasm(?:_nosimd)?_internal\.js$/;

/**
 * Pré-carrega o script clássico do Emscripten (`vision_wasm_internal.js` / `vision_wasm_nosimd_internal.js`)
 * dentro de um Module Worker (`type: 'module'`) sem usar `importScripts()`.
 * Restrito estritamente a assets estáticos versionados na mesma origem (allowlist).
 */
async function ensureModuleFactoryLoaded(wasmLoaderPath: string): Promise<void> {
  const g = globalThis as unknown as { ModuleFactory?: unknown };
  if (typeof g.ModuleFactory === 'function') return;

  const parsed = new URL(wasmLoaderPath, self.location.origin);
  if (parsed.origin !== self.location.origin || !ALLOWED_WASM_LOADER_PATH.test(parsed.pathname)) {
    throw new Error(
      `Origem ou caminho não autorizado para loader WASM: ${parsed.href}`
    );
  }

  const resp = await fetch(parsed.href, { credentials: 'same-origin' });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ao carregar WASM loader (${wasmLoaderPath}).`);
  }
  const contentType = resp.headers.get('content-type') ?? '';
  const scriptText = await resp.text();
  if (contentType.includes('text/html') || scriptText.trimStart().startsWith('<')) {
    throw new Error(
      `WASM loader retornou HTML em vez de JavaScript (${wasmLoaderPath}). Verifique regras de rewrite/hosting.`
    );
  }

  // vision_wasm_internal.js declara `var ModuleFactory = (() => { ... })();` e nunca chama importScripts()
  const evaluate = new Function(
    `${scriptText}\nreturn typeof ModuleFactory === 'function' ? ModuleFactory : undefined;`
  ) as () => unknown;
  const factory = evaluate();
  if (typeof factory !== 'function') {
    throw new Error(`ModuleFactory não foi definido ao avaliar ${wasmLoaderPath}.`);
  }
  g.ModuleFactory = factory;
}

async function fetchModelBuffer(handModelUrl: string): Promise<Uint8Array> {
  const resp = await fetch(handModelUrl, { credentials: 'same-origin' });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ao carregar modelo HandLandmarker (${handModelUrl}).`);
  }
  const contentType = resp.headers.get('content-type') ?? '';
  if (contentType.includes('text/html')) {
    throw new Error(`Modelo .task retornou HTML em vez de binário (${handModelUrl}).`);
  }
  const buf = new Uint8Array(await resp.arrayBuffer());
  if (buf.byteLength < 100_000) {
    throw new Error(`Arquivo de modelo inválido ou truncado (${buf.byteLength} bytes).`);
  }
  return buf;
}

async function createLandmarkerWithDelegate(
  vision: { wasmLoaderPath: string; wasmBinaryPath: string },
  modelBytes: Uint8Array,
  delegate: 'GPU' | 'CPU'
): Promise<HandLandmarker> {
  // Passa wasmLoaderPath vazio pois ModuleFactory já foi carregado via fetch() (evita importScripts())
  return HandLandmarker.createFromOptions(
    {
      wasmLoaderPath: '',
      wasmBinaryPath: vision.wasmBinaryPath,
    },
    {
      baseOptions: {
        // Clona o buffer pois o runtime WASM pode transferir/consumir o TypedArray internamente
        modelAssetBuffer: modelBytes.slice(),
        delegate,
      },
      runningMode: 'VIDEO',
      numHands: cachedNumHands,
      minHandDetectionConfidence: cachedMinDetection,
      minHandPresenceConfidence: cachedMinPresence,
      minTrackingConfidence: cachedMinTracking,
    }
  );
}

async function initializeLandmarker(
  wasmBaseUrl: string,
  handModelUrl: string,
  numHands: 1 | 2,
  preferredDelegate: 'GPU' | 'CPU'
): Promise<{ instance: HandLandmarker; delegateUsed: 'GPU' | 'CPU' }> {
  cachedNumHands = numHands;
  gpuFallbackAttempted = false;

  post({
    type: 'STATUS',
    state: 'loading-model',
    detail: `Carregando MediaPipe WASM (${wasmBaseUrl})...`,
  });

  const vision = await FilesetResolver.forVisionTasks(wasmBaseUrl);
  await ensureModuleFactoryLoaded(vision.wasmLoaderPath);

  // Verifica que o .wasm está acessível e não foi reescrito para HTML
  const wasmHead = await fetch(vision.wasmBinaryPath, { method: 'HEAD', credentials: 'same-origin' });
  if (!wasmHead.ok) {
    throw new Error(`HTTP ${wasmHead.status} ao verificar binário WASM (${vision.wasmBinaryPath}).`);
  }
  const wasmCt = wasmHead.headers.get('content-type') ?? '';
  if (wasmCt.includes('text/html')) {
    throw new Error(`Binário WASM retornou text/html (${vision.wasmBinaryPath}). Verifique rewrites.`);
  }

  post({
    type: 'STATUS',
    state: 'loading-model',
    detail: `Baixando modelo HandLandmarker (${handModelUrl})...`,
  });

  const modelBytes = await fetchModelBuffer(handModelUrl);
  cachedVision = vision;
  cachedModelBytes = modelBytes;

  const delegates: ('GPU' | 'CPU')[] =
    preferredDelegate === 'GPU' ? ['GPU', 'CPU'] : ['CPU'];

  let lastError: unknown = null;
  for (const delegate of delegates) {
    try {
      post({
        type: 'STATUS',
        state: 'loading-model',
        detail: `Inicializando HandLandmarker (delegate ${delegate})...`,
      });
      const instance = await createLandmarkerWithDelegate(vision, modelBytes, delegate);
      return { instance, delegateUsed: delegate };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

workerScope.onmessage = async (event: MessageEvent<VisionWorkerInboundMessage>): Promise<void> => {
  const msg = event.data;

  if (msg.type === 'INIT') {
    try {
      landmarker?.close();
      landmarker = null;
      activeDelegate = null;

      const { instance, delegateUsed } = await initializeLandmarker(
        msg.wasmBaseUrl,
        msg.handModelUrl,
        msg.numHands,
        msg.delegate
      );
      landmarker = instance;
      activeDelegate = delegateUsed;
      lastVideoTimestampMs = 0;

      post({
        type: 'STATUS',
        state: 'ready',
        detail: `HandLandmarker pronto (${delegateUsed})`,
        delegateUsed,
      });
    } catch (err) {
      const message = `Falha ao inicializar HandLandmarker: ${err instanceof Error ? err.message : String(err)}`;
      post({ type: 'ERROR', message, recoverable: true });
      post({ type: 'STATUS', state: 'error', detail: message });
    }
    return;
  }

  if (msg.type === 'UPDATE_CONFIG') {
    if (msg.numHands) cachedNumHands = msg.numHands;
    if (landmarker && msg.numHands) {
      try {
        await landmarker.setOptions({ numHands: msg.numHands });
      } catch (err) {
        post({
          type: 'ERROR',
          message: `Falha ao atualizar config do worker: ${err instanceof Error ? err.message : String(err)}`,
          recoverable: true,
        });
      }
    }
    return;
  }

  if (msg.type === 'DISPOSE') {
    try {
      landmarker?.close();
    } finally {
      landmarker = null;
      activeDelegate = null;
      cachedModelBytes = null;
      cachedVision = null;
      post({ type: 'STATUS', state: 'terminated' });
    }
    return;
  }

  if (msg.type === 'PROCESS_FRAME') {
    const { bitmap, frameId, sourceImageWidth, sourceImageHeight, browserFrameAcquiredEpochMs } = msg;
    try {
      if (!landmarker) {
        post({
          type: 'ERROR',
          message: `Frame #${frameId} recebido antes do HandLandmarker estar pronto.`,
          recoverable: true,
        });
        return;
      }

      const inferenceStartEpochMs = sharedClock.nowEpochMs();
      const videoTs = Math.max(Math.round(performance.now()), lastVideoTimestampMs + 1);
      lastVideoTimestampMs = videoTs;

      let result;
      try {
        result = landmarker.detectForVideo(bitmap, videoTs);
      } catch (detectErr) {
        // Fallback automático GPU -> CPU se o delegate GPU falhar no primeiro frame em WebGL/OffscreenCanvas
        if (activeDelegate === 'GPU' && !gpuFallbackAttempted && cachedVision && cachedModelBytes) {
          gpuFallbackAttempted = true;
          try {
            landmarker.close();
            landmarker = await createLandmarkerWithDelegate(cachedVision, cachedModelBytes, 'CPU');
            activeDelegate = 'CPU';
            post({
              type: 'STATUS',
              state: 'ready',
              detail: 'Fallback automático GPU → CPU ativado na inferência',
              delegateUsed: 'CPU',
            });
            const retryTs = Math.max(Math.round(performance.now()), lastVideoTimestampMs + 1);
            lastVideoTimestampMs = retryTs;
            result = landmarker.detectForVideo(bitmap, retryTs);
          } catch (cpuErr) {
            throw cpuErr;
          }
        } else {
          throw detectErr;
        }
      }

      const inferenceEndEpochMs = sharedClock.nowEpochMs();

      const hands: RawHandDetection[] = [];
      const transferables: Transferable[] = [];
      const count = result.landmarks?.length ?? 0;

      for (let i = 0; i < count; i++) {
        const lmList = result.landmarks[i];
        if (!lmList || lmList.length !== 21) continue;

        const lmArray = new Float32Array(21 * 3);
        for (let j = 0; j < 21; j++) {
          lmArray[j * 3] = lmList[j].x;
          lmArray[j * 3 + 1] = lmList[j].y;
          lmArray[j * 3 + 2] = lmList[j].z;
        }
        transferables.push(lmArray.buffer);

        let worldArray: Float32Array | null = null;
        const wList = result.worldLandmarks?.[i];
        if (wList && wList.length === 21) {
          worldArray = new Float32Array(21 * 3);
          for (let j = 0; j < 21; j++) {
            worldArray[j * 3] = wList[j].x;
            worldArray[j * 3 + 1] = wList[j].y;
            worldArray[j * 3 + 2] = wList[j].z;
          }
          transferables.push(worldArray.buffer);
        }

        const cat = result.handedness?.[i]?.[0];
        const rawLabel = (cat?.categoryName ?? 'Right').toLowerCase();
        const handedness = rawLabel === 'left' ? 'left' : 'right';
        const handednessScore =
          typeof cat?.score === 'number' && Number.isFinite(cat.score) ? cat.score : 0;

        hands.push({
          handedness,
          handednessScore,
          landmarks: lmArray,
          worldLandmarks: worldArray,
        });
      }

      post(
        {
          type: 'RESULT',
          payload: {
            frameId,
            sourceImageWidth,
            sourceImageHeight,
            browserFrameAcquiredEpochMs,
            inferenceStartEpochMs,
            inferenceEndEpochMs,
            hands,
          },
        },
        transferables
      );
    } catch (err) {
      post({
        type: 'ERROR',
        message: `Erro na inferência do frame #${frameId}: ${err instanceof Error ? err.message : String(err)}`,
        recoverable: true,
      });
    } finally {
      bitmap.close();
    }
  }
};
