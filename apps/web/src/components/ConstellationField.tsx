import { useEffect, useRef } from 'react';

type Node = {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  layer: number;
  radius: number;
  phase: number;
  activation: number;
};

type Edge = {
  from: number;
  to: number;
  width: number;
  hue: number;
};

type Pulse = {
  edge: number;
  t: number;
  speed: number;
  color: string;
};

const COLORS = {
  iris: '#8052ff',
  saffron: '#ffb829',
  verdant: '#15846e',
  magenta: '#c44dff',
  blue: '#3d8bff',
  cyan: '#5ef0c8',
};

const PULSE_COLORS = [
  COLORS.iris,
  COLORS.saffron,
  COLORS.verdant,
  COLORS.magenta,
  COLORS.blue,
  COLORS.cyan,
];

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

function buildNetwork(width: number, height: number): { nodes: Node[]; edges: Edge[] } {
  const layerCounts = [5, 9, 12, 9, 4];
  const nodes: Node[] = [];
  const padX = width * 0.08;
  const usableW = width - padX * 2;
  const padY = height * 0.12;
  const usableH = height - padY * 2;

  for (let layer = 0; layer < layerCounts.length; layer += 1) {
    const count = layerCounts[layer]!;
    const x = padX + (layer / (layerCounts.length - 1)) * usableW;
    for (let i = 0; i < count; i += 1) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const y = padY + t * usableH;
      const jitterX = (hash(layer * 40 + i * 7) - 0.5) * width * 0.018;
      const jitterY = (hash(layer * 55 + i * 11) - 0.5) * height * 0.02;
      const seed = layer * 100 + i;
      nodes.push({
        x: 0,
        y: 0,
        baseX: x + jitterX,
        baseY: y + jitterY,
        layer,
        radius: layer === 0 || layer === layerCounts.length - 1 ? 5.5 : 4 + hash(seed) * 2.2,
        phase: hash(seed * 3.1) * Math.PI * 2,
        activation: 0,
      });
    }
  }

  const edges: Edge[] = [];
  let edgeId = 0;
  for (let layer = 0; layer < layerCounts.length - 1; layer += 1) {
    const fromStart = layerCounts.slice(0, layer).reduce((a, b) => a + b, 0);
    const toStart = fromStart + layerCounts[layer]!;
    const fromCount = layerCounts[layer]!;
    const toCount = layerCounts[layer + 1]!;

    for (let i = 0; i < fromCount; i += 1) {
      for (let j = 0; j < toCount; j += 1) {
        // Sparse modern look: keep ~55% of possible edges, denser near diagonal
        const rowDist = Math.abs(i / Math.max(1, fromCount - 1) - j / Math.max(1, toCount - 1));
        const keep = hash(edgeId * 1.7 + layer) < 0.42 + (1 - rowDist) * 0.35;
        edgeId += 1;
        if (!keep) continue;
        edges.push({
          from: fromStart + i,
          to: toStart + j,
          width: 0.6 + hash(edgeId * 2.3) * 0.9,
          hue: Math.floor(hash(edgeId * 4.1) * PULSE_COLORS.length),
        });
      }
    }
  }

  return { nodes, edges };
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
    let pulses: Pulse[] = [];
    let raf = 0;
    let running = true;
    let spawnAcc = 0;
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
      const net = buildNetwork(w, h);
      nodes = net.nodes;
      edges = net.edges;
      pulses = [];
    }

    resize();
    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) observer.observe(canvas.parentElement);

    const start = performance.now();
    let last = start;

    function spawnPulses(count: number) {
      if (edges.length === 0) return;
      for (let i = 0; i < count; i += 1) {
        const edge = Math.floor(hash(performance.now() * 0.001 + i * 17.3) * edges.length) % edges.length;
        const e = edges[edge]!;
        pulses.push({
          edge,
          t: 0,
          speed: 0.35 + hash(edge * 9.1 + i) * 0.55,
          color: PULSE_COLORS[e.hue % PULSE_COLORS.length]!,
        });
      }
    }

    function frame(now: number) {
      if (!running) return;
      const w = canvas!.clientWidth;
      const h = canvas!.clientHeight;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;

      ctx!.clearRect(0, 0, w, h);

      // Soft radial void glow behind the net
      const glow = ctx!.createRadialGradient(w * 0.55, h * 0.5, 0, w * 0.55, h * 0.5, Math.min(w, h) * 0.55);
      glow.addColorStop(0, 'rgba(128, 82, 255, 0.07)');
      glow.addColorStop(0.55, 'rgba(21, 132, 110, 0.03)');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx!.fillStyle = glow;
      ctx!.fillRect(0, 0, w, h);

      // Update node positions (subtle breathing)
      for (const node of nodes) {
        node.x = node.baseX + Math.sin(t * 0.55 + node.phase) * 3.5;
        node.y = node.baseY + Math.cos(t * 0.48 + node.phase * 1.3) * 3;
        node.activation *= Math.exp(-dt * 3.2);
      }

      // Edges
      for (let i = 0; i < edges.length; i += 1) {
        const e = edges[i]!;
        const a = nodes[e.from]!;
        const b = nodes[e.to]!;
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2 + Math.sin(t * 0.4 + i * 0.15) * 6;
        const color = PULSE_COLORS[e.hue % PULSE_COLORS.length]!;
        const energy = Math.max(a.activation, b.activation);

        ctx!.beginPath();
        ctx!.moveTo(a.x, a.y);
        ctx!.quadraticCurveTo(midX, midY, b.x, b.y);
        ctx!.strokeStyle = rgba(color, 0.08 + energy * 0.22);
        ctx!.lineWidth = e.width;
        ctx!.stroke();
      }

      // Pulses along edges
      spawnAcc += dt;
      if (spawnAcc > 0.12) {
        spawnAcc = 0;
        spawnPulses(2 + Math.floor(hash(t * 3) * 3));
      }

      const nextPulses: Pulse[] = [];
      for (const pulse of pulses) {
        pulse.t += dt * pulse.speed;
        if (pulse.t > 1) {
          const edge = edges[pulse.edge];
          if (edge) {
            nodes[edge.to]!.activation = Math.min(1, nodes[edge.to]!.activation + 0.85);
            // Cascade: occasionally fire outgoing edges
            if (hash(pulse.t * 40 + pulse.edge) > 0.55) {
              for (let i = 0; i < edges.length; i += 1) {
                if (edges[i]!.from === edge.to && hash(i * 1.9 + t) > 0.72) {
                  nextPulses.push({
                    edge: i,
                    t: 0,
                    speed: 0.4 + hash(i * 5.2) * 0.5,
                    color: pulse.color,
                  });
                }
              }
            }
          }
          continue;
        }

        const e = edges[pulse.edge];
        if (!e) continue;
        const a = nodes[e.from]!;
        const b = nodes[e.to]!;
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2 + Math.sin(t * 0.4 + pulse.edge * 0.15) * 6;
        const u = pulse.t;
        // Quadratic bezier point
        const x = (1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * midX + u * u * b.x;
        const y = (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * midY + u * u * b.y;

        const trail = ctx!.createRadialGradient(x, y, 0, x, y, 10);
        trail.addColorStop(0, rgba(pulse.color, 0.95));
        trail.addColorStop(0.4, rgba(pulse.color, 0.35));
        trail.addColorStop(1, rgba(pulse.color, 0));
        ctx!.fillStyle = trail;
        ctx!.beginPath();
        ctx!.arc(x, y, 10, 0, Math.PI * 2);
        ctx!.fill();

        ctx!.beginPath();
        ctx!.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx!.fillStyle = '#ffffff';
        ctx!.globalAlpha = 0.9;
        ctx!.fill();
        ctx!.globalAlpha = 1;

        nextPulses.push(pulse);
      }
      pulses = nextPulses.slice(-120);

      // Nodes
      for (const node of nodes) {
        const isEdge = node.layer === 0 || node.layer === 4;
        const color = isEdge ? COLORS.iris : node.layer === 2 ? COLORS.verdant : COLORS.magenta;
        const pulse = 0.55 + 0.45 * node.activation;
        const r = node.radius * (1 + node.activation * 0.35);

        const halo = ctx!.createRadialGradient(node.x, node.y, 0, node.x, node.y, r * 4.5);
        halo.addColorStop(0, rgba(color, 0.28 * pulse));
        halo.addColorStop(1, rgba(color, 0));
        ctx!.fillStyle = halo;
        ctx!.beginPath();
        ctx!.arc(node.x, node.y, r * 4.5, 0, Math.PI * 2);
        ctx!.fill();

        ctx!.beginPath();
        ctx!.arc(node.x, node.y, r, 0, Math.PI * 2);
        ctx!.fillStyle = rgba(color, 0.35 + 0.5 * node.activation);
        ctx!.fill();
        ctx!.lineWidth = 1.25;
        ctx!.strokeStyle = rgba('#ffffff', 0.55 + 0.35 * node.activation);
        ctx!.stroke();

        ctx!.beginPath();
        ctx!.arc(node.x - r * 0.25, node.y - r * 0.25, r * 0.35, 0, Math.PI * 2);
        ctx!.fillStyle = rgba('#ffffff', 0.35);
        ctx!.fill();
      }

      // Ambient micro-nodes
      for (let i = 0; i < 40; i += 1) {
        const ax = hash(i * 3.3) * w;
        const ay = hash(i * 7.1 + 1) * h;
        const ox = Math.sin(t * 0.3 + i) * 12;
        const oy = Math.cos(t * 0.25 + i * 1.4) * 10;
        ctx!.beginPath();
        ctx!.arc(ax + ox, ay + oy, 1.1, 0, Math.PI * 2);
        ctx!.fillStyle = rgba(PULSE_COLORS[i % PULSE_COLORS.length]!, 0.22);
        ctx!.fill();
      }

      raf = window.requestAnimationFrame(frame);
    }

    spawnPulses(8);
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
