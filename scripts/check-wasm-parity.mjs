import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const clientSrc = fs.readFileSync(
  path.join(root, 'src/core/perception/VisionWorkerClient.ts'),
  'utf8'
);

const depVersion = String(pkg.dependencies['@mediapipe/tasks-vision'] || '').replace(/^[~^]/, '');
const match = clientSrc.match(/MEDIAPIPE_TASKS_VISION_VERSION\s*=\s*['"]([^'"]+)['"]/);
const wasmVersion = match ? match[1] : null;

if (!depVersion || !wasmVersion || depVersion !== wasmVersion) {
  console.error(
    `[NEXUS] Divergência de versão MediaPipe detectada: package.json=${depVersion} vs VisionWorkerClient=${wasmVersion}`
  );
  process.exit(1);
}

const srcWasm = path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm');
const pubWasm = path.join(root, 'public/mediapipe/wasm/vision_wasm_internal.wasm');
const pubModel = path.join(root, 'public/mediapipe/models/hand_landmarker.task');

if (!fs.existsSync(pubWasm)) {
  console.error('[NEXUS] public/mediapipe/wasm/vision_wasm_internal.wasm ausente. Execute npm run sync:mediapipe.');
  process.exit(1);
}

if (fs.existsSync(srcWasm)) {
  const srcSize = fs.statSync(srcWasm).size;
  const pubSize = fs.statSync(pubWasm).size;
  if (srcSize !== pubSize) {
    console.error(`[NEXUS] Tamanho divergente do WASM local (${pubSize}) vs node_modules (${srcSize}).`);
    process.exit(1);
  }
}

if (!fs.existsSync(pubModel) || fs.statSync(pubModel).size < 1_000_000) {
  console.error('[NEXUS] Modelo local public/mediapipe/models/hand_landmarker.task ausente ou corrompido.');
  process.exit(1);
}

console.log(
  `[NEXUS] Paridade JS/WASM e modelo local verificados: @mediapipe/tasks-vision@${depVersion} (WASM + hand_landmarker.task OK)`
);
