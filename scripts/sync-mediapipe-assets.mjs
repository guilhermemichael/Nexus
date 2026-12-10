import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = String(pkg.dependencies['@mediapipe/tasks-vision'] || '').replace(/^[~^]/, '');

if (!version) {
  console.error('[NEXUS] Não foi possível determinar a versão de @mediapipe/tasks-vision em package.json.');
  process.exit(1);
}

const srcWasmDir = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const destWasmDir = path.join(root, 'public', 'mediapipe', version, 'wasm');

if (!fs.existsSync(srcWasmDir)) {
  console.error(`[NEXUS] Diretório WASM não encontrado em ${srcWasmDir}. Execute npm install primeiro.`);
  process.exit(1);
}

fs.mkdirSync(destWasmDir, { recursive: true });

const files = fs.readdirSync(srcWasmDir).filter((f) => f.endsWith('.js') || f.endsWith('.wasm'));
for (const file of files) {
  fs.copyFileSync(path.join(srcWasmDir, file), path.join(destWasmDir, file));
}

console.log(
  `[NEXUS] ${files.length} arquivos MediaPipe WASM sincronizados em public/mediapipe/${version}/wasm/`
);
