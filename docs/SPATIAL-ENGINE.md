# SPATIAL-ENGINE — Arquitetura da Camada Tridimensional (`src/spatial/`)

## 1. Princípio de Desacoplamento

O **NEXUS Core** (`src/core/`) mantém **zero dependências** de `three`, `@dimforge/rapier3d-compat` ou `react`. A camada espacial (`src/spatial/`) consome exclusivamente os contratos canônicos produzidos pelo núcleo (`NexusFrame`, `GestureEventPayload`, `PerformanceProfile`, `ActionRegistry`).

## 2. Mapa Modular e Decisões de Consolidação

Para maximizar coesão e evitar fragmentação artificial, componentes estreitamente acoplados foram consolidados por domínio:

| Diretório / Arquivo | Componentes Exportados | Responsabilidade |
| --- | --- | --- |
| `src/spatial/types.ts` | `SpatialObjectDescriptor`, `TransformSession`, `SpatialMetrics`, `InteractionTerminationReason` | Contratos internos de cena, sessões de transformação e métricas espaciais. |
| `src/spatial/resources/ResourceManager.ts` | `ResourceManager`, `ResourceLifecycle` | Reference counting para geometrias, materiais e texturas compartilhadas; limpeza idempotente de listeners e render targets. |
| `src/spatial/camera/CameraSystem.ts` | `CameraController`, `CameraCalibration`, `CoordinateMapper` | Câmera perspectiva com presets (`front`, `elevated`, `orbital`), órbita convencional e projeção de coordenadas monoculares sobre planos explícitos de manipulação. |
| `src/spatial/lighting/LightingSystem.ts` | `LightingManager`, `EnvironmentLighting` | Iluminação autoral (Key Cyan, Rim Violet, Hemisphere Ice/Obsidian) e resolução adaptativa de shadow maps. |
| `src/spatial/materials/MaterialRegistry.ts` | `MaterialRegistry` | Presets `glass`, `metal`, `emissive`, `wireframe`, `obsidian-matte` e `fresnel-energy` (GLSL). |
| `src/spatial/physics/PhysicsWorld.ts` | `PhysicsWorld`, `ColliderManager`, `ForceFieldManager`, `PhysicsDebugRenderer` | Mundo Rapier WASM 0.21.0 em fixed timestep 60 Hz, reconstrução controlada de colisores, campos de força contínuos e wireframe de depuração. |
| `src/spatial/particles/ParticleEngine.ts` | `ParticleEngine`, `ParticleEmitter`, `ParticleFieldController` | Pool de `BufferGeometry` + shader GLSL aditivo com `1.0 - smoothstep(0.05, 0.5, d)`. |
| `src/spatial/scene/SceneSystem.ts` | `GeometryFactory`, `SpatialObject`, `ObjectRegistry`, `SceneManager` | Dono único da coerência entre malhas Three.js, geometrias cacheadas e corpos Rapier. |
| `src/spatial/interaction/InteractionSystem.ts` | `SpatialCursor`, `RaycastingService`, `SelectionManager`, `InteractionArbitrator`, `TransformController` | Raycasting, bloqueio de objetos por sessão, preservação de grab offset (zero saltos) e cancelamento global/individual. |
| `src/spatial/audio/SpatialAudioEngine.ts` | `SpatialAudioEngine`, `ProceduralSoundEngine` | Síntese Web Audio API sob consentimento/interação (silenciada por padrão). |
| `src/spatial/renderer/SpatialRenderer.ts` | `SpatialRenderer`, `RenderLoop`, `RenderingPipeline`, `AdaptiveQualityController`, `PostProcessingManager`, `ViewportManager` | Único `WebGLRenderer`, recuperação de `webglcontextlost` e adaptação de qualidade ao perfil ativo. |

## 3. Sessões de Transformação e Arbitragem

Cada interação espacial (`grab`, `two-hand-scale`, `two-hand-rotate`) cria uma `TransformSession` vinculada ao `objectId` de origem:
- **Imunidade a troca de seleção:** alterar `SelectionManager.select(...)` durante `TWO_HAND_SCALE` ou `TWO_HAND_ROTATE` não transfere a sessão para outro objeto nem deixa corpos presos em modo cinemático.
- **Grab offset preservado:** ao iniciar `PINCH`/`GRAB`, calcula-se o offset entre o centro do objeto e a projeção inicial da mão sobre o plano do objeto, eliminando saltos visuais.
- **Cancelamento garantido:** sessões são encerradas e corpos restaurados para `Dynamic` (velocidade zero em cancelamentos) em `tracking-lost`, `watchdog`, `camera-stopped`, `experience-switch`, `source-switch`, `object-removed`, `scene-reset`, `module-dispose`, `engine-error` e `render-interrupted`.
- **Realismo monocular:** `CoordinateMapper` projeta o espaço canônico `[-1, 1]` sobre um plano perpendicular à câmera com pseudo-profundidade limitada (`depthRangeMeters = 1.8`), nunca declarando reconstrução 3D métrica absoluta.
