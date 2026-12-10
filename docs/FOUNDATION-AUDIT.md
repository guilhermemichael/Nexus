# FOUNDATION-AUDIT — Registro de Auditorias e Correções Aplicadas

Este documento consolida todas as falhas reproduzidas nas auditorias externas e estáticas desde a Etapa 01 até a Operação GENESIS, com a respectiva correção implementada no código-fonte deste pacote.

## 1. Achados da Auditoria Externa (Etapa 01.1 — Foundation Hardening)

| # | Componente | Falha Reproduzida | Correção Aplicada |
| --- | --- | --- | --- |
| 1 | `SensorManager` | `stopCamera()` durante `getUserMedia` pendente não impedia ativação posterior da stream | Contadores de geração `cameraGen`/`micGen`; streams obsoletas são encerradas imediatamente ao resolver; proteção simétrica no microfone; `disposeAll()` idempotente |
| 2 | `TelemetryEngine` | Sensor listado em `requiredSensors` aparecia como ativo mesmo com câmera desligada; FPS não expirava | Separação explícita `requestedSensors` vs. `activeSensors` (`active`/`producing`); expiração TTL configurável (`metricTtlMs`); funil completo de frames |
| 3 | `ActionRegistry` | `key in def.parameters` aceitava propriedades herdadas do protótipo (ex: `toString`) | `Object.create(null)` + `Object.hasOwn` + bloqueio de `__proto__`/`constructor`/`prototype` + validação de cor/ID/módulo/rate-limit/timeout |
| 4 | `PerformanceManager` | Downgrade aumentava parâmetros customizados baixos (ex: 5→12 FPS, 100→300 partículas) | Adaptação estritamente monotônica com `Math.min(current, reduced)`, separação de gargalo render × inferência e sanitização de `NaN`/`Infinity` |
| 5 | `NexusCore` | Falha em `onActivate` deixava plugin marcado como ativo ou ações órfãs | Ativação transacional com rollback completo (`unregisterByModule`, cancelamento de gestos, retorno a `idle`) e bloqueio de transições concorrentes |

## 2. Achados da Auditoria GENESIS (Compilação TS 5.8.3 + Runtime)

| # | Componente | Falha Identificada | Correção Aplicada |
| --- | --- | --- | --- |
| 6 | `handTracking.worker.ts` + `tsconfig.json` | Conflito `lib: ["DOM", "WebWorker"]` fazia `self.postMessage` falhar em TS estrito | Removido `"WebWorker"` de `tsconfig.json` e criada interface dedicada `DedicatedWorkerScopeLike` sobre `globalThis` |
| 7 | `SensorFusionEngine.ts` | Campo `lastFusionEpochMs` escrito e nunca lido (`TS6133`) | Campo removido; controle de oclusão migrado para timeline determinística `raw.inferenceEndEpochMs` |
| 8 | `ActionRegistry.ts` | Destructuring `const { execute: _exec, ...meta } = def` gerava risco de `TS6133` em `noUnusedLocals: true` | Substituído por cópia explícita dos metadados públicos |
| 9 | `GestureStateMachine.ts` | `activeDurationMs` permanecia sempre `0` durante `UPDATE` | Adicionado `lastUpdateEpochMs` para cálculo real `lastUpdateEpochMs - activeStartEpochMs` |
| 10 | `InteractionEngine.ts` | Debounce usava wall-clock em vez da timeline do sinal | Migrado para `frame.temporal.inferenceEndEpochMs` |
| 11 | `ManipulationStage.ts` + `NexusPerceptionLab.tsx` | Estado residual de gesto/objeto ao interromper câmera ou Test Playback | Adicionado `clearInteractionState()` e cancelamento imediato de gestos ativos ao parar captura/playback |

## 3. Achados da Auditoria Pré-Empacotamento (4 Fixes Finais)

