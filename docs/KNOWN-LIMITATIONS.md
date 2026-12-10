# KNOWN-LIMITATIONS — Limitações Técnicas Reais da v0.1

1. **Câmera Monocular ≠ Profundidade 3D Absoluta:**
   - A manipulação da v0.1 opera sobre um **plano canônico de manipulação** (`nexus-interaction-plane`) com pseudo-Z derivado da escala anatômica da palma (`palmScaleAspectCorrected`).
   - Movimentos muito rápidos no eixo de profundidade ou mudanças bruscas na distância câmera-usuário podem requerer recalibração de `referencePalmScale`.

2. **Dependência de Rede para Assets WASM/Modelo na Configuração Padrão:**
   - Por padrão, `VisionWorkerClient` carrega os binários WASM do jsDelivr (`@mediapipe/tasks-vision@0.10.18`) e o modelo `hand_landmarker.task` do Google Storage.
   - Para operação 100% offline/air-gapped, copie os arquivos `wasm/*` e `hand_landmarker.task` para `public/models/` e aponte `wasmBaseUrl` e `handModelUrl` para rotas locais.

3. **Classificação de Lateralidade em Cruzamento de Mãos:**
   - Em cruzamentos rápidos ou oclusão parcial, o classificador de lateralidade do MediaPipe pode oscilar. O desempate por eixo X impede perda silenciosa de canal, mas em cruzamento extremo (mão direita fisicamente à esquerda da mão esquerda) o rótulo temporário pode divergir da mão anatômica até a separação.

4. **Escopo Deliberado da v0.1:**
   - Pose (Motion Capture), Face Mesh/Blendshapes, Eye Tracking, Object Detection, Ambiente 3D (Three.js + Rapier) e AI Director (Gemini) possuem contratos e espaços arquiteturais prontos, mas estão explicitamente marcados como `planned` na interface.

5. **Ambiente de Geração do Pacote:**
   - Este arquivo `.zip` foi montado e verificado estaticamente sem execução de `npm install`, `tsc`, `vitest` ou navegador real no ambiente gerador. Benchmarks no hardware de referência (i5-1335U / Iris Xe / 8 GB RAM) devem ser coletados localmente após `npm run dev`.
