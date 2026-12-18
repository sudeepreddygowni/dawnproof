'use client';
// React Bits FaultyTerminal © 2026 David Haz; dawnproof lifecycle and safety adaptations.
import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { baseline, renderer } from './renderer';
import './FaultyTerminal.css';

function mount(canvas: HTMLCanvasElement, paused: () => boolean) {
  const host = canvas.closest('section')!;
  let gl: WebGL2RenderingContext | null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
  } catch {
    return;
  }
  if (!gl) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)'),
    pointer = matchMedia('(hover:hover) and (pointer:fine)');
  const cleanup: (() => void)[] = [];
  let pipeline: ReturnType<typeof renderer> | undefined;
  let frameId = 0,
    last = 0,
    clock = 0,
    visible = false,
    dirty = true,
    disposed = false,
    lastClick = -2;
  let time = 13.2 * baseline.timeScale;
  const mouse = [0.5, 0.5, 0],
    goal = [0.5, 0.5, 0];
  function cancel() {
    cancelAnimationFrame(frameId);
    frameId = 0;
    last = 0;
  }
  function release() {
    cancel();
    pipeline = undefined;
    canvas.removeAttribute('data-ready');
    while (cleanup.length) cleanup.pop()!();
  }
  function resize() {
    const box = canvas.parentElement!;
    const ratio = Math.min(
      devicePixelRatio || 1,
      box.clientWidth < 760 ? 1 : 1.5,
      Math.sqrt(1300000 / Math.max(1, box.clientWidth * box.clientHeight)),
    );
    canvas.width = Math.max(1, Math.round(box.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(box.clientHeight * ratio));
    pipeline!.resize(canvas.width, canvas.height);
    dirty = false;
  }
  function frame(now: number) {
    frameId = 0;
    if (disposed || !visible || document.hidden || !pipeline) return;
    const still = reduce.matches || paused();
    if (!still && last && now - last < (canvas.clientWidth < 760 ? 48 : 32)) {
      wake();
      return;
    }
    try {
      if (dirty) resize();
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
      last = now;
      if (!still) {
        clock += dt;
        time += dt * baseline.timeScale;
      }
      const follow = 1 - Math.exp(-dt / (goal[2] ? 0.19988 : 0.6));
      mouse[0] += (goal[0] - mouse[0]) * follow;
      mouse[1] += (goal[1] - mouse[1]) * follow;
      mouse[2] += (goal[2] - mouse[2]) * (1 - Math.exp(-dt / 0.35));
      pipeline.draw(time, clock, dt, mouse, document.documentElement.dataset.theme === 'light', still);
      canvas.dataset.ready = 'true';
      if (!still) wake();
    } catch {
      release();
    }
  }
  function wake() {
    if (!disposed && visible && !document.hidden && pipeline && !frameId)
      frameId = requestAnimationFrame(frame);
  }
  function initialize() {
    if (disposed) return;
    try {
      pipeline = renderer(gl!, { ...baseline, tint: '#F5B96B' }, cleanup);
      dirty = true;
      wake();
    } catch {
      release();
    }
  }
  function lost(e: Event) {
    e.preventDefault();
    release();
  }
  function leave() {
    goal.splice(0, 3, 0.5, 0.5, 0);
  }
  function locate(e: PointerEvent) {
    if (!visible || !pointer.matches || reduce.matches || paused() || e.pointerType === 'touch') return;
    const box = canvas.getBoundingClientRect();
    return [(e.clientX - box.left) / box.width, 1 - (e.clientY - box.top) / box.height];
  }
  function move(e: PointerEvent) {
    const p = locate(e);
    if (p) goal.splice(0, 3, ...p, 1);
  }
  function click(e: PointerEvent) {
    const p = locate(e);
    if (
      !p ||
      !pipeline ||
      e.button !== 0 ||
      clock - lastClick < 1.6 ||
      (e.target instanceof Element && e.target.closest('button,a'))
    )
      return;
    lastClick = clock;
    pipeline.clicks.set([...p, clock, 1]);
  }
  function visibility() {
    if (document.hidden || !visible) cancel();
    else wake();
  }
  const intersection = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    visibility();
  });
  const size = new ResizeObserver(() => {
    dirty = true;
    wake();
  });
  const theme = new MutationObserver(wake);
  const controller = new AbortController();
  const options = { signal: controller.signal, passive: true };
  canvas.addEventListener('webglcontextlost', lost, { signal: controller.signal });
  canvas.addEventListener('webglcontextrestored', initialize, options);
  host.addEventListener('pointermove', move, options);
  host.addEventListener('pointerleave', leave, options);
  host.addEventListener('pointerdown', click, options);
  document.addEventListener('visibilitychange', visibility, options);
  reduce.addEventListener('change', wake, options);
  intersection.observe(canvas);
  size.observe(canvas.parentElement!);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  initialize();
  return {
    wake,
    dispose() {
      disposed = true;
      controller.abort();
      intersection.disconnect();
      size.disconnect();
      theme.disconnect();
      release();
      if (!canvas.isConnected) gl?.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
export function FaultyTerminal() {
  const canvas = useRef<HTMLCanvasElement>(null),
    hold = useRef(false),
    control = useRef<ReturnType<typeof mount>>(undefined);
  const [paused, set] = useState(false);
  useEffect(() => {
    const view = mount(canvas.current!, () => hold.current);
    control.current = view;
    return () => {
      control.current = undefined;
      view?.dispose();
    };
  }, []);
  return (
    <>
      <div className="faulty-terminal-container" aria-hidden="true">
        <canvas className="faulty-terminal-canvas" ref={canvas} aria-hidden="true" />
      </div>
      <button
        className="terminalToggle icon"
        aria-label={paused ? 'Play background' : 'Pause background'}
        onClick={() => {
          hold.current = !paused;
          set(!paused);
          control.current?.wake();
        }}
      >
        {paused ? <Play size={16} /> : <Pause size={16} />}
      </button>
    </>
  );
}
