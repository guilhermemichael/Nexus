# TEST-REPORT — Suíte de Validação e Estado de Execução

## Status Honesto de Execução

- **Ambiente de validação local (Antigravity / Windows):** Node `v26.14.0`, npm `11.21.3`, TypeScript `5.8.3`, Vitest `3.2.7`, Vite `6.4.6`.
- **Achados corrigidos durante a validação:**
  1. `src/core/interaction/InteractionEngine.ts(196,31)`: erro `TS7053` ao indexar `signals[gType]` com `GestureType` largo (`SINGLE_HAND_GESTURES` estreitado para `SingleHandGestureType`).
  2. `src/core/perception/TestPlaybackProvider.ts` + `src/ui/NexusPerceptionLab.tsx`: adicionado `isRunning()` e estado dedicado `testPlaybackActive` para evitar dessincronização ao trocar modos visuais (ex.: `SKELETON`) durante o Test Playback.
  3. `src/ui/NexusPerceptionLab.tsx`: adicionado `fusionRef.current?.reset()` em `clearLiveInteraction()` para evitar estado residual de slots/filtros ao alternar entre webcam e Test Playback.
- **Pendente de validação humana com hardware físico:** captura real com webcam local (Iris Xe) — mantida explicitamente desmarcada abaixo.

---

## Cobertura da Suíte Automatizada (`tests/core/hardening-and-pipeline.test.ts`)

| Grupo | Casos de Teste Implementados |
| --- | --- |
| **2.1 SensorManager** | `stopCamera()` durante `getUserMedia` pendente; descarte imediato de stream obsoleta; chamadas concorrentes de `startCamera()`; `disposeAll()` idempotente; encerramento externo do microfone (`track.onended`) |
| **2.2 TelemetryEngine** | Separação `requestedSensors` vs. `activeSensors`; cálculo real de FPS; expiração automática de métricas (`isInferenceStreamStale`, `inferenceFps: null`) após TTL |
| **2.3 ActionRegistry** | Rejeição de `toString` (propriedade herdada); rejeição de payload não-objeto; validação estrita de cor hex; isolamento por `moduleId`; execução válida sanitizada |
| **2.4 PerformanceManager** | Garantia de degradação estritamente monotônica em perfil customizado baixo (`5 FPS`, `100` partículas, `0.75` pixelRatio); proteção contra `NaN` e `Infinity` |
| **2.6 NexusCore** | Ativação transacional com rollback completo quando `onActivate` falha (remoção de ações órfãs, retorno a `idle`, zero sensores ativos falsos) |
| **Etapas 02 & 03** | Redução de jitter e reset por gap longo no `OneEuroFilter`; rejeição de frames duplicados e fora de ordem; distância corrigida por `aspectRatio`; conversão display→interaction; desempate de colisão de lateralidade; reconhecimento de `PINCH` com debounce/histerese + `activeDurationMs > 0` + manipulação de objeto + cancelamento por `Watchdog` |

---

## Registro de Execução Local (Preencher no Antigravity / Máquina Local)

Execute os comandos abaixo e cole os resultados nesta seção:

```bash
npm install
npm run check:wasm
npm run typecheck
npm test
npm run build
```

- [x] `npm run check:wasm` — OK (`[NEXUS] Paridade JS/WASM verificada: @mediapipe/tasks-vision@0.10.18`)
- [x] `npm run typecheck` — 0 erros (`tsc --noEmit`)
- [x] `npm test` — `11 passed (11)` em `10ms` (`tests/core/hardening-and-pipeline.test.ts`)
- [x] `npm run build` — bundle gerado sem erros (`vite v6.4.6`, `48 modules`, `752ms`; `handTracking.worker` `135.63 kB`, `index.js` `301.35 kB` / `91.73 kB` gzip)
- [x] Validação no navegador em `http://localhost:5173` — **Test Playback** (0 erros de console/rede, `Render FPS 60.0`, `Inference FPS ~30.7`, detecção ativa de `TWO_HAND_SCALE`/`TWO_HAND_ROTATE`/`OPEN_PALM`, manipulação do artefato `SCALE 1.88x | ROT 15°`, troca para `SKELETON` mantendo playback ativo e parada limpa)
- [ ] Validação manual em `http://localhost:5173` — **Webcam ao vivo (Iris Xe)** *(requer teste físico do usuário)*
