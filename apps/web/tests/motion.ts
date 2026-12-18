import { expect, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Optional local evidence capture. Sample real Chrome frames at 10 Hz and encode
// at that rate. A slow machine can stretch the sampling interval; use the draw
// counter rather than playback speed to measure renderer performance.
export async function record(
  page: Page,
  name: 'terminal' | 'editorial' | 'walkthrough' | 'inspection',
  duration: number,
  interact: (frame: number) => Promise<void>,
) {
  const enabled = process.env.DAWNPROOF_RECORD === '1';
  const frames: Buffer[] = [];
  for (let frame = 0; frame < duration * 10; frame++) {
    const start = performance.now();
    await interact(frame);
    if (enabled) frames.push(await page.screenshot({ type: 'jpeg', quality: 87 }));
    await page.waitForTimeout(Math.max(0, 100 - (performance.now() - start)));
  }
  if (!enabled) return;
  const ffmpeg = ['/usr/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(
    existsSync,
  );
  if (!ffmpeg)
    throw new Error('Recording requires ffmpeg in /usr/bin, /opt/homebrew/bin or /usr/local/bin');
  const dir = resolve('../../runs/stage-06-5/motion');
  await mkdir(dir, { recursive: true });
  const result = spawnSync(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      '10',
      '-vcodec',
      'mjpeg',
      '-i',
      'pipe:0',
      '-an',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '19',
      '-movflags',
      '+faststart',
      `${dir}/${name}.mp4`,
    ],
    { input: Buffer.concat(frames) },
  );
  expect(result.status, result.error?.message ?? result.stderr?.toString()).toBe(0);
}

// Test-side observations only: leave the actual shader and pipeline running.
export function observeGL() {
  const stats = { draws: 0, programs: 0, released: 0, textures: 0, hover: 0, clicks: 0 };
  Object.assign(window, { stats });
  const gl = WebGL2RenderingContext.prototype;
  const draw = gl.drawArrays,
    release = gl.deleteProgram,
    create = gl.createProgram,
    texture = gl.deleteTexture;
  gl.drawArrays = function (...args) {
    stats.draws++;
    return draw.apply(this, args);
  };
  gl.createProgram = function () {
    stats.programs++;
    return create.call(this);
  };
  gl.deleteProgram = function (p) {
    stats.released++;
    return release.call(this, p);
  };
  gl.deleteTexture = function (t) {
    stats.textures++;
    return texture.call(this, t);
  };
  const location = gl.getUniformLocation,
    scalar = gl.uniform1f,
    vector = gl.uniform4fv;
  const names = new WeakMap<WebGLUniformLocation, string>();
  gl.getUniformLocation = function (program, name) {
    const result = location.call(this, program, name);
    if (result) names.set(result, name);
    return result;
  };
  gl.uniform1f = function (u, value) {
    if (u && names.get(u) === 'uHover') stats.hover = value;
    scalar.call(this, u, value);
  };
  gl.uniform4fv = function (u, value, ...rest) {
    if (u && names.get(u) === 'uClicks' && value instanceof Float32Array && value[3]) stats.clicks++;
    vector.call(this, u, value, ...rest);
  };
}
declare global {
  interface Window {
    stats: {
      draws: number;
      programs: number;
      released: number;
      textures: number;
      hover: number;
      clicks: number;
    };
    loss: WEBGL_lose_context;
  }
}
export async function progress(page: Page, p: number) {
  await page.locator('.words').evaluate((el, fraction) => {
    const b = el.getBoundingClientRect();
    window.scrollTo(
      0,
      scrollY + b.top - innerHeight * 0.85 + fraction * (innerHeight * 0.55 + b.height),
    );
  }, p);
}
