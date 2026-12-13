import React, { useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Download,
  Crosshair,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  compileMathExpression,
  evaluateSafe,
} from '../../lib/safeMathParser';
import type {
  EquationCurveSpec,
  EquationKeyPoint,
  EquationAsymptote,
  ComplexNumberPoint,
} from '../../services/aiLearningService';
import { cn } from '../ui/Button';

interface EquationGraphPlotterProps {
  title?: string;
  plotType?: string;
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  xLabel?: string;
  yLabel?: string;
  curves?: EquationCurveSpec[];
  keyPoints?: EquationKeyPoint[];
  asymptotes?: EquationAsymptote[];
  complexNumbers?: ComplexNumberPoint[];
  integralShade?: {
    enabled: boolean;
    curveExpression?: string;
    lowerExpression?: string;
    fromX?: number;
    toX?: number;
    label?: string;
  };
  height?: number;
  theme?: 'light' | 'dark';
  className?: string;
}

const DEFAULT_COLORS = ['#2563EB', '#059669', '#D97706', '#7C3AED', '#DC2626'];

export function EquationGraphPlotter({
  title,
  plotType = 'cartesian_2d',
  xMin = -10,
  xMax = 10,
  yMin = -10,
  yMax = 10,
  xLabel = 'x',
  yLabel = 'y',
  curves = [],
  keyPoints = [],
  asymptotes = [],
  complexNumbers = [],
  integralShade,
  height = 380,
  theme = 'light',
  className,
}: EquationGraphPlotterProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const safeInitBounds = useMemo(() => {
    const x0 = Number.isFinite(xMin) && Number.isFinite(xMax) && xMax > xMin ? xMin : -10;
    const x1 = Number.isFinite(xMin) && Number.isFinite(xMax) && xMax > xMin ? xMax : 10;
    const y0 = Number.isFinite(yMin) && Number.isFinite(yMax) && yMax > yMin ? yMin : -10;
    const y1 = Number.isFinite(yMin) && Number.isFinite(yMax) && yMax > yMin ? yMax : 10;
    return { xMin: x0, xMax: x1, yMin: y0, yMax: y1 };
  }, [xMin, xMax, yMin, yMax]);

  const [bounds, setBounds] = useState(safeInitBounds);
  const [hiddenCurveIds, setHiddenCurveIds] = useState<Record<string, boolean>>({});
  const [hoverCoord, setHoverCoord] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ clientX: number; clientY: number; bounds: typeof bounds } | null>(null);

  // Sync bounds when a different equation is selected
  React.useEffect(() => {
    setBounds(safeInitBounds);
    setHiddenCurveIds({});
    setHoverCoord(null);
  }, [safeInitBounds]);

  const width = 680;
  const pad = { top: 24, right: 24, bottom: 34, left: 42 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const xScale = useMemo(
    () => d3.scaleLinear().domain([bounds.xMin, bounds.xMax]).range([pad.left, pad.left + innerW]),
    [bounds.xMin, bounds.xMax, innerW]
  );

  const yScale = useMemo(
    () => d3.scaleLinear().domain([bounds.yMin, bounds.yMax]).range([pad.top + innerH, pad.top]),
    [bounds.yMin, bounds.yMax, innerH]
  );

  const xTicks = useMemo(() => xScale.ticks(8), [xScale]);
  const yTicks = useMemo(() => yScale.ticks(7), [yScale]);

  // Sample curve paths cleanly with discontinuity breaks on poles/asymptotes
  const sampledCurves = useMemo(() => {
    const ySpan = Math.max(1e-3, bounds.yMax - bounds.yMin);
    const jumpThreshold = ySpan * 1.4;

    return (curves || []).map((curve, idx) => {
      const stroke = curve.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
      const segments: Array<Array<[number, number]>> = [];

      if (curve.kind === 'parametric' && curve.xExpression && curve.yExpression) {
        const fx = compileMathExpression(curve.xExpression);
        const fy = compileMathExpression(curve.yExpression);
        if (fx && fy) {
          const t0 = Number.isFinite(curve.tMin) ? Number(curve.tMin) : 0;
          const t1 = Number.isFinite(curve.tMax) ? Number(curve.tMax) : Math.PI * 2;
          const steps = 360;
          let current: Array<[number, number]> = [];
          for (let i = 0; i <= steps; i++) {
            const t = t0 + ((t1 - t0) * i) / steps;
            const px = evaluateSafe(fx, { t, theta: t, x: t });
            const py = evaluateSafe(fy, { t, theta: t, x: t });
            if (px !== null && py !== null && Math.abs(px) < 1e5 && Math.abs(py) < 1e5) {
              current.push([xScale(px), yScale(py)]);
            } else if (current.length > 1) {
              segments.push(current);
              current = [];
            } else {
              current = [];
            }
          }
          if (current.length > 1) segments.push(current);
        }
      } else if (curve.kind === 'polar' && curve.expression) {
        const fr = compileMathExpression(curve.expression);
        if (fr) {
          const t0 = Number.isFinite(curve.tMin) ? Number(curve.tMin) : 0;
          const t1 = Number.isFinite(curve.tMax) ? Number(curve.tMax) : Math.PI * 2;
          const steps = 360;
          let current: Array<[number, number]> = [];
          for (let i = 0; i <= steps; i++) {
            const theta = t0 + ((t1 - t0) * i) / steps;
            const r = evaluateSafe(fr, { theta, t: theta, x: theta });
            if (r !== null && Math.abs(r) < 1e5) {
              const px = r * Math.cos(theta);
              const py = r * Math.sin(theta);
              current.push([xScale(px), yScale(py)]);
            } else if (current.length > 1) {
              segments.push(current);
              current = [];
            } else {
              current = [];
            }
          }
          if (current.length > 1) segments.push(current);
        }
      } else if (curve.expression) {
        const fn = compileMathExpression(curve.expression);
        if (fn) {
          const samples = 420;
          let current: Array<[number, number]> = [];
          let prevY: number | null = null;
          for (let i = 0; i <= samples; i++) {
            const x = bounds.xMin + ((bounds.xMax - bounds.xMin) * i) / samples;
            const y = evaluateSafe(fn, { x, t: x, theta: x });
            if (
              y !== null &&
              Math.abs(y) < Math.max(500, ySpan * 15) &&
              (prevY === null || Math.abs(y - prevY) <= jumpThreshold)
            ) {
              current.push([xScale(x), yScale(y)]);
              prevY = y;
            } else {
              if (current.length > 1) segments.push(current);
              current = [];
              prevY = y !== null && Math.abs(y) < Math.max(500, ySpan * 15) ? y : null;
              if (prevY !== null) {
                current.push([xScale(x), yScale(prevY)]);
              }
            }
          }
          if (current.length > 1) segments.push(current);
        }
      }

      const lineGen = d3.line<[number, number]>().curve(d3.curveLinear);
      const pathDs = segments.map((seg) => lineGen(seg) || '').filter(Boolean);

      return {
        ...curve,
        stroke,
        pathDs,
      };
    });
  }, [curves, bounds, xScale, yScale]);

  // Definite integral area path
  const integralArea = useMemo(() => {
    if (!integralShade?.enabled || !integralShade.curveExpression) return null;
    const upperFn = compileMathExpression(integralShade.curveExpression);
    if (!upperFn) return null;
    const lowerFn = integralShade.lowerExpression
      ? compileMathExpression(integralShade.lowerExpression)
      : () => 0;

    const a = Number(integralShade.fromX ?? 0);
    const b = Number(integralShade.toX ?? 1);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    if (lo === hi) return null;

    const steps = 160;
    const topPts: Array<[number, number]> = [];
    const botPts: Array<[number, number]> = [];
    let areaVal = 0;
    let prevDiff = 0;

    for (let i = 0; i <= steps; i++) {
      const x = lo + ((hi - lo) * i) / steps;
      const yTop = evaluateSafe(upperFn, { x });
      const yBot = lowerFn ? evaluateSafe(lowerFn, { x }) ?? 0 : 0;
      if (yTop !== null) {
        topPts.push([xScale(x), yScale(yTop)]);
        botPts.push([xScale(x), yScale(yBot)]);
        const diff = yTop - yBot;
        if (i > 0) {
          areaVal += ((prevDiff + diff) / 2) * ((hi - lo) / steps);
        }
        prevDiff = diff;
      }
    }

    if (topPts.length < 2) return null;
    const polygonPts = [...topPts, ...botPts.reverse()];
    const d = d3.line<[number, number]>()(polygonPts) + 'Z';
    return {
      d,
      approxValue: areaVal,
      label: integralShade.label || `التكامل [${lo}, ${hi}]`,
    };
  }, [integralShade, xScale, yScale]);

  const handleZoom = (factor: number) => {
    const cx = (bounds.xMin + bounds.xMax) / 2;
    const cy = (bounds.yMin + bounds.yMax) / 2;
    const halfW = ((bounds.xMax - bounds.xMin) / 2) * factor;
    const halfH = ((bounds.yMax - bounds.yMin) / 2) * factor;
    setBounds({
      xMin: cx - halfW,
      xMax: cx + halfW,
      yMin: cy - halfH,
      yMax: cy + halfH,
    });
  };

  const handleReset = () => {
    setBounds(safeInitBounds);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = width / Math.max(1, rect.width);
    const scaleY = height / Math.max(1, rect.height);
    const sx = (e.clientX - rect.left) * scaleX;
    const sy = (e.clientY - rect.top) * scaleY;

    if (isDragging && dragStartRef.current) {
      const dxPx = (e.clientX - dragStartRef.current.clientX) * scaleX;
      const dyPx = (e.clientY - dragStartRef.current.clientY) * scaleY;
      const b0 = dragStartRef.current.bounds;
      const dxData = (dxPx / innerW) * (b0.xMax - b0.xMin);
      const dyData = (dyPx / innerH) * (b0.yMax - b0.yMin);
      setBounds({
        xMin: b0.xMin - dxData,
        xMax: b0.xMax - dxData,
        yMin: b0.yMin + dyData,
        yMax: b0.yMax + dyData,
      });
      return;
    }

    if (sx >= pad.left && sx <= pad.left + innerW && sy >= pad.top && sy <= pad.top + innerH) {
      setHoverCoord({
        x: xScale.invert(sx),
        y: yScale.invert(sy),
      });
    } else {
      setHoverCoord(null);
    }
  };

  const handleDownloadSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svg);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(title || 'math-plot').replace(/\s+/g, '_')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isDark = theme === 'dark';
  const originX = xScale(0);
  const originY = yScale(0);
  const clipId = React.useId();

  return (
    <div
      className={cn(
        'rounded-2xl border overflow-hidden select-none',
        isDark
          ? 'bg-slate-950 border-slate-800 text-slate-100'
          : 'bg-white border-slate-200 text-slate-900',
        className
      )}
    >
      {/* Top Plot Controls */}
      <div
        className={cn(
          'px-3.5 py-2.5 border-b flex items-center justify-between flex-wrap gap-2 text-xs',
          isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200'
        )}
      >
        <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] sm:text-xs" dir="ltr">
          <Crosshair className={cn('w-3.5 h-3.5', isDark ? 'text-cyan-400' : 'text-blue-600')} />
          {hoverCoord ? (
            <span className="font-semibold">
              (x: {hoverCoord.x.toFixed(2)}, y: {hoverCoord.y.toFixed(2)})
            </span>
          ) : (
            <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
              {plotType === 'complex_plane' ? 'Argand Plane: Re(z) / Im(z)' : 'اسحب للتحريك أو مرّر للفحص'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleZoom(0.75)}
            title="تكبير"
            className={cn(
              'min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border transition-colors',
              isDark
                ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
            )}
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(1.33)}
            title="تصغير"
            className={cn(
              'min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border transition-colors',
              isDark
                ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
            )}
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="إعادة ضبط النطاق"
            className={cn(
              'min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border transition-colors',
              isDark
                ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
            )}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            title="حفظ الرسم كملف SVG"
            className={cn(
              'min-h-[36px] px-2.5 flex items-center gap-1 rounded-lg border text-[11px] font-bold transition-colors',
              isDark
                ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-cyan-300'
                : 'border-slate-200 bg-white hover:bg-slate-100 text-blue-700'
            )}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">SVG</span>
          </button>
        </div>
      </div>

      {/* SVG Canvas (LTR so axes and numbers are mathematically standard) */}
      <div className="w-full overflow-hidden" dir="ltr">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto cursor-crosshair touch-none block"
          onPointerDown={(e) => {
            setIsDragging(true);
            dragStartRef.current = {
              clientX: e.clientX,
              clientY: e.clientY,
              bounds,
            };
          }}
          onPointerUp={() => {
            setIsDragging(false);
            dragStartRef.current = null;
          }}
          onPointerLeave={() => {
            setIsDragging(false);
            dragStartRef.current = null;
            setHoverCoord(null);
          }}
          onPointerMove={handlePointerMove}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={pad.left} y={pad.top} width={innerW} height={innerH} />
            </clipPath>
          </defs>

          {/* Background */}
          <rect
            x={0}
            y={0}
            width={width}
            height={height}
            fill={isDark ? '#0B0E17' : '#F8FAFC'}
          />
          <rect
            x={pad.left}
            y={pad.top}
            width={innerW}
            height={innerH}
            fill={isDark ? '#0F172A' : '#FFFFFF'}
            stroke={isDark ? '#1E293B' : '#E2E8F0'}
          />

          {/* Gridlines */}
          <g clipPath={`url(#${clipId})`}>
            {xTicks.map((t) => (
              <line
                key={`gx-${t}`}
                x1={xScale(t)}
                x2={xScale(t)}
                y1={pad.top}
                y2={pad.top + innerH}
                stroke={isDark ? '#1E293B' : '#F1F5F9'}
                strokeWidth={1}
              />
            ))}
            {yTicks.map((t) => (
              <line
                key={`gy-${t}`}
                x1={pad.left}
                x2={pad.left + innerW}
                y1={yScale(t)}
                y2={yScale(t)}
                stroke={isDark ? '#1E293B' : '#F1F5F9'}
                strokeWidth={1}
              />
            ))}

            {/* Principal X and Y Axes */}
            {originY >= pad.top && originY <= pad.top + innerH && (
              <line
                x1={pad.left}
                x2={pad.left + innerW}
                y1={originY}
                y2={originY}
                stroke={isDark ? '#475569' : '#64748B'}
                strokeWidth={1.5}
              />
            )}
            {originX >= pad.left && originX <= pad.left + innerW && (
              <line
                x1={originX}
                x2={originX}
                y1={pad.top}
                y2={pad.top + innerH}
                stroke={isDark ? '#475569' : '#64748B'}
                strokeWidth={1.5}
              />
            )}

            {/* Asymptotes */}
            {(asymptotes || []).map((asym, idx) => {
              if (asym.orientation === 'vertical') {
                const px = xScale(asym.value);
                return (
                  <g key={`as-${idx}`}>
                    <line
                      x1={px}
                      x2={px}
                      y1={pad.top}
                      y2={pad.top + innerH}
                      stroke="#DC2626"
                      strokeDasharray="6 4"
                      strokeWidth={1.5}
                    />
                  </g>
                );
              }
              const py = yScale(asym.value);
              return (
                <line
                  key={`as-${idx}`}
                  x1={pad.left}
                  x2={pad.left + innerW}
                  y1={py}
                  y2={py}
                  stroke="#DC2626"
                  strokeDasharray="6 4"
                  strokeWidth={1.5}
                />
              );
            })}

            {/* Definite Integral Area Shading */}
            {integralArea && (
              <path
                d={integralArea.d}
                fill={isDark ? 'rgba(6, 182, 212, 0.22)' : 'rgba(37, 99, 235, 0.16)'}
                stroke="none"
              />
            )}

            {/* Plotted Curves */}
            {sampledCurves.map(
              (c) =>
                !hiddenCurveIds[c.id] &&
                c.pathDs.map((d, segIdx) => (
                  <path
                    key={`${c.id}-${segIdx}`}
                    d={d}
                    fill="none"
                    stroke={c.stroke}
                    strokeWidth={2.5}
                    strokeDasharray={c.dashed ? '6 4' : undefined}
                    strokeLinecap="round"
                  />
                ))
            )}

            {/* Argand Complex Plane Vectors */}
            {(complexNumbers || []).map((cnItem, idx) => {
              const cx = xScale(cnItem.re);
              const cy = yScale(cnItem.im);
              const col = cnItem.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
              return (
                <g key={`complex-${idx}`}>
                  <line
                    x1={originX}
                    y1={originY}
                    x2={cx}
                    y2={cy}
                    stroke={col}
                    strokeWidth={2.4}
                  />
                  <circle cx={cx} cy={cy} r={5} fill={col} stroke="#FFFFFF" strokeWidth={1.5} />
                  <text
                    x={cx + 8}
                    y={cy - 8}
                    fontSize={11}
                    fontWeight="bold"
                    fill={isDark ? '#F8FAFC' : '#0F172A'}
                    fontFamily="monospace"
                  >
                    {cnItem.label} ({cnItem.re}, {cnItem.im}i)
                  </text>
                </g>
              );
            })}

            {/* Key Points (Roots, Extrema, Inflection, Foci) */}
            {(keyPoints || []).map((pt, idx) => {
              if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
              const px = xScale(pt.x);
              const py = yScale(pt.y);
              const fill =
                pt.kind === 'extremum'
                  ? '#DC2626'
                  : pt.kind === 'focus'
                  ? '#D97706'
                  : pt.kind === 'inflection'
                  ? '#7C3AED'
                  : '#059669';
              return (
                <g key={`kp-${idx}`}>
                  <circle cx={px} cy={py} r={5} fill={fill} stroke="#FFFFFF" strokeWidth={1.5} />
                  <text
                    x={px + 8}
                    y={py - 7}
                    fontSize={11}
                    fontWeight="bold"
                    fill={isDark ? '#E2E8F0' : '#0F172A'}
                  >
                    {pt.label} ({Number(pt.x).toFixed(1)}, {Number(pt.y).toFixed(1)})
                  </text>
                </g>
              );
            })}

            {/* Hover Crosshair */}
            {hoverCoord && (
              <g pointerEvents="none">
                <line
                  x1={xScale(hoverCoord.x)}
                  x2={xScale(hoverCoord.x)}
                  y1={pad.top}
                  y2={pad.top + innerH}
                  stroke={isDark ? 'rgba(148,163,184,0.45)' : 'rgba(100,116,139,0.4)'}
                  strokeDasharray="3 3"
                />
                <line
                  x1={pad.left}
                  x2={pad.left + innerW}
                  y1={yScale(hoverCoord.y)}
                  y2={yScale(hoverCoord.y)}
                  stroke={isDark ? 'rgba(148,163,184,0.45)' : 'rgba(100,116,139,0.4)'}
                  strokeDasharray="3 3"
                />
              </g>
            )}
          </g>

          {/* Axis Tick Labels */}
          {xTicks.map((t) => (
            <text
              key={`tx-${t}`}
              x={xScale(t)}
              y={pad.top + innerH + 16}
              textAnchor="middle"
              fontSize={10}
              fontFamily="monospace"
              fill={isDark ? '#94A3B8' : '#475569'}
            >
              {Number.isInteger(t) ? t : t.toFixed(1)}
            </text>
          ))}
          {yTicks.map((t) => (
            <text
              key={`ty-${t}`}
              x={pad.left - 8}
              y={yScale(t) + 3}
              textAnchor="end"
              fontSize={10}
              fontFamily="monospace"
              fill={isDark ? '#94A3B8' : '#475569'}
            >
              {Number.isInteger(t) ? t : t.toFixed(1)}
            </text>
          ))}

          {/* Axis Titles */}
          <text
            x={pad.left + innerW - 6}
            y={pad.top + innerH - 8}
            textAnchor="end"
            fontSize={11}
            fontWeight="bold"
            fill={isDark ? '#94A3B8' : '#334155'}
          >
            {plotType === 'complex_plane' ? 'Re' : xLabel}
          </text>
          <text
            x={pad.left + 8}
            y={pad.top + 14}
            textAnchor="start"
            fontSize={11}
            fontWeight="bold"
            fill={isDark ? '#94A3B8' : '#334155'}
          >
            {plotType === 'complex_plane' ? 'Im' : yLabel}
          </text>
        </svg>
      </div>

      {/* Curve Legend + Integral Summary */}
      {(sampledCurves.length > 0 || integralArea) && (
        <div
          className={cn(
            'px-3.5 py-2.5 border-t flex flex-wrap items-center gap-2 text-xs',
            isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'
          )}
        >
          {sampledCurves.map((c) => {
            const hidden = Boolean(hiddenCurveIds[c.id]);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() =>
                  setHiddenCurveIds((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                }
                className={cn(
                  'min-h-[32px] px-2.5 py-1 rounded-lg border flex items-center gap-2 font-medium transition-opacity',
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-slate-200'
                    : 'border-slate-200 bg-white text-slate-700',
                  hidden && 'opacity-45'
                )}
              >
                <span
                  className="w-3 h-1 rounded-full shrink-0"
                  style={{ backgroundColor: c.stroke }}
                />
                <span>{c.label}</span>
                {hidden ? (
                  <EyeOff className="w-3 h-3 text-slate-400" />
                ) : (
                  <Eye className="w-3 h-3 text-slate-400" />
                )}
              </button>
            );
          })}
          {integralArea && (
            <span
              className={cn(
                'px-2.5 py-1 rounded-lg border font-mono tabular-nums text-[11px]',
                isDark
                  ? 'border-cyan-500/40 bg-cyan-950/40 text-cyan-200'
                  : 'border-blue-200 bg-blue-50 text-blue-800'
              )}
            >
              {integralArea.label} ≈ {integralArea.approxValue.toFixed(3)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
