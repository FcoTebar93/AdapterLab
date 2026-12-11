import { useEffect, useRef } from 'react';

type Particle = {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  size: number;
  color: string;
  phase: number;
  speed: number;
  rotation: number;
  ambient: boolean;
};

const PALETTE = [
  '#8052ff',
  '#ffb829',
  '#15846e',
  '#c44dff',
  '#3d8bff',
  '#ff5ad5',
  '#5ef0c8',
  '#a78bfa',
  '#38bdf8',
];

function hash(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

/** Soft organic blob approximating a brain / neural cloud in unit space. */
function inBrainShape(nx: number, ny: number): boolean {
  const x = (nx - 0.5) * 2.2;
  const y = (ny - 0.48) * 2.4;
  const lobes =
    Math.exp(-((x + 0.35) ** 2) / 0.55 - (y - 0.1) ** 2 / 0.7) +
    Math.exp(-((x - 0.35) ** 2) / 0.55 - (y - 0.1) ** 2 / 0.7) +
    Math.exp(-(x ** 2) / 0.35 - ((y + 0.35) ** 2) / 0.55);
  const fold = 0.08 * Math.sin(x * 8 + y * 5) * Math.sin(y * 6);
  return lobes + fold > 0.42;
}

function buildParticles(width: number, height: number): Particle[] {
  const particles: Particle[] = [];
  const cx = width * 0.52;
  const cy = height * 0.5;
  const scale = Math.min(width, height) * 0.92;

  let i = 0;
  while (particles.length < 2200 && i < 18000) {
    i += 1;
    const nx = hash(i * 1.7);
    const ny = hash(i * 3.1 + 0.4);
    if (!inBrainShape(nx, ny)) continue;
    const jitter = (hash(i * 9.2) - 0.5) * 0.04;
    particles.push({
      x: 0,
      y: 0,
      baseX: cx + (nx - 0.5 + jitter) * scale,
      baseY: cy + (ny - 0.5 + jitter * 0.7) * scale * 0.88,
      size: 1.2 + hash(i * 4.4) * 1.6,
      color: PALETTE[Math.floor(hash(i * 2.2) * PALETTE.length)]!,
      phase: hash(i) * Math.PI * 2,
      speed: 0.35 + hash(i * 5.5) * 0.9,
      rotation: hash(i * 7.7) * Math.PI * 2,
      ambient: false,
    });
  }

  for (let a = 0; a < 180; a += 1) {
    particles.push({
      x: 0,
      y: 0,
      baseX: hash(a * 11.3) * width,
      baseY: hash(a * 17.9 + 2) * height,
      size: 1 + hash(a * 3.3) * 1.4,
      color: PALETTE[Math.floor(hash(a * 6.1) * PALETTE.length)]!,
      phase: hash(a + 90) * Math.PI * 2,
      speed: 0.2 + hash(a * 2.8) * 0.5,
      rotation: hash(a * 4.1) * Math.PI * 2,
      ambient: true,
    });
  }

  return particles;
}

function drawTriangle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rotation: number,
  color: string,
  alpha: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.9, size * 0.75);
  ctx.lineTo(-size * 0.9, size * 0.75);
  ctx.closePath();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

type Props = {
  className?: string;
};

export function ConstellationField({ className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let particles: Particle[] = [];
    let raf = 0;
    let running = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      const parent = canvas!.parentElement;
      if (!parent) return;
      const { clientWidth: w, clientHeight: h } = parent;
      canvas!.width = Math.max(1, Math.floor(w * dpr));
      canvas!.height = Math.max(1, Math.floor(h * dpr));
      canvas!.style.width = `${w}px`;
      canvas!.style.height = `${h}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles = buildParticles(w, h);
    }

    resize();
    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) observer.observe(canvas.parentElement);

    const start = performance.now();

    function frame(now: number) {
      if (!running) return;
      const w = canvas!.clientWidth;
      const h = canvas!.clientHeight;
      const t = (now - start) / 1000;
      ctx!.clearRect(0, 0, w, h);

      for (const p of particles) {
        const drift = p.ambient ? 18 : 6;
        p.x = p.baseX + Math.sin(t * p.speed + p.phase) * drift;
        p.y = p.baseY + Math.cos(t * p.speed * 0.85 + p.phase) * drift * 0.7;
        const alpha = p.ambient ? 0.35 + 0.2 * Math.sin(t + p.phase) : 0.55 + 0.35 * Math.sin(t * 0.7 + p.phase);
        drawTriangle(ctx!, p.x, p.y, p.size, p.rotation + t * 0.15 * p.speed, p.color, alpha);
      }

      raf = window.requestAnimationFrame(frame);
    }

    raf = window.requestAnimationFrame(frame);

    return () => {
      running = false;
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={className ? `constellation-canvas ${className}` : 'constellation-canvas'}
      aria-hidden="true"
    />
  );
}
