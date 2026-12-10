# WORKER-PROTOCOL — Comunicação Main Thread ↔ Vision Worker

## 1. Mensagens Inbound (`Main → Worker`)

| `type` | Payload | Transferables |
| --- | --- | --- |
| `INIT` | `wasmBaseUrl`, `handModelUrl`, `numHands`, `delegate` | — |
| `PROCESS_FRAME` | `frameId`, `sourceImageWidth`, `sourceImageHeight`, `browserFrameAcquiredEpochMs`, `bitmap` | `[bitmap]` (`ImageBitmap`) |
| `UPDATE_CONFIG` | `numHands?` | — |
| `DISPOSE` | — | — |

## 2. Mensagens Outbound (`Worker → Main`)

| `type` | Payload | Transferables |
| --- | --- | --- |
| `STATUS` | `state`, `detail?`, `delegateUsed?` | — |
| `RESULT` | `RawPerceptionResult` (`landmarks`, `worldLandmarks`, `handedness`, `handednessScore`, timestamps) | buffers dos `Float32Array` |
| `ERROR` | `message`, `recoverable` | — |

## 3. Garantias de Memória, Backpressure e Fallback

1. **Backpressure estrito:** `VisionWorkerClient` mantém flag `inFlight`. Enquanto um frame estiver em processamento, `FrameScheduler` descarta frames novos, incrementa `funnel.droppedByScheduler` e evita crescimento de fila.
2. **Descarte determinístico de VRAM:** `bitmap.close()` é chamado tanto quando `submitFrame` rejeita o frame no Main Thread quanto no bloco `finally` do Worker após `detectForVideo`.
3. **Fallback `GPU → CPU`:** se `HandLandmarker.createFromOptions` falhar com delegate `GPU` (ex: contexto WebGL indisponível no Worker), o Worker tenta automaticamente `CPU` e reporta o delegate efetivo em `STATUS.delegateUsed`.
4. **Separação semântica de score:** `handednessScore` é explicitamente identificado como score do classificador de lateralidade (`origin: 'handedness-classifier-score'`), não como confiança global dos 21 landmarks.
