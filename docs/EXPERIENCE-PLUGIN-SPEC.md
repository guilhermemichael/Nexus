# EXPERIENCE-PLUGIN-SPEC — Contrato de Módulos e Experiências Espaciais

## 1. Dois Níveis de Extensibilidade

1. **Módulos da Plataforma (`ExperiencePlugin` em `src/core/contracts/engine.ts`):**
   - Registrados no `NexusCore` (`perception-lab`, `physics-playground`, e módulos futuros planejados).
   - Declaram `requiredSensors`, `status: 'implemented' | 'planned'` e ciclo de vida transacional (`onActivate`, `onDeactivate`, `onFrame`) com guarda geracional contra `dispose()` concorrente.
   - Compartilham um único `NexusSessionController` na UI (mesmo `NexusCore`, webcam, `VisionWorker`, `FrameScheduler` e `TestPlaybackProvider`).

2. **Experiências Espaciais (`SpatialExperience` em `src/modules/physics-playground/contracts.ts`):**
   - Orquestradas por `ExperienceRegistry` e `ExperienceController` sobre o **mesmo** `SpatialRenderer`, `SceneManager`, `PhysicsWorld` e `ParticleEngine`.
   - Contrato obrigatório:
     - Metadados: `id`, `name`, `description`, `requiredSensors`.
     - Ciclo de vida: `initialize(ctx)`, `activate(ctx)`, `update(dtSec, frame, ctx)`, `onGestureEvent(evt, ctx)`, `deactivate(ctx)`, `reset(ctx)`, `dispose(ctx)`.
     - Telemetria local: `getState()`, `getMetrics()`.

## 2. Transição Segura entre Experiências

Ao executar `ExperienceController.switchTo(nextId)`:
1. Bloqueia trocas concorrentes (`switching = true`).
2. Cancela todas as sessões ativas em `TransformController.cancelAllSessions('experience-switch')`.
3. Limpa campos de força contínuos (`physics.forceFields.clear()`), seleção e áudio hum.
4. Desativa a experiência anterior mantendo seus recursos em estado `initialized` (permitindo reativação sem recriação desnecessária; descarte permanente ocorre somente em `dispose()`).

## 3. Ações Espaciais AI-Director Ready (`ActionRegistry`)

O `PhysicsPlaygroundModule` registra 11 ações reais vinculadas diretamente ao `SceneManager` e `PhysicsWorld` (`spawnObject`, `removeObject`, `setMaterial`, `setObjectColor`, `setObjectScale`, `setGravity`, `setLightColor`, `spawnParticles`, `setParticleBehavior`, `applyForce`, `resetScene`). Todas:
- Possuem validação estrita de schema, limites numéricos, cores hexadecimais e proteção contra *prototype pollution*.
- Rejeitam execução quando o módulo está descartado ou quando o objeto alvo está bloqueado por uma transformação gestual ativa.
- São removidas automaticamente por `core.actions.unregisterByModule(moduleId)` ao desativar ou encerrar o módulo.
