# KNOWN-LIMITATIONS — Limitações Técnicas Reais (v0.2 ASCENSION)

1. **Câmera Monocular ≠ Reconstrução 3D Métrica Absoluta:**
   - O `CoordinateMapper` projeta o espaço canônico `[-1, 1]` sobre planos explícitos de manipulação (perpendiculares à câmera ou ancorados ao objeto) com pseudo-profundidade derivada da escala da palma e limitada a `±1.8 m` virtuais. Não representa rastreamento espacial métrico infravermelho/stereo.

2. **Validação com Webcam Física Ainda Pendente:**
   - Todos os testes automatizados (`20/20`) e verificações no navegador (`Test Playback` e controles convencionais) foram executados com sucesso, mas a validação com câmera física real no hardware de referência (Intel i5-1335U / Iris Xe / 8 GB RAM) permanece pendente de execução humana. Métricas de `Test Playback` nunca substituem benchmarks do MediaPipe ao vivo.

3. **Tamanho do Bundle Inicial (`~5.29 MB` / `1.90 MB` gzip):**
   - `@dimforge/rapier3d-compat` embute o binário WASM em base64 no JS para compatibilidade zero-config no Vite. Em iteração futura, recomenda-se `React.lazy()` / `manualChunks` para carregar Three.js + Rapier apenas ao abrir módulos 3D.

4. **Orbital System — Simulação Estilizada vs. Aproximação Simplética:**
   - O modo padrão (`stylized-procedural`) é uma visualização procedural inspirada em órbitas elípticas; o modo `nbody-approximation` usa integração simplética de atração central simplificada (sem colisões gravitacionais mútuas entre planetas ou constantes astronômicas reais). Ambos os modos são rotulados explicitamente na interface.

5. **Dependência de Rede para Assets MediaPipe na Configuração Padrão:**
   - `VisionWorkerClient` carrega os arquivos WASM (`@mediapipe/tasks-vision@0.10.18`) do jsDelivr e o modelo `hand_landmarker.task` do Google Storage. Para operação 100% offline, hospede esses arquivos em `public/models/`.

6. **Escopo Deliberado da v0.2:**
   - AI Director (integração externa com Gemini), Body Tracking (`PoseLandmarker`), Face Mesh/Blendshapes, Eye Tracking, Object Detection e demais módulos futuros continuam explicitamente rotulados como `PLANEJADO` no `ExperienceLauncher`.
