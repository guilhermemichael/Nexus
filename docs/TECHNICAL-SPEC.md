# TECHNICAL-SPEC — NEXUS v0.1

## 1. Stack e Paridade de Dependências

| Pacote | Versão alvo (`package.json`) | Papel |
| --- | --- | --- |
| `@mediapipe/tasks-vision` | `0.10.18` (fixada) | Runtime principal de visão computacional (HandLandmarker) |
| `react` / `react-dom` | `^19.0.0` | Camada de shell, painéis e controles discretos |
| `typescript` | `5.8.3` | Tipagem estrita (`strict`, `noUnusedLocals`, `noUnusedParameters`) |
| `vite` | `^6.2.0` | Bundler, dev server com headers COOP/COEP e ESM Workers |
| `vitest` | `^3.0.9` | Suíte de testes unitários e regressão |
| `three` | `^0.174.0` | Preparado para Etapa 04 (SpatialEngine 3D) |
| `@dimforge/rapier3d-compat` | `^0.14.0` | Preparado para Etapa 04 (Physics World WASM) |
| `@google/genai` | `^1.0.0` | Preparado para Etapa 05 (AI Director com function calling) |

> **Regra de paridade WASM:** a constante `MEDIAPIPE_TASKS_VISION_VERSION` em `src/core/perception/VisionWorkerClient.ts` deve ser idêntica à versão instalada de `@mediapipe/tasks-vision`. Execute `npm run check:wasm` sempre que alterar essa dependência.

## 2. Sincronização Temporal (`src/core/time/Clock.ts`)

`performance.now()` é relativo ao início de cada contexto de execução (Main Thread vs. Web Worker) e não pode ser comparado diretamente entre threads. O NEXUS ancora todos os timestamps em:

```ts
epochMs = performance.timeOrigin + performance.now()
```

com guarda monotônica (`SharedClock`). Cada `NexusFrame` preserva separadamente:
- `browserFrameAcquiredEpochMs`: instante em que o navegador disponibilizou o frame (não é a exposição física do sensor CMOS).
- `inferenceStartEpochMs` / `inferenceEndEpochMs`: janela efetiva do `detectForVideo` no Worker.
- `fusionCompleteEpochMs`: conclusão da fusão e arbitragem no Main Thread.

## 3. Segurança do `ActionRegistry`

- Schemas de parâmetros armazenados em objetos sem protótipo (`Object.create(null)`).
- Verificação estrita de chaves próprias via `Object.hasOwn` e bloqueio explícito de `__proto__`, `constructor` e `prototype`.
- Validação de tipos `string` (com `maxLength`), `number` (finito, `min`/`max`), `boolean`, `enum`, `color` (`#RGB`/`#RRGGBB`) e `objectId` (`^[a-zA-Z0-9_-]{1,64}$`).
- Autorização por `moduleId`, limite de taxa deslizante (`maxExecutionsPer10s`), timeout por ação (`Promise.race`) e log de auditoria.

## 4. Perfis de Desempenho e Adaptação Monotônica

| Preset | Render FPS | Inference FPS | Captura | Partículas | Pixel Ratio | Sombras |
| --- | --- | --- | --- | --- | --- | --- |
| `eco` | 30 | 15 | 480×270 | 400 | 1.0 | Off |
| `balanced` | 60 | 24 | 640×360 | 900 | 1.25 | On |
| `performance` | 60 | 30 | 640×360 | 600 | 1.0 | Off |
| `ultra` | 60 | 30 | 960×540 | 2500 | 2.0 | On |

A adaptação automática diferencia sobrecarga de renderização (reduz efeitos/pixelRatio/partículas) de sobrecarga de inferência (reduz `targetInferenceFps`) e garante **monotonicidade estrita**: um downgrade jamais aumenta o custo de um parâmetro customizado abaixo do piso de preset.