| # | Componente | Falha Identificada | Correção Aplicada |
| --- | --- | --- | --- |
| 12 | `src/styles/nexus.css` | Reset global corrompido por formatação Markdown (`- { ... }`) | Restaurado para `* { box-sizing: border-box; margin: 0; padding: 0; }` |
| 13 | `NexusPerceptionLab.tsx` | `<video style={{ display: 'none' }} />` pode suspender decodificação e `rVFC` no Chromium | Substituído por `position: 'fixed', width: 1, height: 1, opacity: 0, pointerEvents: 'none'` |
| 14 | `package.json` + `VisionWorkerClient.ts` | Risco de divergência ou versão inexistente de `@mediapipe/tasks-vision` vs. URL WASM | Fixada versão real `0.10.18` em ambos + script `npm run check:wasm` (`scripts/check-wasm-parity.mjs`) |
| 15 | `SensorFusionEngine.ts` | Colisão de lateralidade (ambas mãos classificadas como `'right'` ou `'left'`) ocultava uma mão no `InteractionEngine` | Implementado `disambiguateHandednessCollisions` com critério geométrico em `x_display`, flag `handednessDisambiguated` e teste de regressão dedicado |

## 4. Achados da Validação Executável Local (Antigravity)

| # | Componente | Falha Identificada | Correção Aplicada |
| --- | --- | --- | --- |
| 16 | `InteractionEngine.ts` | `TS7053` em `tsc --noEmit` ao indexar `signals[gType]` porque `SINGLE_HAND_GESTURES` estava tipado como `GestureType[]` | Criado `SingleHandGestureType` e estreitados `SINGLE_HAND_GESTURES`, `exclusiveGroup` e `dominantActive` |
| 17 | `TestPlaybackProvider.ts` + `NexusPerceptionLab.tsx` | Trocar modo visual (ex.: `SKELETON`) durante `Test Playback` dessincronizava o botão de parada (dependia de `mode === 'TEST_PLAYBACK'`) | Adicionado `isRunning()` em `TestPlaybackProvider` e estado `testPlaybackActive` dedicado na UI |
| 18 | `NexusPerceptionLab.tsx` | `clearLiveInteraction()` não resetava o `SensorFusionEngine`, podendo manter slots/filtros residuais na troca entre playback e câmera | Adicionado `fusionRef.current?.reset()` em `clearLiveInteraction()` |

## 5. Achados da Validação Operation ASCENSION (Ciclo de Vida, Browser & Performance)

| # | Componente | Falha Identificada | Correção Aplicada |
| --- | --- | --- | --- |
| 19 | `NexusCore.ts` | `dispose()` durante `activatePlugin()` assíncrono podia deixar ações/plugin em estado inconsistente | Guarda geracional `activationGen` + rastreamento de `pendingPluginId` com rollback garantido |
| 20 | `PhysicsPlaygroundModule.ts` | `ResourceLifecycle` único marcado como `disposed` em `onDeactivate()` impedia reativação ao voltar do Perception Lab | Substituído por `activeSessionLifecycle` recriado em `onActivate()` e `ExperienceController.deactivateActive()` preservando experiências inicializadas |
| 21 | `NexusApplicationShell.tsx` | **React 19 StrictMode** descartava `NexusSessionController` criado em `useRef` durante render e reutilizava a instância já descartada na 2ª montagem (canvas preto + ações não registradas) | Instanciação e descarte de `NexusSessionController` movidos para dentro de `useEffect` com estado React |
| 22 | `MaterialRegistry.ts` + `SpatialRenderer.ts` | `MeshPhysicalMaterial.transmission: 0.68` ativo em `balanced` disparava 2º render pass completo, limitando `Object Manipulation` a `10.0 FPS (100 ms)` | `transmission` multi-pass restrito a `ultra`; vidro físico single-pass com `clearcoat: 1.0` nos demais perfis elevou o FPS medido para **`60.0 FPS (16.7 ms)`** |
