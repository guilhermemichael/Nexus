import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const srcWasmDir = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const destWasmDir = path.join(root, 'public', 'mediapipe', 'wasm');

if (!fs.existsSync(srcWasmDir)) {
  console.error(`[NEXUS] Diretório WASM não encontrado em ${srcWasmDir}. Execute npm install primeiro.`);
  process.exit(1);
}

fs.mkdirSync(destWasmDir, { recursive: true });

const files = fs.readdirSync(srcWasmDir).filter((f) => f.endsWith('.js') || f.endsWith('.wasm'));
for (const file of files) {
  fs.copyFileSync(path.join(srcWasmDir, file), path.join(destWasmDir, file));
}

console.log(`[NEXUS] ${files.length} arquivos MediaPipe WASM sincronizados em public/mediapipe/wasm/`);
