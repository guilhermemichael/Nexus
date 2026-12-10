# COORDINATE-SYSTEMS — Espaços, Unidades e Proveniência

## 1. Espaços Oficiais

1. **`camera-raw-normalized`**
   - Origem: canto superior esquerdo da imagem crua da webcam.
   - `x ∈ [0, 1]` (esquerda → direita na câmera), `y ∈ [0, 1]` (topo → base).
   - `z`: profundidade relativa monocular na escala aproximada de `x` (não métrica; não equivalente a `x` ou `y`).

2. **`camera-display-normalized`**
   - Mesmo domínio `[0, 1] × [0, 1]`, com espelhamento horizontal (`x' = 1 - x`) quando `mirrorHorizontal: true`.
   - Usado diretamente pelo `ManipulationStage` sobre o retângulo calculado por `computeFittedVideoRect(...)` para garantir alinhamento exato entre vídeo, landmarks e vetores mesmo com *letterboxing* ou redimensionamento.

3. **`image-aspect-corrected`**
   - Espaço isotrópico onde deslocamentos horizontais são escalados por `aspectRatio = sourceImageWidth / sourceImageHeight`:
     $$d = \sqrt{((x_b - x_a) \cdot \text{aspect})^2 + (y_b - y_a)^2}$$
   - Obrigatório para escala anatômica da palma (`pulso[0] → MCP médio[9]`), distância polegar-indicador (`[4] ↔ [8]`) e distância entre mãos.

4. **`hand-world-estimated-meters`**
   - Coordenadas locais centradas na mão estimadas pelo modelo em metros (`worldLandmarks`). Sujeitas à ambiguidade de escala monocular.

5. **`nexus-interaction-plane`**
   - Espaço canônico de manipulação da v0.1:
     - `x = x_display * 2 - 1 ∈ [-1, 1]` (direita positiva)
     - `y = 1 - y_display * 2 ∈ [-1, 1]` (cima positivo)
     - `z = clamp((palmScale - referencePalmScale) / referencePalmScale, -1, 1)` (**pseudo-profundidade estimada**, explicitamente não absoluta).

## 2. Convenção de Espelhamento e Desempate de Lateralidade

- Em câmera frontal espelhada (`mirrorHorizontal: true`), a mão esquerda do usuário aparece no lado esquerdo do viewport (`x_display` menor) e a mão direita no lado direito (`x_display` maior).
- Cada mão recebe um `trackId` espacial contínuo associado por menor distância entre frames, com histerese de votos para lateralidade.
- Se duas mãos simultâneas colidirem no mesmo rótulo de lateralidade (falha pontual do classificador em cruzamento ou oclusão), `SensorFusionEngine.disambiguateHandednessCollisions` desempata pelo eixo `x_display` e marca `handednessDisambiguated: true`, impedindo perda silenciosa de uma das mãos no `InteractionEngine`.

## 3. Proveniência de Dados (`DataProvenance`)

| Valor | Significado |
| --- | --- |
| `physical-measured` | Reservado para sensores físicos calibrados (não usado para predições monoculares) |
| `model-predicted` | Saída direta da rede neural sem filtragem |
| `math-derived` | Grandeza derivada (velocidade, aceleração, relação bimanual) |
| `filtered` | Posição/sinal suavizado pelo One Euro Filter |
| `interpolated` | Reconstrução entre duas amostras válidas |
| `extrapolated` | Continuidade amortecida durante oclusão curta (`<= maxOcclusionGraceMs`); **proibido iniciar novos gestos** |
| `unavailable` | Modalidade inativa, sem permissão ou sem detecção |

## 4. Propriedade de Buffers (`BufferOwnership`)

- `pooled-ephemeral`: `landmarksDisplay` reutiliza o `Float32Array` do slot entre frames para evitar pressão no Garbage Collector. Consumidores que precisem reter histórico (ex: `SessionRecorder`) devem copiar com `.slice()`.
- `owned-snapshot`: cópia imutável dedicada.
