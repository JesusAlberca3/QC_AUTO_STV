const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const CANDIDATES = [
  '/Applications/Charles.app/Contents/MacOS/Charles',
  '/Applications/Charles 2.app/Contents/MacOS/Charles',
  '/usr/bin/charles',
  '/usr/local/bin/charles'
];

function findCharles() {
  if (process.env.CHARLES_PATH) return process.env.CHARLES_PATH;
  return CANDIDATES.find((file) => fs.existsSync(file)) || null;
}

function convert(input, output, options = {}) {
  const charles = options.charles || findCharles();
  if (!charles) {
    return Promise.reject(new Error('No encontré Charles. Instálalo o define CHARLES_PATH'));
  }
  const timeoutMs = options.timeoutMs || 120000;

  return new Promise((resolve, reject) => {
    fs.rmSync(output, { force: true });
    const child = spawn(charles, ['convert', input, output], { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', (chunk) => { log += chunk; });
    child.stderr.on('data', (chunk) => { log += chunk; });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Charles no terminó de convertir en ${timeoutMs / 1000} s`));
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const size = fs.existsSync(output) ? fs.statSync(output).size : 0;
      if (code === 0 && size > 0) resolve({ file: output, size });
      else reject(new Error(`Charles no generó ${path.basename(output)} (código ${code}) ${log.trim().slice(0, 200)}`));
    });
  });
}

async function harToChls(harFile, options = {}) {
  const output = options.output || harFile.replace(/\.har$/i, '.chls');
  return convert(harFile, output, options);
}

module.exports = {
  findCharles,
  convert,
  harToChls
};

if (require.main === module) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Uso: npm run har:chls -- artifacts/<escenario>/network.har [...]');
    process.exitCode = 1;
  } else {
    (async () => {
      for (const file of files) {
        try {
          const result = await harToChls(path.resolve(file));
          console.log(`${path.relative(process.cwd(), result.file)} · ${result.size} bytes`);
        } catch (error) {
          console.error(`${file}: ${error.message}`);
          process.exitCode = 1;
        }
      }
    })();
  }
}
