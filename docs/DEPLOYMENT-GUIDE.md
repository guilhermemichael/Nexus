# DEPLOYMENT-GUIDE — GitHub, CI e Vercel Continuous Deployment

## Repositório e Projeto Oficiais

- **GitHub:** `https://github.com/guilhermemichael/Nexus.git`
- **Projeto Vercel:** `nexus` (`prj_7ecAIuIHrhhQTh6dTdS7w2xVp5C3`, team `guilhermemichaels-projects`)
- **Framework:** Vite (`installCommand: npm ci`, `buildCommand: npm run build`, `outputDirectory: dist`, Node `22.x`)

## Configuração de Assets MediaPipe na Vercel (`vercel.json`)

- Assets versionados em `public/mediapipe/0.10.18/wasm/*` e `public/mediapipe/0.10.18/models/hand_landmarker.task`.
- Regra de rewrite SPA exclui explicitamente `/assets/*`, `/mediapipe/*` e arquivos com extensão para garantir que `.wasm` e `.task` **nunca** retornem `index.html`.
- Headers aplicados:
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Cross-Origin-Embedder-Policy: credentialless`
  - `Permissions-Policy: camera=(self), microphone=(self)`
  - `Content-Type: application/wasm` + `Cache-Control: public, max-age=31536000, immutable` para `/mediapipe/*.wasm`
  - `Content-Type: application/octet-stream` + `Cache-Control: public, max-age=31536000, immutable` para `/mediapipe/*.task`

## CI (`/.github/workflows/ci.yml`)

Executa automaticamente em push/PR nas branches `main`, `feat/*` e `fix/*` (Node `22` LTS):
1. `npm ci`
2. `npm run sync:mediapipe`
3. `npm run check:wasm`
4. `npm run typecheck`
5. `npm test`
6. `npm run build`

## Política de Segurança

- Nenhuma chave de API ou segredo é exposta em `VITE_*`.
- A proteção Vercel SSO configurada no projeto (`ssoProtection`) é preservada.
- Quando o AI Director (TRANSCENDENCE 06) for adicionado, a chave do Gemini ficará estritamente em variável privada de servidor na Vercel.
