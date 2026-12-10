# ARCHITECTURE — NEXUS Human Interaction Engine

## 1. Princípios Arquiteturais

1. **Núcleo Agnóstico de Interface (`src/core/`):** nenhuma classe do núcleo importa React, DOM visual (exceto `SensorManager`/`FrameScheduler` em interfaces de captura) ou Three.js.
2. **Desacoplamento Inferência × Renderização × UI:**
   - **Capture/Scheduler Loop:** regido por `requestVideoFrameCallback` (fallback `requestAnimationFrame`) com *backpressure* estrito (máximo 1 frame em voo no Worker).
   - **Inference Loop:** executado em Web Worker dedicado (`handTracking.worker.ts`) com `@mediapipe/tasks-vision` (fallback automático `GPU → CPU`).
   - **Fusion & Interaction Pipeline:** síncrono sobre `RawPerceptionResult`, produzindo contratos canônicos `NexusFrame` com buffers reutilizáveis (`pooled-ephemeral`).
   - **Render Loop:** `requestAnimationFrame` dedicado no `ManipulationStage` (alvo até 60 FPS), lendo referências mutáveis sem disparar reconciliação do React.
   - **UI Loop:** `setInterval` a 10 Hz para *snapshots* de telemetria, Gesture Inspector e Event Console.
3. **Runtime Único de Visão Computacional na v0.1:** apenas `@mediapipe/tasks-vision`, evitando competição por contextos WebGL e estouro de memória WASM em Intel Iris Xe / 8 GB RAM.
4. **Arquitetura Orientada a Plugins (`ExperiencePlugin`):** cada experiência declara `requiredSensors` e registra/remove suas próprias ações no `ActionRegistry` por `moduleId`.

---

## 2. Diagrama de Fluxo de Dados

```text
Webcam (MediaStream)
   │
   ▼
SensorManager (gerações monotônicas, permissões, encerramento seguro)
   │
   ▼
FrameScheduler (rVFC + createImageBitmap + backpressure)
   │  [Transferable ImageBitmap]
   ▼
HandTrackingWorker (MediaPipe Tasks Vision — GPU→CPU fallback)
   │  [Transferable Float32Array landmarks + timestamps ancorados em timeOrigin]
   ▼
SensorFusionEngine (1€ Filter, aspect-ratio, trackId estável, desempate de lateralidade)
   │  [NexusFrame canônico]
   ▼
InteractionEngine (FSM 8 gestos: IDLE→CANDIDATE→ACTIVE→COOLDOWN + Watchdog)
   │  [GestureEventPayload: START / UPDATE / END / CANCEL]
   ▼
NexusEventBus ──► ManipulationStage (Canvas 60Hz) / Futuro SpatialEngine (Three.js + Rapier)
   │
   ├──► TelemetryEngine (métricas reais com expiração TTL e funil de frames)
   └──► ActionRegistry (validação estrita para futuro AI Director / Gemini)
```

---

## 3. Preparação para Modalidades Futuras

O contrato `NexusFrame` já contempla sem quebra de API:
- `body: BodyState` (Pose Landmarker 33 pontos + visibilidade)
- `face: FaceState` (headPose + 52 blendshapes ARKit-compatíveis)
- `gaze: GazeState` (ponto normalizado probabilístico, erro angular estimado, fixação e estado de calibração)
- `environment: EnvironmentState` (objetos detectados e caixas delimitadoras)

Todas as modalidades não implementadas na v0.1 retornam explicitamente `provenance: 'unavailable'` e estado `'planned'` na telemetria.
