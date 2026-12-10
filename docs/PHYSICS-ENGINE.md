# PHYSICS-ENGINE — Integração Rapier WASM (`src/spatial/physics/PhysicsWorld.ts`)

## 1. Motor e Dependência Real

- **Biblioteca:** `@dimforge/rapier3d-compat@0.21.0` (WASM embutido no módulo JS para compatibilidade direta com Vite 6 sem plugins extras de WASM).
- **Ciclo de Vida Assíncrono Seguro:** `PhysicsWorld.initialize()` usa guarda geracional (`initGen`) e promessa deduplicada (`initPromise`). Se `dispose()` ocorrer enquanto `await RAPIER.init()` estiver pendente, nenhum mundo órfão é instanciado.

## 2. Fixed Timestep e Interpolação Visual

- **Passo físico fixo:** `fixedStepSec = 1 / 60` (`16.6667 ms`).
- **Proteção contra *spiral of death*:** `maxSubsteps = 4` e clamp de `frameDeltaSec <= 0.1s`.
- **Interpolação visual:** cada corpo armazena `prevPos/currPos` e `prevRot/currRot`; `syncMeshInterpolated(id, mesh, alpha)` aplica `lerpVectors` e `slerpQuaternions`, mantendo movimentação suave independente do alinhamento entre render e substep.

## 3. Estratégia de Manipulação, Arremesso e Colisores

1. **Manipulação estável:** ao iniciar uma sessão de transformação, o corpo dinâmico muda temporariamente para `KinematicPositionBased` (`beginKinematicControl`). Ao concluir (`END`), retorna a `Dynamic` com velocidade linear filtrada exponencialmente e limitada a **`maxThrowSpeed = 14 m/s`**. Em cancelamento (`CANCEL`), retorna com velocidade zero.
2. **Escala bimanual controlada (`ColliderManager.updateScaleControlled`):**
   - Evita recriar colisores a cada frame exigindo variação relativa `>= 6%` (ou `forceCommit = true` no encerramento da sessão).
   - Preserva atrito, restituição, velocidade linear/angular e ajusta massa proporcionalmente (`baseMass * scale^1.5`, limitada a `[0.2, 80]`).
   - Impede interpenetração com o piso (`y = 0`) elevando o corpo acima de `estimateHalfHeight(geometry, scale) + 0.02`.
3. **Separação de forças contínuas e impulsos (`ForceFieldManager`):**
   - Eventos de gesto (`OPEN_PALM`, campos das mãos no `GravityLaboratory`) e a ação `applyForce(mode="continuous")` registram campos com TTL (`expiresAtEpochMs`) no `ForceFieldManager`.
   - Os campos são integrados **estritamente dentro de cada substep fixo `1/60s`**, garantindo equivalência física (< 2% de variação validada em teste automatizado) entre taxas de inferência de 15 Hz e 30 Hz.
   - `applyForce(mode="impulse")` aplica impulso instantâneo em `N·s` (`applyImpulse`), distinguindo semanticamente impulso de força contínua (`N`).
4. **Limites do ambiente e depuração:** paredes/chão/teto invisíveis delimitam o laboratório (`x ∈ [-6, 6]`, `y ∈ [0, 7]`, `z ∈ [-5, 5]`), e `PhysicsDebugRenderer` expõe os wireframes reais via `world.debugRender()`.
