const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const config = require('./config');

const FPS = 10;
const MAX_FRAMES = 3000;

function findFfmpeg() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const base = path.join(config.root, '.playwright');
  if (!fs.existsSync(base)) return null;
  for (const dir of fs.readdirSync(base).filter((name) => name.startsWith('ffmpeg-')).sort().reverse()) {
    for (const name of ['ffmpeg-mac', 'ffmpeg-linux', 'ffmpeg-win64.exe', 'ffmpeg']) {
      const file = path.join(base, dir, name);
      if (fs.existsSync(file)) return file;
    }
  }
  return null;
}

class ScreenRecorder {
  constructor(session) {
    this.session = session;
    this.frames = [];
    this.dropped = 0;
    this.onFrame = null;
    this.running = false;
  }

  async start(options = {}) {
    this.onFrame = (event) => {
      this.session.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {});
      if (this.frames.length >= MAX_FRAMES) {
        this.dropped += 1;
        return;
      }
      this.frames.push({
        at: event.metadata?.timestamp ? event.metadata.timestamp * 1000 : Date.now(),
        data: Buffer.from(event.data, 'base64')
      });
    };
    this.session.on('Page.screencastFrame', this.onFrame);
    await this.session.send('Page.startScreencast', {
      format: 'jpeg',
      quality: options.quality || 60,
      maxWidth: options.maxWidth || 1024,
      maxHeight: options.maxHeight || 576,
      everyNthFrame: 1
    });
    this.running = true;
    this.startedAt = Date.now();
  }

  async stop(dir) {
    if (!this.running) return null;
    this.running = false;
    const stoppedAt = Date.now();
    await this.session.send('Page.stopScreencast').catch(() => {});
    if (typeof this.session.off === 'function') this.session.off('Page.screencastFrame', this.onFrame);
    else this.session.removeListener('Page.screencastFrame', this.onFrame);

    if (!this.frames.length) {
      return { file: null, frames: 0, seconds: 0, error: 'La TV no mandó cuadros de pantalla' };
    }

    const frames = this.frames;
    this.frames = [];
    const ffmpeg = findFfmpeg();
    const seconds = Math.max(0.1, (Math.max(stoppedAt, frames[frames.length - 1].at) - frames[0].at) / 1000);

    if (!ffmpeg) {
      const framesDir = path.join(dir, 'frames');
      await fsp.mkdir(framesDir, { recursive: true });
      await Promise.all(frames.map((frame, index) =>
        fsp.writeFile(path.join(framesDir, `${String(index).padStart(5, '0')}.jpg`), frame.data)
      ));
      return {
        file: null,
        framesDir: 'frames',
        frames: frames.length,
        seconds,
        error: 'No encontré ffmpeg; guardé los cuadros sueltos'
      };
    }

    const file = path.join(dir, 'video.webm');
    await encode(ffmpeg, frames, stoppedAt, file);
    return {
      file: 'video.webm',
      frames: frames.length,
      seconds,
      dropped: this.dropped
    };
  }
}

function encode(ffmpeg, frames, stoppedAt, file) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, [
      '-loglevel', 'error',
      '-f', 'image2pipe',
      '-c:v', 'mjpeg',
      '-framerate', String(FPS),
      '-i', 'pipe:0',
      '-y',
      '-an',
      '-c:v', 'libvpx-vp9',
      '-qmin', '0',
      '-qmax', '50',
      '-crf', '8',
      '-deadline', 'realtime',
      '-cpu-used', '8',
      '-lag-in-frames', '0',
      '-row-mt', '1',
      '-b:v', '1M',
      '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2',
      file
    ], { stdio: ['pipe', 'ignore', 'pipe'] });

    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg terminó con código ${code}: ${stderr.trim().slice(0, 300)}`));
    });
    child.stdin.on('error', () => {});

    const step = 1000 / FPS;
    const end = Math.max(stoppedAt, frames[frames.length - 1].at);
    let index = 0;
    for (let t = frames[0].at; t <= end; t += step) {
      while (index + 1 < frames.length && frames[index + 1].at <= t) index += 1;
      child.stdin.write(frames[index].data);
    }
    child.stdin.end();
  });
}

module.exports = {
  ScreenRecorder,
  findFfmpeg
};
