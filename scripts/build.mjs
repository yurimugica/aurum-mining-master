import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const publicDir = join(rootDir, 'public');
const distDir = join(rootDir, 'dist');
const verifyOnly = process.argv.includes('--verify-only');

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

if (!existsSync(publicDir)) {
  console.error('Erro: pasta public/ não encontrada.');
  process.exit(1);
}

const t0 = performance.now();

if (!verifyOnly) {
  if (existsSync(distDir)) {
    rmSync(distDir, { recursive: true, force: true });
  }
  mkdirSync(distDir, { recursive: true });
  cpSync(publicDir, distDir, { recursive: true });
}

const targetDir = verifyOnly ? publicDir : distDir;
const errors = [];

// 1. Verificar referências relativas em index.html
const htmlPath = join(targetDir, 'index.html');
const html = readFileSync(htmlPath, 'utf-8');
const htmlRefs = [...html.matchAll(/(?:src|href|srcset|content)="(\.\/[^"]+)"/g)].map((m) => m[1]);

for (const ref of new Set(htmlRefs)) {
  const rel = ref.replace(/^\.\//, '');
  const full = join(targetDir, rel);
  if (!existsSync(full)) {
    errors.push(`Referência ausente em index.html: ${ref}`);
  }
}

// 2. Verificar ambos os manifestos e cada frame WebP declarado
const manifests = [
  'media/scene01-96f/manifest.json',
  'media/scene02-144f/manifest.json',
];

let totalSeqFrames = 0;
for (const relManifest of manifests) {
  const fullManifest = join(targetDir, relManifest);
  if (!existsSync(fullManifest)) {
    errors.push(`Manifesto ausente: ${relManifest}`);
    continue;
  }
  const data = JSON.parse(readFileSync(fullManifest, 'utf-8'));
  const seqDir = dirname(fullManifest);
  for (let i = 1; i <= data.frame_count; i += 1) {
    const fname = `frame-${String(i).padStart(4, '0')}.webp`;
    const fpath = join(seqDir, fname);
    if (!existsSync(fpath) || statSync(fpath).size === 0) {
      errors.push(`Frame ausente ou vazio: ${relManifest} -> ${fname}`);
    } else {
      totalSeqFrames += 1;
    }
  }
}

// 3. Verificar ausência de caminhos absolutos locais e URLs file://
const forbiddenRegexes = [
  /\/(home|Users)\/[^\s"'`]+/,
  /[A-Za-z]:\\[^\s"'`]+/,
  /file:\/\//i,
];

const textExts = ['.html', '.css', '.js', '.mjs', '.json', '.md', '.txt'];
const allFiles = walkFiles(targetDir);
let totalBytes = 0;
let maxFileBytes = 0;
let maxFileName = '';

for (const fp of allFiles) {
  const sz = statSync(fp).size;
  totalBytes += sz;
  if (sz > maxFileBytes) {
    maxFileBytes = sz;
    maxFileName = fp.slice(targetDir.length + 1);
  }
  if (textExts.some((ext) => fp.endsWith(ext))) {
    const content = readFileSync(fp, 'utf-8');
    for (const rx of forbiddenRegexes) {
      if (rx.test(content)) {
        errors.push(`Caminho absoluto local proibido (${rx}) em: ${fp.slice(targetDir.length + 1)}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error('BUILD FALHOU — Erros encontrados:');
  for (const err of errors) console.error('  -', err);
  process.exit(1);
}

const elapsedMs = Math.round(performance.now() - t0);
console.log(
  `BUILD OK (${verifyOnly ? 'verify-only' : 'dist/'}) em ${elapsedMs}ms | ` +
    `Arquivos: ${allFiles.length} | ` +
    `Frames verificados: ${totalSeqFrames} | ` +
    `Peso total: ${(totalBytes / (1024 * 1024)).toFixed(2)} MiB | ` +
    `Maior arquivo: ${maxFileName} (${(maxFileBytes / 1024).toFixed(1)} KiB)`,
);
