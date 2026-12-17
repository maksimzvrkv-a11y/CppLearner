// Страховка для `npm install`: некоторые связки Node 26 + extract-zip не распаковывают
// архив Electron (процесс молча завершается). Скрипт проверяет наличие бинарника и при
// необходимости распаковывает скачанный @electron/get архив системными средствами.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = join(root, 'node_modules', 'electron');
if (!existsSync(electronDir)) {
  process.exit(0);
}

const pkg = JSON.parse(readFileSync(join(electronDir, 'package.json'), 'utf8'));
const platformPath =
  process.platform === 'win32'
    ? 'electron.exe'
    : process.platform === 'darwin'
      ? 'Electron.app/Contents/MacOS/Electron'
      : 'electron';
const distDir = join(electronDir, 'dist');

if (existsSync(join(distDir, platformPath)) && existsSync(join(electronDir, 'path.txt'))) {
  process.exit(0);
}

const require = createRequire(join(electronDir, 'package.json'));
const { downloadArtifact } = require('@electron/get');

function extractZip(zipPath, targetDir) {
  if (process.platform === 'win32') {
    const tarExe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
    execFileSync(tarExe, ['-xf', zipPath, '-C', targetDir], { stdio: 'inherit' });
  } else {
    execFileSync('unzip', ['-q', '-o', zipPath, '-d', targetDir], { stdio: 'inherit' });
  }
}

function copyTree(fromDir, toDir) {
  for (const entry of readdirSync(fromDir, { withFileTypes: true })) {
    const src = join(fromDir, entry.name);
    const dst = join(toDir, entry.name);
    if (entry.isDirectory()) {
      mkdirSync(dst, { recursive: true });
      copyTree(src, dst);
    } else {
      try {
        copyFileSync(src, dst);
      } catch (error) {
        // Отдельный файл может удерживать антивирус/индексатор — если он уже на месте, пропускаем.
        if (!existsSync(dst)) throw error;
      }
    }
  }
}

console.log('[cpplearner] Бинарник Electron отсутствует — восстанавливаю из кэша/загружаю...');
const zipPath = await downloadArtifact({
  version: pkg.version,
  artifactName: 'electron',
  platform: process.platform,
  arch: process.arch
});

mkdirSync(distDir, { recursive: true });
let extracted = false;
try {
  extractZip(zipPath, distDir);
  extracted = true;
} catch {
  extracted = false;
}

if (!extracted) {
  // Распаковываем в свежий временный каталог и переносим недостающие файлы в dist.
  const freshDir = join(electronDir, 'dist_restore_tmp');
  rmSync(freshDir, { recursive: true, force: true });
  mkdirSync(freshDir, { recursive: true });
  extractZip(zipPath, freshDir);
  copyTree(freshDir, distDir);
  try {
    rmSync(freshDir, { recursive: true, force: true });
  } catch {
    /* временный каталог можно убрать позже */
  }
}

writeFileSync(join(electronDir, 'path.txt'), platformPath, 'utf8');
console.log('[cpplearner] Бинарник Electron восстановлен.');
