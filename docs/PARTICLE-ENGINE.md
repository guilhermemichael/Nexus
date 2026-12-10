# PARTICLE-ENGINE — Campo Vetorial GPU-Friendly (`src/spatial/particles/ParticleEngine.ts`)

## 1. Arquitetura de Memória e Pool Fixo

- Alocação única de `Float32Array` (`positions`, `velocities`, `sizes`) com capacidade máxima fixa (`maxCapacity = 3000`).
- Nenhuma realocação de memória ocorre durante a execução: a adaptação de quantidade de partículas usa `BufferGeometry.setDrawRange(0, activeCount)` de acordo com `PerformanceProfile.maxParticles`.

## 2. Shaders GLSL Compatíveis com WebGL

- **Correção GLSL aplicada:** o fragment shader evita comportamento indefinido de `smoothstep` com limites invertidos, utilizando estritamente `1.0 - smoothstep(0.05, 0.5, d)` (`edge0 < edge1`).
- **Blending & Depth:** `AdditiveBlending`, `depthTest: true`, `depthWrite: false`, `transparent: true`, e tamanho de ponto limitado por `clamp(..., 1.5, 48.0)`.
- **Energy Sphere:** usa shader complementar de plasma Fresnel com deslocamento senoidal paramétrico (`uDistortion`, `uEnergy`, `uTime`) e partículas orbitais locais gerenciadas pelo `ResourceManager`.

## 3. Modos Comportamentais (`ParticleFieldController`)

| Modo | Comportamento | Acionamento por Gesto / Ação |
| --- | --- | --- |
| `attract` | Atração inversa quadrática amortecida para os atratores das mãos | `PINCH` / `GRAB` ou `setParticleBehavior("attract")` |
| `repel` | Repulsão radial afastando partículas das mãos | `OPEN_PALM` ou `setParticleBehavior("repel")` |
| `vortex` | Combinação de atração central + aceleração tangencial | `TWO_HAND_ROTATE` / `TWO_HAND_SCALE` ou `setParticleBehavior("vortex")` |
| `turbulence` | Campo vetorial senoidal 3D dependente do tempo | `setParticleBehavior("turbulence")` |
| `orbital` | Atração central reforçada com giro orbital contínuo | `Energy Sphere` / `Orbital System` ou `setParticleBehavior("orbital")` |

`ParticleEmitter.emitBurst(...)` injeta pulsos radiais imediatos sob gesto `SWIPE` ou ação `spawnParticles`.
