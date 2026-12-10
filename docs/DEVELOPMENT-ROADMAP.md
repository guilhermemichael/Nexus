# DEVELOPMENT-ROADMAP — NEXUS Human Interaction Engine

## Concluído e Validado Localmente

- [x] **Etapa 01 + 01.1 (Operation GENESIS):** Foundation Hardening (`NexusCore` com guarda geracional contra `dispose()` assíncrono, contratos canônicos, `SensorManager` concorrente, `TelemetryEngine` com `telemetrySource` + TTL + `physicsStepTimeMs`, `ActionRegistry` seguro, `PerformanceManager` monotônico, `SharedClock`).
- [x] **Etapa 02 (Perception):** `HandTrackingWorker` (`@mediapipe/tasks-vision@0.10.18` com fallback GPU→CPU), `FrameScheduler` com backpressure, `TestPlaybackProvider`.
- [x] **Etapa 03 (Understanding):** `OneEuroFilter`, `SensorFusionEngine` com aspect-ratio, `trackId` contínuo e desempate de lateralidade, `InteractionEngine` com FSM de 8 gestos e Watchdog, **NEXUS Perception Lab**.
- [x] **Etapa 04 (Operation ASCENSION):**
  - `src/spatial/`: `SpatialRenderer`, `SceneManager`, `ObjectRegistry`, `GeometryFactory`, `CameraController`, `CoordinateMapper`, `LightingManager`, `MaterialRegistry`, `PhysicsWorld` (Rapier WASM 0.21 + `ColliderManager` + `ForceFieldManager` em fixed 60 Hz + `PhysicsDebugRenderer`), `ParticleEngine` (GLSL corrigido), `TransformController` (sessões bloqueadas + grab offset + 10 motivos de cancelamento), `ResourceManager` (ref-counting), `SpatialAudioEngine`.
  - `src/modules/physics-playground/`: `PhysicsPlaygroundModule`, `ExperienceController`, 5 experiências reais (`Object Manipulation`, `Particle Field`, `Energy Sphere`, `Gravity Laboratory`, `Orbital System`) e 11 ações espaciais reais no `ActionRegistry`.
  - `src/ui/`: `NexusApplicationShell`, `NexusSessionController` compartilhado, `ExperienceLauncher`, `PhysicsPlaygroundView`, `SpatialViewport`, inspetores e `Immersive Mode`.

---

## Próximas Etapas

### Etapa 05 — AI Director (`src/core/intelligence/`)
- Conectar `@google/genai` via proxy seguro (sem expor API keys no bundle do cliente).
- Gerar declarações de *function calling* diretamente de `ActionRegistry.listDefinitions('physics-playground')` usando as **11 ações espaciais já implementadas e testadas**.
- Enviar `SpatialSceneContext` enxuto (módulo ativo, objeto selecionado, resumo de objetos, gravidade, gestos ativos) + comando de texto/voz opcional, preservando operação 100% local quando o Gemini estiver offline.

### Etapa 06 — Expansão Multimodal no Mesmo `NexusCore`
1. **Motion Capture (`PoseLandmarker`):** popular `NexusFrame.body` (33 landmarks) + retargeting glTF/BVH (**Motion Studio** + integração com **MotionCraft**).
2. **Face Tracking (`FaceLandmarker`):** popular `NexusFrame.face` (Face Mesh + 52 blendshapes).
3. **Eye Tracking Probabilístico:** calibração de 9 pontos, *Look + Pinch* e mapas de calor (**Attention Lab**).
4. **Computer Vision & Vision Lab:** detecção de objetos, segmentação e profundidade sob demanda.

### Etapa 07 — Recording, Otimizações de Bundle e Ecossistema
- Code-splitting lazy de módulos 3D/Rapier (`manualChunks` / `React.lazy`).
- `SessionRecorder` em IndexedDB com timeline reproduzível sem vídeo bruto.
- **Spatial OS**, **Spatial Sculpt**, **Air Instruments**, **Motion Arcade**, **Gesture Builder**, **Digital Twin** e **NEXUS SDK**.
