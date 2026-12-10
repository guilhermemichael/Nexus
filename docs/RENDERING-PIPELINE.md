# RENDERING-PIPELINE — Pipeline Gráfico e Direção Artística

## 1. Configuração do Renderer (`SpatialRenderer`)

- **Motor:** Three.js `0.187.0` (`THREE.WebGLRenderer`, `antialias: true`, `powerPreference: 'high-performance'`).
- **Gerenciamento de cor:** `SRGBColorSpace` + `ACESFilmicToneMapping` (`toneMappingExposure = 1.12`) + `PCFSoftShadowMap`.
- **Recuperação de falha gráfica:** escuta `webglcontextlost` (previne default, sinaliza `contextLost = true` e cancela sessões de transformação ativas) e `webglcontextrestored` (reaplica o `PerformanceProfile` vigente).

## 2. Direção Artística NEXUS

- **Paleta:** Obsidian `#080B10` (fundo + `FogExp2`), Graphite `#151B26` (UI e grade secundária), Electric Cyan `#00E5FF` (luz principal, seleção, atratores, núcleo energético), Digital Violet `#8B5CF6` (rim light, estado bloqueado/ativo, camada externa), Ice White `#E8F4FF` (tipografia, preenchimento, choque energético).
- **Tipografia:** Space Grotesk (títulos/marca), Inter (UI), JetBrains Mono (telemetria e inspetores).

## 3. Adaptação Real por Perfil (`AdaptiveQualityController`)

| Parâmetro | `eco` | `balanced` (Iris Xe) | `performance` | `ultra` |
| --- | --- | --- | --- | --- |
| `pixelRatioCap` | `1.0` | `1.25` | `1.0` | `2.0` |
| `shadowsEnabled` | `false` | `true` (`1024px`) | `false` | `true` (`2048px`) |
| `glass` (`transmission`) | Single-pass clearcoat | Single-pass clearcoat | Single-pass clearcoat | Multi-pass `transmission: 0.68` |
| `maxParticles` | `600` | `1500` (cap adaptativo) | `1000` | `4000` (pool 3000) |
| `postProcessingEnabled` | `false` | `false` | `false` | `true` |

> **Decisão validada por medição real:** durante a validação no navegador, `MeshPhysicalMaterial.transmission > 0` no perfil `balanced` acionava um segundo render pass completo, derrubando `Object Manipulation` para `10.0 FPS (100 ms)`. Restringir `transmission` multi-pass apenas ao perfil `ultra` e adotar vidro físico single-pass (`clearcoat: 1.0`, `opacity: 0.44`, `ior: 1.45`) elevou a cena para **`60.0 FPS (16.7 ms)`** com aparência nítida.
