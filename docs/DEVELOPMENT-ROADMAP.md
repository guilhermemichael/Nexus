# DEVELOPMENT-ROADMAP — NEXUS Human Interaction Engine

## Status Atual: v0.1 — Operation GENESIS (Concluída no Código-Fonte)

- [x] **Etapa 01 + 01.1:** Foundation Hardening (`NexusCore`, contratos canônicos, `SensorManager` concorrente, `TelemetryEngine` com TTL, `ActionRegistry` seguro, `PerformanceManager` monotônico, `SharedClock`).
- [x] **Etapa 02:** Perception Engine (`HandTrackingWorker` com MediaPipe Tasks Vision + fallback GPU→CPU, `FrameScheduler` com backpressure, `TestPlaybackProvider`).
- [x] **Etapa 03:** Understanding (`OneEuroFilter`, `SensorFusionEngine` com aspect-ratio, `trackId` contínuo e desempate de lateralidade, `InteractionEngine` com FSM de 8 gestos e Watchdog).
- [x] **Interface Inicial:** NEXUS Perception Lab (6 modos operacionais, feedback visual por gesto, manipulação de objeto virtual + partículas, inspetores recolhíveis a 10 Hz).

---

## Próximas Etapas (Prontas para Execução no Antigravity)

### Etapa 04 — Spatial Engine 3D & Physics Playground (`src/spatial/` + `src/modules/physics-playground/`)
- Implementar `SceneManager`, `ObjectRegistry`, `MaterialManager`, `LightingManager` em Three.js.
- Integrar `@dimforge/rapier3d-compat` (corpos rígidos, colisões, gravidade dinâmica, arremesso por velocidade da mão).
- Implementar `SpatialCursor`, `Raycaster` sobre plano/volume de manipulação e `ParticleEngine` GPU-friendly.
- Construir os sub-experimentos do **Physics Playground**: Object Manipulation, Particle Field, Energy Sphere, Gravity Laboratory e Orbital System.

### Etapa 05 — AI Director (`src/core/intelligence/`)
- Conectar `@google/genai` (via proxy backend/serverless para proteger credenciais, nunca chave exposta em produção).
- Gerar declarações de *function calling* diretamente de `ActionRegistry.listDefinitions(activeModuleId)`.
- Registrar as 9 ferramentas iniciais (`setMaterial`, `setObjectColor`, `setObjectScale`, `setGravity`, `setLightColor`, `spawnObject`, `spawnParticles`, `setParticleBehavior`, `resetScene`).
- Integrar captura de voz opcional (`SpeechRecognition` / áudio sob demanda) mantendo funcionamento 100% offline dos recursos locais.

### Etapa 06 — Expansão Multimodal no Mesmo `NexusCore`
1. **Motion Capture (`PoseLandmarker`):** popular `NexusFrame.body` (33 pontos) + retargeting para avatares glTF/GLB e exportação JSON/CSV/BVH (**Motion Studio** + ponte para **MotionCraft**).
2. **Face Tracking (`FaceLandmarker`):** popular `NexusFrame.face` (malha facial + 52 blendshapes).
3. **Eye Tracking Probabilístico:** calibração individual de 9 pontos, cone de atenção (*Look + Pinch*) e mapas de calor (**Attention Lab**).
4. **Computer Vision & Vision Lab:** detecção de objetos, segmentação e profundidade sob demanda.

### Etapa 07 — Recording, SDK e Ecossistema
- `SessionRecorder` em IndexedDB com timeline reproduzível sem vídeo bruto.
- **Spatial OS**, **Spatial Sculpt**, **Air Instruments**, **Motion Arcade**, **Gesture Builder** e **NEXUS SDK**.
