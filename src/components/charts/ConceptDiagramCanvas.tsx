import React, { useMemo, useRef } from 'react';
import { Download } from 'lucide-react';
import { cn } from '../ui/Button';

export interface DiagramNodeItem {
  id: string;
  label: string;
  subtitle?: string;
  tier: number;
  nodeType: string;
  color?: string;
}

export interface DiagramEdgeItem {
  from: string;
  to: string;
  label?: string;
}

interface ConceptDiagramCanvasProps {
  title?: string;
  chartCategory: 'flowchart' | 'mindmap' | string;
  direction?: 'TB' | 'LR' | 'RADIAL' | string;
  nodes: DiagramNodeItem[];
  edges: DiagramEdgeItem[];
  className?: string;
}

interface PositionedNode extends DiagramNodeItem {
  x: number;
  y: number;
  w: number;
  h: number;
}

const NODE_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  root: { bg: '#1D4ED8', border: '#1E40AF', text: '#FFFFFF' },
  decision: { bg: '#FEF3C7', border: '#D97706', text: '#78350F' },
  formula: { bg: '#EEF2FF', border: '#4F46E5', text: '#312E81' },
  outcome: { bg: '#ECFDF5', border: '#059669', text: '#065F46' },
  process: { bg: '#FFFFFF', border: '#CBD5E1', text: '#0F172A' },
};

