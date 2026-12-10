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

function post(msg: VisionWorkerOutboundMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    workerScope.postMessage(msg, transfer);
  } else {
    workerScope.postMessage(msg);
  }
}

async function createLandmarker(
  wasmBaseUrl: string,
  handModelUrl: string,
  numHands: 1 | 2,
  preferredDelegate: 'GPU' | 'CPU'
): Promise<{ instance: HandLandmarker; delegateUsed: 'GPU' | 'CPU' }> {
  const vision = await FilesetResolver.forVisionTasks(wasmBaseUrl);
  const delegates: ('GPU' | 'CPU')[] =
    preferredDelegate === 'GPU' ? ['GPU', 'CPU'] : ['CPU'];

  let lastError: unknown = null;
  for (const delegate of delegates) {
    try {
      const instance = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: handModelUrl, delegate },
        runningMode: 'VIDEO',
        numHands,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.5,
      });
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
    post({ type: 'STATUS', state: 'loading-model', detail: 'Carregando MediaPipe HandLandmarker...' });
    try {
      landmarker?.close();
      landmarker = null;
      const { instance, delegateUsed } = await createLandmarker(
        msg.wasmBaseUrl,
        msg.handModelUrl,
        msg.numHands,
        msg.delegate
      );
      landmarker = instance;
      lastVideoTimestampMs = 0;
      post({
        type: 'STATUS',
        state: 'ready',
        detail: `HandLandmarker pronto (${delegateUsed})`,
        delegateUsed,
      });
    } catch (err) {
      post({
        type: 'ERROR',
        message: `Falha ao inicializar HandLandmarker: ${err instanceof Error ? err.message : String(err)}`,
        recoverable: true,
      });
      post({ type: 'STATUS', state: 'error' });
    }
    return;
  }

  if (msg.type === 'UPDATE_CONFIG') {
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
      post({ type: 'STATUS', state: 'terminated' });
    }
    return;
  }

  if (msg.type === 'PROCESS_FRAME') {
    const { bitmap, frameId, sourceImageWidth, sourceImageHeight, browserFrameAcquiredEpochMs } = msg;
    try {
      if (!landmarker) return;

      const inferenceStartEpochMs = sharedClock.nowEpochMs();
      const videoTs = Math.max(Math.round(performance.now()), lastVideoTimestampMs + 1);
      lastVideoTimestampMs = videoTs;

      const result = landmarker.detectForVideo(bitmap, videoTs);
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
