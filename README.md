# NEXUS — Human Interaction Engine (v0.1 Proof of Core)

**PERCEIVE. UNDERSTAND. INTERACT.**
*Your body is the interface.*

NEXUS é uma plataforma modular de computação espacial e interação humano-computador multimodal para navegador, construída em TypeScript estrito com núcleo 100% agnóstico de React/UI e pipeline de visão computacional desacoplado em Web Workers.

Esta entrega (**v0.1 — Operation GENESIS**) implementa a fundação endurecida (`src/core/`), a percepção manual ao vivo via `@mediapipe/tasks-vision`, o motor de fusão sensorial com **One Euro Filter**, a máquina de estados finitos de gestos com histerese/watchdog e a primeira interface funcional (**NEXUS Perception Lab**).

---

## Requisitos e Hardware de Referência

- **Node.js:** >= 20.x (recomendado 22 LTS)
- **Navegador:** Chromium (Chrome/Edge) com WebGL2, Web Workers e `getUserMedia`
- **Hardware de referência:** Intel Core i5-1335U, Intel Iris Xe Graphics, 8 GB RAM, Windows 11, webcam convencional (sem GPU dedicada)

## Execução Local (Passo a Passo)

```bash
# 1. Entrar no diretório do projeto
cd nexus

# 2. (Recomendado) Confirmar versões mais recentes no registro npm antes de instalar
npm view @mediapipe/tasks-vision version
npm view @dimforge/rapier3d-compat version
npm view @google/genai version

# 3. Instalar dependências
npm install

# 4. Verificar paridade entre @mediapipe/tasks-vision e a URL WASM no Worker
npm run check:wasm

# 5. Verificação estrita de tipos (TypeScript 5.8.3)
npm run typecheck

# 6. Executar suíte automatizada de testes (Vitest)
npm test

# 7. Validar build de produção
npm run build

# 8. Iniciar servidor local de desenvolvimento
npm run dev
```

Abra `http://localhost:5173`. Clique em **Test Playback** para validar a cadeia completa de forma determinística (sem webcam) ou em **Ativar Webcam** para rastreamento manual ao vivo.

---

## Estrutura do Repositório

```text
nexus/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── scripts/
│   └── check-wasm-parity.mjs
├── src/
│   ├── main.tsx
│   ├── styles/nexus.css
│   ├── core/                     # Núcleo 100% TypeScript puro (zero React / Three.js)
│   │   ├── time/Clock.ts
│   │   ├── contracts/            # Contratos canônicos (coordenadas, frames, engine)
│   │   ├── events/NexusEventBus.ts
│   │   ├── sensors/SensorManager.ts
│   │   ├── telemetry/TelemetryEngine.ts
│   │   ├── performance/PerformanceManager.ts
│   │   ├── actions/ActionRegistry.ts
│   │   ├── perception/           # Worker MediaPipe, FrameScheduler, TestPlayback
│   │   ├── fusion/               # OneEuroFilter, SensorFusionEngine
│   │   ├── interaction/          # GestureStateMachine, InteractionEngine
│   │   └── NexusCore.ts
│   ├── perception-lab/           # ManipulationStage (Canvas 60Hz fora do React)
│   └── ui/NexusPerceptionLab.tsx # Interface Obsidian/Electric Cyan (snapshots a 10Hz)
├── tests/
│   └── core/hardening-and-pipeline.test.ts
└── docs/                         # Documentação completa para continuidade no Antigravity
```

## Documentação Técnica

- [Arquitetura do Sistema](docs/ARCHITECTURE.md)
- [Especificação Técnica](docs/TECHNICAL-SPEC.md)
- [Sistemas de Coordenadas e Proveniência](docs/COORDINATE-SYSTEMS.md)
- [Protocolo de Web Workers](docs/WORKER-PROTOCOL.md)
- [Especificação de Gestos e FSM](docs/GESTURE-SPECIFICATION.md)
- [Auditoria de Fundação (Hardening + Fixes)](docs/FOUNDATION-AUDIT.md)
- [Limitações Conhecidas](docs/KNOWN-LIMITATIONS.md)
- [Relatório de Testes](docs/TEST-REPORT.md)
- [Roadmap de Desenvolvimento](docs/DEVELOPMENT-ROADMAP.md)
