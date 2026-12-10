# NEXUS — Human Interaction Engine (v0.2 — Operation ASCENSION)

**PERCEIVE. UNDERSTAND. INTERACT.**
*Your body is the interface.*

NEXUS é uma plataforma modular de computação espacial e interação humano-computador multimodal para navegador, construída em TypeScript estrito com núcleo 100% agnóstico de React/Three.js (`src/core/`), camada espacial 3D compartilhada (`src/spatial/`) com Three.js r187 + Rapier WASM 0.21 e pipeline de visão computacional desacoplado em Web Workers.

## Módulos Implementados

1. **Physics Playground 3D** (`src/modules/physics-playground/`):
   - **Object Manipulation:** sólidos 3D com materiais autorais (`glass`, `metal`, `emissive`, `wireframe`, `obsidian-matte`, `fresnel-energy`) e física Rapier em fixed timestep 60 Hz.
   - **Particle Field:** campo vetorial GLSL em `BufferGeometry` (`attract`, `repel`, `vortex`, `turbulence`, `orbital`) com quantidade adaptativa.
   - **Energy Sphere:** esfera energética procedural com shaders Fresnel/plasma, anéis de fluxo, partículas orbitais, onda de choque, áudio procedural e 9 estados observáveis (`DORMANT` → `FORMING` → `STABLE` → `COMPRESSING` / `EXPANDING` / `CHARGING` / `ROTATING` → `PROJECTILE` → `DISSIPATING`).
   - **Gravity Laboratory:** gravidade vetorial dinâmica, presets (Terra, Lua, Zero-G, Invertida), campos de força contínuos das mãos em `ForceFieldManager` e wireframe de colisores Rapier.
   - **Orbital System:** diferenciação explícita entre `stylized-procedural` e `nbody-approximation` simplética, com trilhas orbitais e controle por gestos.
   - **11 ações reais registradas no `ActionRegistry`** (`spawnObject`, `removeObject`, `setMaterial`, `setObjectColor`, `setObjectScale`, `setGravity`, `setLightColor`, `spawnParticles`, `setParticleBehavior`, `applyForce`, `resetScene`), prontas para function calling na Etapa 05 (AI Director).
2. **NEXUS Perception Lab** (preservado da Operation GENESIS):
   - Rastreamento manual ao vivo via `@mediapipe/tasks-vision@0.10.18`, 6 modos operacionais, Gesture FSM Inspector, telemetria real e checklist de validação de webcam física.
3. **Experience Launcher & Application Shell:**
   - Navegação entre **Launcher**, **Physics Playground 3D** e **Perception Lab** preservando o mesmo `NexusCore`, câmera, Worker e `Test Playback`, além de **Modo Imersivo (Tela Cheia)**.

## Execução Local (Windows PowerShell)

```powershell
cd C:\Users\guilh\.gemini\antigravity\scratch\nexus
npm.cmd install
npm.cmd run check:wasm
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

Abra `http://localhost:5173`. Use **Test Playback** para validação determinística sem webcam ou **Ativar Webcam** para validação física local.

## Documentação Técnica

- [Arquitetura do Sistema](docs/ARCHITECTURE.md)
- [Spatial Engine (`src/spatial/`)](docs/SPATIAL-ENGINE.md)
- [Physics Engine (Rapier WASM)](docs/PHYSICS-ENGINE.md)
- [Particle Engine (GLSL)](docs/PARTICLE-ENGINE.md)
- [Especificação de Plugins e Experiências](docs/EXPERIENCE-PLUGIN-SPEC.md)
- [Pipeline de Renderização](docs/RENDERING-PIPELINE.md)
- [Benchmarks Reais de Desempenho](docs/PERFORMANCE-BENCHMARKS.md)
- [Auditoria de Fundação & Correções](docs/FOUNDATION-AUDIT.md)
- [Relatório de Testes e Evidências](docs/TEST-REPORT.md)
- [Limitações Conhecidas](docs/KNOWN-LIMITATIONS.md)
- [Roadmap de Desenvolvimento](docs/DEVELOPMENT-ROADMAP.md)
