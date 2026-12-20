import { useEffect, useRef } from 'react';

type Node = {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  z: number;
  radius: number;
  phase: number;
  color: string;
};

type Edge = {
  from: number;
  to: number;
  width: number;
  phase: number;
  speed: number;
  duty: number;
  color: string;
  depth: number;
};

type NebulaBlob = {
  nx: number;
  ny: number;
  radius: number;
  color: string;
  phase: number;
};

const PALETTE = ['#e6a23c', '#2f9e7b', '#f2efe8', '#c48a2e', '#5ec4a0', '#a8a59c', '#d4b06a'];
const PARALLAX_BASE = 1.2;
const PARALLAX_DEPTH = 2.4;

function parallaxAmplitude(z: number): number {
  return PARALLAX_BASE + z * PARALLAX_DEPTH;
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function inBrain(nx: number, ny: number): boolean {
  const x = (nx - 0.5) * 2.15;
  const y = (ny - 0.48) * 2.35;

  const left = Math.exp(-((x + 0.38) ** 2) / 0.52 - ((y - 0.05) ** 2) / 0.72);
  const right = Math.exp(-((x - 0.38) ** 2) / 0.52 - ((y - 0.05) ** 2) / 0.72);
  const stem = Math.exp(-(x ** 2) / 0.28 - ((y + 0.42) ** 2) / 0.48);
  const cortex = Math.exp(-(x ** 2) / 0.95 - ((y - 0.35) ** 2) / 0.55);
  const sulci = 0.07 * Math.sin(x * 9 + y * 4) * Math.sin(y * 7 - x * 3);
  return left + right + stem * 0.85 + cortex * 0.55 + sulci > 0.4;
}

function screenPos(
  nx: number,
  ny: number,
  z: number,
  width: number,
  height: number,
  t: number,
  phase: number,
) {
  const cx = width * 0.52;
  const cy = height * 0.5;
  const scale = Math.min(width, height) * (0.78 + z * 0.28);
  const parallax = parallaxAmplitude(z);
  const x = cx + (nx - 0.5) * scale * 1.05 + Math.sin(t * (0.2 + z * 0.25) + phase) * parallax;
  const y =
    cy + (ny - 0.5) * scale * 0.9 + Math.cos(t * (0.18 + z * 0.22) + phase * 1.3) * parallax * 0.75;
  return { x, y };
}

function buildScene(width: number, height: number) {
  const nodes: Node[] = [];
  const minSepScreen = Math.max(12, Math.min(width, height) * 0.024);
  const targetCount = 160;

  let i = 0;
  while (nodes.length < targetCount && i < 120000) {
    i += 1;
    const nx = hash(i * 1.9);
    const ny = hash(i * 3.7 + 0.2);
    if (!inBrain(nx, ny)) continue;

    const z = hash(i * 6.1);
    const radius = (1.35 + hash(i * 5.2) * 1.55) * (0.55 + z * 0.85);
    const approx = screenPos(nx, ny, z, width, height, 0, 0);
    const driftBudget = parallaxAmplitude(z);

    let overlaps = false;
    for (const existing of nodes) {
      const other = screenPos(existing.baseX, existing.baseY, existing.z, width, height, 0, 0);
      const otherDrift = parallaxAmplitude(existing.z);
      const needed =
        minSepScreen + radius + existing.radius + driftBudget + otherDrift;
      if (Math.hypot(approx.x - other.x, approx.y - other.y) < needed) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    nodes.push({
      x: 0,
      y: 0,
      baseX: nx,
      baseY: ny,
      z,
      radius,
      phase: hash(i) * Math.PI * 2,
      color: PALETTE[Math.floor(hash(i * 2.4) * PALETTE.length)]!,
    });
  }

  nodes.sort((a, b) => a.z - b.z);

  const edges: Edge[] = [];
  const maxDist = Math.min(width, height) * 0.14;
  const maxNeighbors = 4;
  const seen = new Set<string>();

  for (let a = 0; a < nodes.length; a += 1) {
    const pa = screenPos(nodes[a]!.baseX, nodes[a]!.baseY, nodes[a]!.z, width, height, 0, 0);
    const distances: { b: number; d: number }[] = [];
    for (let b = 0; b < nodes.length; b += 1) {
      if (a === b) continue;
      if (Math.abs(nodes[a]!.z - nodes[b]!.z) > 0.38) continue;
      const pb = screenPos(nodes[b]!.baseX, nodes[b]!.baseY, nodes[b]!.z, width, height, 0, 0);
      const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
      if (d < maxDist) distances.push({ b, d });
    }
    distances.sort((p, q) => p.d - q.d);

    let added = 0;
    for (const { b, d } of distances) {
      if (added >= maxNeighbors) break;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (seen.has(key)) continue;
      if (d > maxDist * 0.75 && hash(a * 31 + b * 17) > 0.5) continue;
      seen.add(key);
      added += 1;
      const depth = (nodes[a]!.z + nodes[b]!.z) * 0.5;
      edges.push({
        from: a,
        to: b,
        width: (0.8 + (1 - d / maxDist) * 1.1) * (0.55 + depth * 0.7),
        phase: hash(a * 13 + b * 7) * Math.PI * 2,
        speed: 0.35 + hash(a * 3 + b) * 0.75,
        duty: 0.16 + hash(a * 19 + b * 23) * 0.38,
        color: PALETTE[Math.floor(hash(a * 5 + b * 9) * PALETTE.length)]!,
        depth,
      });
    }
  }

  const blobs: NebulaBlob[] = [];
  for (let b = 0; b < 7; b += 1) {
    let nx = 0.35 + hash(b * 8.1) * 0.3;
    let ny = 0.35 + hash(b * 5.4 + 1) * 0.3;
    let tries = 0;
    while (!inBrain(nx, ny) && tries < 12) {
      tries += 1;
      nx = hash(b * 9.2 + tries) * 0.6 + 0.2;
      ny = hash(b * 7.7 + tries * 2) * 0.55 + 0.22;
    }
    blobs.push({
      nx,
      ny,
      radius: Math.min(width, height) * (0.12 + hash(b * 3.2) * 0.16),
      color: PALETTE[Math.floor(hash(b * 2.8) * PALETTE.length)]!,
      phase: hash(b * 1.4) * Math.PI * 2,
    });
  }

  return { nodes, edges, blobs };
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

    let nodes: Node[] = [];
    let edges: Edge[] = [];
    let blobs: NebulaBlob[] = [];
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
      const scene = buildScene(w, h);
      nodes = scene.nodes;
      edges = scene.edges;
      blobs = scene.blobs;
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

      const voidGlow = ctx!.createRadialGradient(
        w * 0.52,
        h * 0.5,
        0,
        w * 0.52,
        h * 0.5,
        Math.min(w, h) * 0.62,
      );
      voidGlow.addColorStop(0, 'rgba(128, 82, 255, 0.07)');
      voidGlow.addColorStop(0.45, 'rgba(21, 132, 110, 0.035)');
      voidGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx!.fillStyle = voidGlow;
      ctx!.fillRect(0, 0, w, h);

      for (const blob of blobs) {
        const pos = screenPos(blob.nx, blob.ny, 0.25, w, h, t * 0.4, blob.phase);
        const pulse = 0.85 + 0.15 * Math.sin(t * 0.35 + blob.phase);
        const r = blob.radius * pulse;
        const g = ctx!.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, r);
        g.addColorStop(0, rgba(blob.color, 0.1));
        g.addColorStop(0.45, rgba(blob.color, 0.04));
        g.addColorStop(1, rgba(blob.color, 0));
        ctx!.fillStyle = g;
        ctx!.beginPath();
        ctx!.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx!.fill();
      }

      for (const node of nodes) {
        const pos = screenPos(node.baseX, node.baseY, node.z, w, h, t, node.phase);
        node.x = pos.x;
        node.y = pos.y;
      }

      const edgeOrder = edges.slice().sort((a, b) => a.depth - b.depth);
      for (const edge of edgeOrder) {
        const a = nodes[edge.from]!;
        const b = nodes[edge.to]!;

        const cycle = ((t * edge.speed + edge.phase) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const u = cycle / (Math.PI * 2);
        const half = edge.duty * 0.5;
        const dist = Math.abs(u - 0.5);
        if (dist > half) continue;

        const lit = 1 - dist / half;
        const soft = lit * lit * (3 - 2 * lit);
        const depthFade = 0.35 + edge.depth * 0.65;

        ctx!.beginPath();
        ctx!.moveTo(a.x, a.y);
        ctx!.lineTo(b.x, b.y);
        ctx!.strokeStyle = rgba(edge.color, (0.12 + soft * 0.65) * depthFade);
        ctx!.lineWidth = edge.width * (0.8 + soft * 1.1);
        ctx!.lineCap = 'round';
        ctx!.stroke();

        ctx!.beginPath();
        ctx!.moveTo(a.x, a.y);
        ctx!.lineTo(b.x, b.y);
        ctx!.strokeStyle = rgba(edge.color, soft * 0.2 * depthFade);
        ctx!.lineWidth = edge.width * (2 + soft * 2.6);
        ctx!.stroke();
      }

      for (const node of nodes) {
        const depthFade = 0.3 + node.z * 0.7;
        const glow = 0.5 + 0.3 * Math.sin(t * 0.45 + node.phase);
        const r = node.radius;

        const halo = ctx!.createRadialGradient(node.x, node.y, 0, node.x, node.y, r * (3 + node.z * 2));
        halo.addColorStop(0, rgba(node.color, 0.2 * glow * depthFade));
        halo.addColorStop(1, rgba(node.color, 0));
        ctx!.fillStyle = halo;
        ctx!.beginPath();
        ctx!.arc(node.x, node.y, r * (3 + node.z * 2), 0, Math.PI * 2);
        ctx!.fill();

        ctx!.beginPath();
        ctx!.arc(node.x, node.y, r, 0, Math.PI * 2);
        ctx!.fillStyle = rgba(node.color, 0.35 * depthFade + 0.25);
        ctx!.fill();
        ctx!.lineWidth = 0.8 + node.z * 0.6;
        ctx!.strokeStyle = rgba('#ffffff', 0.2 + 0.35 * depthFade);
        ctx!.stroke();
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
