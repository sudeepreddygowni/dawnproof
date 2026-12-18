// React Bits FaultyTerminal © 2026 David Haz. See public/react-bits-license.txt.
import { vertex, cells, display, MAX_CLICKS } from './shaders';
export const baseline = {
  tint: '#eab308',
  glyphs: 'blocks',
  scale: 1.5,
  digitSize: 1.2,
  timeScale: 0.5,
  brightness: 0.75,
  glow: 0.5,
  persistence: 0.5,
  mouseStrength: 0.5,
  mouseGlow: 0.6,
  curvature: 0.1,
  vignette: 0.25,
  clickEffect: 'glitch',
} as const;
type GL = WebGL2RenderingContext;
type Settings = Omit<typeof baseline, 'tint'> & { tint: string };
function allocation<T>(item: T | null, free: (item: T) => void, cleanup: (() => void)[]) {
  if (!item) throw new Error('No graphics resource');
  cleanup.push(() => free(item));
  return item;
}
function program(gl: GL, fragment: string, cleanup: (() => void)[]) {
  const p = allocation(gl.createProgram(), (p) => gl.deleteProgram(p), cleanup);
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Shader unavailable');
    try {
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error('FaultyTerminal shader failed');
      gl.attachShader(p, shader);
    } finally {
      gl.deleteShader(shader);
    }
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('No program');
  const u: Record<string, WebGLUniformLocation | null> = {};
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(p, i)?.name.replace(/\[0\]$/, '');
    if (name) u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}
function target(gl: GL, cleanup: (() => void)[]) {
  const fb = allocation(gl.createFramebuffer(), (x) => gl.deleteFramebuffer(x), cleanup);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  const textures = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1].map((attachment) => {
    const t = allocation(gl.createTexture(), (x) => gl.deleteTexture(x), cleanup);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, gl.TEXTURE_2D, t, 0);
    return t;
  });
  return { fb, textures };
}
export function renderer(gl: GL, s: Settings, cleanup: (() => void)[]) {
  const a = program(gl, cells, cleanup),
    b = program(gl, display, cleanup);
  const vao = allocation(gl.createVertexArray(), (x) => gl.deleteVertexArray(x), cleanup);
  const targets = [target(gl, cleanup), target(gl, cleanup)];
  let gridX = 30,
    w = 0,
    h = 0,
    x = 0,
    y = 0,
    current = 0,
    fresh = true;
  function resize(width: number, height: number) {
    gridX = 30 * Math.min(1, width / height / 1.5);
    const extent = (grid: number) => {
      const start = Math.floor((-s.curvature * s.scale - 0.26) * grid) - 2;
      return [
        start,
        Math.min(4096, Math.floor(((1 + s.curvature) * s.scale + 0.26) * grid) + 3 - start),
      ];
    };
    [x, w] = extent(gridX);
    [y, h] = extent(15);
    for (const target of targets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
      for (const texture of target.textures) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('Incomplete buffer');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    fresh = true;
  }
  function bind(shader: typeof a, time: number) {
    gl.useProgram(shader.p);
    gl.bindVertexArray(vao);
    targets[current].textures.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
    const u = shader.u;
    gl.uniform1f(u.iTime, time);
    gl.uniform1f(u.uScale, s.scale);
    gl.uniform2i(u.uOrigin, x, y);
    gl.uniform2f(u.uGridMul, gridX / 15, 1);
    return u;
  }
  const clicks = new Float32Array(MAX_CLICKS * 4);
  const color = [1, 3, 5].map((i) => Number.parseInt(s.tint.slice(i, i + 2), 16) / 255);
  function draw(
    time: number,
    clock: number,
    dt: number,
    mouse: number[],
    light: boolean,
    reduced: boolean,
  ) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets[1 - current].fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    const cu = bind(a, time);
    gl.uniform1i(cu.uPrev0, 0);
    gl.uniform1i(cu.uPrev1, 1);
    gl.uniform1f(cu.uNoiseAmp, 1);
    gl.uniform2f(cu.uMouse, mouse[0], mouse[1]);
    gl.uniform1f(cu.uMouseStrength, s.mouseStrength);
    gl.uniform1f(cu.uUseMouse, 1);
    gl.uniform1f(cu.uPageLoadProgress, Math.min(1, clock / 2));
    gl.uniform1f(cu.uUsePageLoadAnimation, reduced ? 0 : 1);
    gl.uniform1f(cu.uDecay, Math.exp(-dt / (0.08 + s.persistence * 1.4)));
    gl.uniform1f(cu.uFresh, fresh || reduced ? 1 : 0);
    gl.uniform1f(cu.uHover, mouse[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    current = 1 - current;
    fresh = false;
    const u = bind(b, time);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1i(u.uRings0, 0);
    gl.uniform1i(u.uRings1, 1);
    gl.uniform3f(u.iResolution, gl.drawingBufferWidth, gl.drawingBufferHeight, 1);
    gl.uniform1f(u.uDigitSize, s.digitSize);
    gl.uniform1f(u.uScanlineIntensity, 0.3);
    gl.uniform1f(u.uGlitchAmount, reduced ? 0 : 0.35);
    gl.uniform1f(u.uFlickerAmount, 0);
    gl.uniform1f(u.uChromaticAberration, 0);
    gl.uniform1f(u.uDither, 0);
    gl.uniform1f(u.uCurvature, s.curvature);
    gl.uniform3fv(u.uTint, color);
    gl.uniform1f(u.uBrightness, s.brightness);
    gl.uniform1f(u.uLightMode, light ? 1 : 0);
    gl.uniform2i(u.uCellCount, w, h);
    gl.uniform1i(u.uGlyphs, { blocks: 0 }[s.glyphs]);
    gl.uniform1f(u.uGlow, s.glow);
    gl.uniform1f(u.uScramble, 0.5);
    gl.uniform1f(u.uMouseGlow, s.mouseGlow);
    gl.uniform1f(u.uVignette, s.vignette);
    gl.uniform4fv(u.uClicks, clicks);
    gl.uniform1i(u.uClickMode, reduced ? 0 : { glitch: 1 }[s.clickEffect]);
    gl.uniform1f(u.uClickSeconds, 0.7);
    gl.uniform1f(u.uClock, clock);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
  return { resize, draw, clicks };
}
