# PERFORMANCE-BENCHMARKS — Medições Reais e Escopo de Validação

> **Regra de honestidade técnica:** todos os números abaixo foram efetivamente medidos durante a execução no ambiente local (Windows / Chromium / Vite 6.4.6). Nenhuma métrica de `Test Playback` é apresentada como benchmark do modelo MediaPipe em webcam física — o benchmark de webcam física na Intel Iris Xe permanece explicitamente **pendente de validação humana**.

## 1. Comparativo Real de Renderização (Perfil `BALANCED`)

| Cenário / Experiência | Fonte de Inferência | Render FPS | Frame Time | Physics Step (Rapier) | Draw Calls / Tris | Observação |
| --- | --- | --- | --- | --- | --- | --- |
| `Object Manipulation` *(antes da otimização glass)* | `INATIVA` | `10.0` | `100.0 ms` | `0.3 ms` | `15 / 5308` | `transmission: 0.68` causava 2º render pass completo |
| `Object Manipulation` *(após glass single-pass clearcoat)* | `INATIVA` | **`60.0`** | **`16.7 ms`** | **`0.2 ms`** | `16 / 5314` | **Ganho real de 6x em FPS** mantendo vidro físico nítido |
| `Particle Field` (900 partículas GLSL) | `TEST PLAYBACK` *(sintético)* | `52.9` | `18.9 ms` | `0.1 ms` | `9 / 370` | `Inference FPS` sintético: `27.8` |
| `Perception Lab` (2D Canvas + 1 mão sintética) | `TEST PLAYBACK` *(sintético)* | `60.0` | `16.7 ms` | N/A | N/A | `Internal Fusion/FSM: 0.2 ms`, `Frame→Interaction: 4.2 ms` |

## 2. Build de Produção (`npm.cmd run build`)

- **Ferramenta:** `vite v6.4.6` (`77` módulos transformados em `1.87s`).
- **Artefatos gerados:**
  - `dist/index.html`: `0.81 kB` (`0.46 kB` gzip)
  - `dist/assets/index-*.css`: `5.94 kB` (`1.59 kB` gzip)
  - `dist/assets/handTracking.worker-*.js`: `135.63 kB`
  - `dist/assets/index-*.js`: `5,294.66 kB` (`1,903.90 kB` gzip) — inclui o binário WASM do `@dimforge/rapier3d-compat` embutido em base64 e o Three.js r187. Oportunidade futura: code-splitting lazy para carregar Rapier/Three apenas ao abrir módulos 3D.

## 3. Benchmarks Pendentes (Hardware Físico — Intel i5-1335U / Iris Xe / 8 GB RAM)

- [ ] `Live Webcam` + `Object Manipulation` (`Inference FPS` real do `HandLandmarker`, delegate `GPU` vs `CPU`, `Inference Time ms`, `Render FPS` simultâneo).
- [ ] `Live Webcam` + `Energy Sphere` (2 mãos simultâneas, 42 landmarks).
- [ ] `Live Webcam` + `Gravity Laboratory` (com campos contínuos + colisores debug).
- [ ] Consumo de RAM/VRAM sustentado em sessão contínua de 10 minutos no Chromium.