function wrapLines(text: string, maxChars: number): string[] {
  const words = String(text || '').trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ' ' + w;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

export function ConceptDiagramCanvas({
  title,
  chartCategory,
  direction = 'TB',
  nodes,
  edges,
  className,
}: ConceptDiagramCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const layout = useMemo(() => {
    const safeNodes = Array.isArray(nodes) ? nodes : [];
    const safeEdges = Array.isArray(edges) ? edges : [];
    const isRadial = chartCategory === 'mindmap' || direction === 'RADIAL';
    const isLR = direction === 'LR' && !isRadial;

    const positioned: PositionedNode[] = [];
    const nodeW = 186;
    const nodeH = 66;

    if (isRadial && safeNodes.length > 0) {
      const W = 860;
      const H = 560;
      const cx = W / 2;
      const cy = H / 2;
      const root = safeNodes.find((n) => Number(n.tier) === 0) || safeNodes[0];
      positioned.push({ ...root, x: cx, y: cy, w: 200, h: 72 });

      const others = safeNodes.filter((n) => n.id !== root.id);
      const tier1 = others.filter((n) => Number(n.tier) <= 1);
      const tier2 = others.filter((n) => Number(n.tier) > 1);

      const angleMap = new Map<string, number>();

      tier1.forEach((n, idx) => {
        const angle = (idx / Math.max(1, tier1.length)) * Math.PI * 2 - Math.PI / 2;
        angleMap.set(n.id, angle);
        const r = 175;
        positioned.push({
          ...n,
          x: cx + Math.cos(angle) * r,
          y: cy + Math.sin(angle) * r,
          w: 170,
          h: 60,
        });
      });

      tier2.forEach((n, idx) => {
        const parentEdge = safeEdges.find((e) => e.to === n.id);
        const parentAngle = parentEdge ? angleMap.get(parentEdge.from) : undefined;
        const baseAngle =
          parentAngle !== undefined
            ? parentAngle + (((idx % 3) - 1) * 0.34)
            : (idx / Math.max(1, tier2.length)) * Math.PI * 2;
        const r = 305;
        positioned.push({
          ...n,
          x: Math.max(100, Math.min(W - 100, cx + Math.cos(baseAngle) * r)),
          y: Math.max(55, Math.min(H - 55, cy + Math.sin(baseAngle) * r)),
          w: 160,
          h: 56,
        });
      });

      return { width: W, height: H, positioned };
    }

    // Hierarchical TB or LR grouped by tier
    const tiersMap = new Map<number, DiagramNodeItem[]>();
    safeNodes.forEach((n) => {
      const t = Number.isFinite(n.tier) ? Number(n.tier) : 0;
      const list = tiersMap.get(t) || [];
      list.push(n);
      tiersMap.set(t, list);
    });

    const sortedTiers = [...tiersMap.keys()].sort((a, b) => a - b);
    const maxPerTier = Math.max(1, ...[...tiersMap.values()].map((l) => l.length));

    if (isLR) {
      const colGap = 240;
      const rowGap = 100;
      const W = Math.max(760, sortedTiers.length * colGap + 80);
      const H = Math.max(420, maxPerTier * rowGap + 80);

      sortedTiers.forEach((t, cIdx) => {
        const group = tiersMap.get(t) || [];
        const x = 130 + cIdx * colGap;
        const totalH = group.length * rowGap;
        const startY = (H - totalH) / 2 + rowGap / 2;
        group.forEach((n, rIdx) => {
          positioned.push({ ...n, x, y: startY + rIdx * rowGap, w: nodeW, h: nodeH });
        });
      });

      return { width: W, height: H, positioned };
    }

    // Default Top-to-Bottom
    const colGap = 216;
    const rowGap = 112;
    const W = Math.max(780, maxPerTier * colGap + 70);
    const H = Math.max(420, sortedTiers.length * rowGap + 60);

    sortedTiers.forEach((t, rIdx) => {
      const group = tiersMap.get(t) || [];
      const y = 70 + rIdx * rowGap;
      const totalW = group.length * colGap;
      const startX = (W - totalW) / 2 + colGap / 2;
      group.forEach((n, cIdx) => {
        positioned.push({ ...n, x: startX + cIdx * colGap, y, w: nodeW, h: nodeH });
      });
    });

    return { width: W, height: H, positioned };
  }, [nodes, edges, chartCategory, direction]);

  const nodeById = useMemo(() => {
    const map = new Map<string, PositionedNode>();
    layout.positioned.forEach((n) => map.set(n.id, n));
    return map;
  }, [layout.positioned]);

  const handleDownloadSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svg);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(title || 'diagram').replace(/\s+/g, '_')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const markerId = React.useId();

  return (
    <div className={cn('rounded-2xl border border-slate-200 bg-white overflow-hidden', className)}>
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-xs">
        <span className="font-bold text-slate-700">
          {chartCategory === 'mindmap' ? 'خريطة ذهنية تفاعلية' : 'مخطط انسيابي هيكلي'}
        </span>
        <button
          type="button"
          onClick={handleDownloadSvg}
          className="min-h-[34px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-blue-700 font-bold flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          <span>تصدير SVG</span>
        </button>
      </div>

      <div className="w-full overflow-x-auto bg-slate-50/50">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="w-full min-w-[620px] h-auto block"
        >
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B" />
            </marker>
          </defs>

          <rect x={0} y={0} width={layout.width} height={layout.height} fill="#F8FAFC" />

          {/* Edges */}
          {(edges || []).map((edge, idx) => {
            const from = nodeById.get(edge.from);
            const to = nodeById.get(edge.to);
            if (!from || !to) return null;

            const midX = (from.x + to.x) / 2;
            const midY = (from.y + to.y) / 2;
            const d = `M ${from.x} ${from.y} Q ${midX} ${from.y} ${to.x} ${to.y}`;

            return (
              <g key={`edge-${idx}`}>
                <path
                  d={d}
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth={2}
                  markerEnd={`url(#${markerId})`}
                />
                {edge.label && (
                  <g>
                    <rect
                      x={midX - 36}
                      y={midY - 12}
                      width={72}
                      height={20}
                      rx={6}
                      fill="#FFFFFF"
                      stroke="#E2E8F0"
                    />
                    <text
                      x={midX}
                      y={midY + 2}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight="bold"
                      fill="#334155"
                    >
                      {edge.label.slice(0, 18)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Nodes */}
          {layout.positioned.map((node) => {
            const style = NODE_COLORS[node.nodeType] || NODE_COLORS.process;
            const borderCol = node.color || style.border;
            const lines = wrapLines(node.label, 22);
            const rx = node.nodeType === 'decision' ? 18 : node.nodeType === 'root' ? 16 : 12;

            return (
              <g key={node.id} transform={`translate(${node.x - node.w / 2}, ${node.y - node.h / 2})`}>
                <rect
                  width={node.w}
                  height={node.h}
                  rx={rx}
                  fill={style.bg}
                  stroke={borderCol}
                  strokeWidth={node.nodeType === 'root' ? 2.5 : 1.75}
                />
                <text
                  x={node.w / 2}
                  y={lines.length === 1 ? node.h / 2 + 4 : lines.length === 2 ? node.h / 2 - 4 : 20}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight="bold"
                  fill={style.text}
                >
                  {lines.map((line, lIdx) => (
                    <tspan
                      key={lIdx}
                      x={node.w / 2}
                      dy={lIdx === 0 ? 0 : 15}
                    >
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
