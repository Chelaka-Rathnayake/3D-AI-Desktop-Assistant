/**
 * Packages Aira's FastAPI backend into a standalone Windows executable folder
 * at build-resources/backend/aira-backend/aira-backend.exe using PyInstaller.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '..');
const backendDir = path.join(projectRoot, 'backend');
const pyinstallerExe = path.join(backendDir, '.venv', 'Scripts', 'pyinstaller.exe');
const specPath = path.join(backendDir, 'aira-backend.spec');
const distPath = path.join(projectRoot, 'build-resources', 'backend');
const workPath = path.join(backendDir, 'build');

if (!fs.existsSync(pyinstallerExe)) {
  console.error(
    '[build-backend] PyInstaller not found in backend/.venv. Install it with: .\\backend\\.venv\\Scripts\\pip.exe install pyinstaller',
  );
  process.exit(1);
}

fs.mkdirSync(distPath, { recursive: true });
console.log('[build-backend] Packaging standalone aira-backend.exe via PyInstaller...');

execFileSync(
  pyinstallerExe,
  [
    '--noconfirm',
    '--clean',
    '--distpath',
    distPath,
    '--workpath',
    workPath,
    specPath,
  ],
  { cwd: backendDir, stdio: 'inherit' },
);

const exePath = path.join(distPath, 'aira-backend', 'aira-backend.exe');
if (!fs.existsSync(exePath)) {
  console.error(`[build-backend] Expected output not found: ${exePath}`);
  process.exit(1);
}

console.log(`[build-backend] Standalone backend ready: ${exePath}`);
