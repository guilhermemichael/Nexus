# TEST-REPORT — Suíte de Validação e Evidências Reais

## Ambiente de Execução Validado

- **SO / Runtime:** Windows, Node `v26.14.0`, npm `11.21.3` (`npm.cmd`)
- **Tooling:** TypeScript `5.8.3`, Vitest `3.2.7`, Vite `6.4.6`
- **Dependências 3D / Física / Visão verificadas:** `three@0.187.0`, `@types/three@0.187.0`, `@dimforge/rapier3d-compat@0.21.0`, `@mediapipe/tasks-vision@0.10.18`
- **Git:** tag `genesis-checkpoint` em `main` (`5389719`) e desenvolvimento em `feat/operation-ascension`

---

## Cobertura da Suíte Automatizada (`20/20` testes aprovados)

### 1. `tests/core/hardening-and-pipeline.test.ts` (`11` testes — GENESIS preservada)

| Grupo | Casos Cobertos |
| --- | --- |
| **SensorManager** | `stopCamera()` durante `getUserMedia` pendente, descarte de stream obsoleta, chamadas concorrentes, `disposeAll()` idempotente, encerramento externo do microfone |
| **TelemetryEngine** | Separação `requestedSensors` vs. `activeSensors`, FPS real, expiração automática por TTL |
| **ActionRegistry** | Rejeição de `toString` (protótipo), payload não-objeto, validação de cor hex, isolamento por `moduleId`, execução sanitizada |
| **PerformanceManager** | Adaptação estritamente monotônica em perfil custom baixo, proteção contra `NaN`/`Infinity` |
| **NexusCore** | Rollback transacional em falha de `onActivate` |
| **Perception / Fusion / FSM** | `OneEuroFilter`, rejeição de duplicados/fora de ordem, distância aspect-corrected, desempate de lateralidade, `PINCH` com debounce/histerese, `activeDurationMs > 0` e `Watchdog` |

### 2. `tests/spatial/ascension.test.ts` (`9` testes — Operation ASCENSION)

| Grupo | Casos Cobertos |
| --- | --- |
| **Hardening Assíncrono & Telemetria** | Rollback completo quando `NexusCore.dispose()` ocorre durante `activatePlugin()` assíncrono; separação estrita `telemetrySource` (`test-playback` → `none` após TTL) e medição de `physicsStepTimeMs` |
| **ResourceManager** | Reference counting para recursos compartilhados e descarte idempotente ao atingir refCount `0` |
| **PhysicsWorld (Rapier Real)** | Inicialização concorrente, `dispose()` durante `initialize()`, gravidade/colisão com piso, clamp de arremesso (`<= 14 m/s`), limiar controlado `>= 6%` na reconstrução de colisor + anti-interpenetração, consistência temporal de `ForceFieldManager` entre `15 Hz` e `30 Hz` (< 2% de variação) |
| **TransformController & Sessões** | Seleção por raycasting (`POINT`), preservação de grab offset (zero salto), bloqueio de objeto, imunidade de `TWO_HAND_SCALE`/`TWO_HAND_ROTATE` à troca de seleção, cancelamento por watchdog/tracking-lost/remoção de objeto com restauração garantida do modo cinemático |
| **Integração Real (11 Ações + 5 Experiências)** | Alternância entre todas as 5 experiências, transições de estado da `Energy Sphere` (`DORMANT` → `CHARGING` → `PROJECTILE`) e execução real das 11 ações (`spawnObject`, `setMaterial`, `setObjectColor`, `setObjectScale`, `setGravity`, `setLightColor`, `spawnParticles`, `setParticleBehavior`, `applyForce` impulse + continuous, `removeObject`, `resetScene`) diretamente sobre `SceneManager` + `PhysicsWorld` + `ActionRegistry` |

---

## Registro Consolidado de Execução

- [x] `npm.cmd run check:wasm` — OK (`@mediapipe/tasks-vision@0.10.18`)
- [x] `npm.cmd run typecheck` — **0 erros** (`tsc --noEmit`)
- [x] `npm.cmd test` — **20/20 aprovados** (`2` arquivos de teste)
- [x] `npm.cmd run build` — OK (`vite v6.4.6`, `77` módulos)
- [x] Validação no navegador em `http://localhost:5173` — **Physics Playground 3D (5 experiências, 11 ações, Modo Imersivo, Launcher, `60.0 FPS / 16.7 ms` em `Object Manipulation` pós-otimização glass, `Physics Step 0.2 ms`, 0 erros de console/rede)**
- [x] Validação no navegador em `http://localhost:5173` — **Test Playback** (em `Physics Playground 3D` e `Perception Lab`, com identificação explícita `TEST PLAYBACK — DADOS SINTÉTICOS`)
- [ ] Validação manual em `http://localhost:5173` — **Webcam física ao vivo (Intel i5-1335U / Iris Xe)** *(pendente de execução presencial do usuário; checklist de 8 itens disponível no Perception Lab)*
