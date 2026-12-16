#!/usr/bin/env node
// Arma un .zip del proyecto para el equipo: código, features, conocimiento y documentación,
// sin node_modules, evidencias, credenciales ni datos locales. Uso: npm run empaquetar
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const now = new Date();
const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
const NAME = `qa-claro-tv-${stamp}`;
const DIST = path.join(ROOT, 'dist');
const STAGE = path.join(DIST, NAME);

const INCLUDE = [
  'package.json', 'package-lock.json', 'README.md', '.env.example', 'Dockerfile', 'docker-compose.yml',
  'smoke', 'agent', 'ui', 'features', 'knowledge', 'docs', 'scripts', 'qa/casos.txt'
];
const SKIP = [
  /(^|\/)node_modules(\/|$)/, /(^|\/)\.DS_Store$/, /^features\/panel(\/|$)/, /^knowledge\/journal(\/|$)/,
  /^knowledge\/.*\.tmp$/, /^agent\/reportes(\/|$)/, /^dist(\/|$)/, /\.test\.js$/
];

function copy(rel) {
  const from = path.join(ROOT, rel);
  if (!fs.existsSync(from)) return;
  if (SKIP.some((re) => re.test(rel))) return;
  const stat = fs.statSync(from);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(from)) copy(path.posix.join(rel, name));
    return;
  }
  const to = path.join(STAGE, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function secrets() {
  const values = [];
  const envFile = path.join(ROOT, '.env');
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
      const match = line.match(/^\s*([A-Z_]*(PASSWORD|TOKEN|SECRET|PASS|KEY)[A-Z_]*)\s*=\s*(.+?)\s*$/);
      if (match && match[3].replace(/^['"]|['"]$/g, '').length >= 4) values.push(match[3].replace(/^['"]|['"]$/g, ''));
    }
  }
  if (process.env.TV_PASSWORD) values.push(process.env.TV_PASSWORD);
  const cuentaFile = path.join(ROOT, '.panel-cuenta.json');
  if (fs.existsSync(cuentaFile)) {
    try {
      const password = String(JSON.parse(fs.readFileSync(cuentaFile, 'utf8')).password || '');
      if (password.length >= 4) values.push(password);
    } catch {}
  }
  return [...new Set(values)];
}

function scanForSecrets(dir, values) {
  const hits = [];
  const walk = (folder) => {
    for (const name of fs.readdirSync(folder)) {
      const file = path.join(folder, name);
      if (fs.statSync(file).isDirectory()) walk(file);
      else if (fs.statSync(file).size < 20 * 1024 * 1024) {
        const text = fs.readFileSync(file, 'utf8');
        for (const value of values) if (text.includes(value)) hits.push(path.relative(dir, file));
      }
    }
  };
  if (values.length) walk(dir);
  return [...new Set(hits)];
}

const MAC_LAUNCHER = `#!/bin/bash
# Doble clic para abrir el panel. Requiere Node.js 20+ (https://nodejs.org) y, para Android TV, adb (platform-tools).
cd "$(dirname "$0")"
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
command -v node >/dev/null || { echo "Falta Node.js 20 o superior: https://nodejs.org"; read -r; exit 1; }
[ -d node_modules ] || npm ci --omit=dev || { echo "No pude instalar dependencias"; read -r; exit 1; }
[ -f .env ] || cp .env.example .env
PORT=$(grep -E '^UI_PORT=' .env | cut -d= -f2); PORT=\${PORT:-8080}
(sleep 2; open "http://localhost:$PORT") &
node ui/server.js
`;

const WIN_LAUNCHER = `@echo off
rem Doble clic para abrir el panel. Requiere Node.js 20+ (https://nodejs.org) y, para Android TV, adb (platform-tools).
cd /d "%~dp0"
set PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
where node >nul 2>nul || (echo Falta Node.js 20 o superior: https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm ci --omit=dev
if not exist .env copy .env.example .env >nul
start "" http://localhost:8080
node ui\\server.js
pause
`;

const LINUX_LAUNCHER = `#!/bin/bash
# Abrir el panel en Linux. Requiere Node.js 20+ y, para Android TV, adb.
# Para LG webOS: Developer Mode + .ipk de desarrollo; inspector en :9998 (ver docs/WEBOS.md).
set -e
cd "$(dirname "$0")"
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
command -v node >/dev/null || { echo "Falta Node.js 20 o superior: https://nodejs.org"; exit 1; }
[ -d node_modules ] || npm ci --omit=dev
[ -f .env ] || cp .env.example .env
PORT=$(grep -E '^UI_PORT=' .env 2>/dev/null | cut -d= -f2); PORT=\${PORT:-8080}
(sleep 2; (command -v xdg-open >/dev/null && xdg-open "http://localhost:$PORT") || true) &
exec node ui/server.js
`;

function zip() {
  const out = path.join(DIST, `${NAME}.zip`);
  if (fs.existsSync(out)) fs.rmSync(out);
  try {
    execFileSync('zip', ['-r', '-q', '-X', out, NAME], { cwd: DIST });
  } catch {
    execFileSync('tar', ['-a', '-cf', out, NAME], { cwd: DIST });
  }
  return out;
}

function main() {
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  for (const rel of INCLUDE) copy(rel);
  fs.mkdirSync(path.join(STAGE, 'evidencias'), { recursive: true });
  fs.writeFileSync(path.join(STAGE, 'evidencias', 'LEEME.txt'), 'Aquí se guardan las evidencias de cada corrida: <REGIÓN>/<plataforma-versión>/<fecha>/<hora_feature>/\n');
  fs.copyFileSync(path.join(ROOT, 'docs', 'GUIA_EQUIPO.md'), path.join(STAGE, 'INSTALAR.md'));
  fs.writeFileSync(path.join(STAGE, 'Iniciar panel.command'), MAC_LAUNCHER, { mode: 0o755 });
  fs.writeFileSync(path.join(STAGE, 'Iniciar panel.bat'), WIN_LAUNCHER.replace(/\n/g, '\r\n'));
  fs.writeFileSync(path.join(STAGE, 'Iniciar panel.sh'), LINUX_LAUNCHER, { mode: 0o755 });
  fs.writeFileSync(
    path.join(STAGE, 'LINUX.md'),
    `# Linux — QA Claro TV

## Zip (Node en el host)

\`\`\`bash
unzip qa-claro-tv-*.zip && cd qa-claro-tv-*
chmod +x "Iniciar panel.sh"
./"Iniciar panel.sh"
\`\`\`

Abre http://localhost:8080. Para LG webOS: tipo **LG webOS**, \`http://IP:9998\`, ver \`docs/WEBOS.md\` e \`INSTALAR.md\`.

Requisitos: Node.js 20+, misma LAN que la TV. Android: adb. LG: Developer Mode + .ipk de desarrollo.

## Docker (recomendado en Linux con TV física)

\`\`\`bash
gunzip -c qa-claro-tv-*-linux.tar.gz | docker load
# En la carpeta del proyecto (o la del zip, que trae docker-compose.yml):
cp -n .env.example .env   # editar PLATFORM, TV_CDP, TV_USER, TV_PASSWORD…
mkdir -p evidencias .android-keys
docker compose up
\`\`\`

\`network_mode: host\` hace que el contenedor vea la TV en la LAN (puertos 5555 / 9226 / 9998).
`
  );

  const leaks = scanForSecrets(STAGE, secrets());
  if (leaks.length) {
    console.error(`Detenido: estos archivos contienen una contraseña o token del .env:\n  ${leaks.join('\n  ')}`);
    process.exit(1);
  }
  const out = zip();
  const size = (fs.statSync(out).size / 1024 / 1024).toFixed(1);
  console.log(`Paquete: ${path.relative(ROOT, out)} (${size} MB, versión ${pkg.version})`);
  console.log(`Carpeta sin comprimir: ${path.relative(ROOT, STAGE)}`);
  console.log('Incluye: código, features, base de conocimiento, docs, lanzadores Mac/Windows/Linux, LINUX.md e INSTALAR.md');
  console.log('No incluye: node_modules, evidencias, artifacts, .env, journal, llaves de adb');
}

main();
