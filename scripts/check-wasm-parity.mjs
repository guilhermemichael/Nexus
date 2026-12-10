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

console.log(`[NEXUS] Paridade JS/WASM verificada: @mediapipe/tasks-vision@${depVersion}`);
