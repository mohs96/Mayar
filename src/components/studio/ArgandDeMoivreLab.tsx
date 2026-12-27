import React, { useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { MathMarkdown } from '../ui/MathMarkdown';

const SVG_SIZE = 340;
const CENTER = SVG_SIZE / 2;
const SCALE = 34; // px per unit (-4..+4 grid)
const MAX_COORD = 4.2;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function getQuadrantLabel(x: number, y: number): string {
  if (Math.abs(x) < 0.05 && Math.abs(y) < 0.05) return 'نقطة الأصل';
  if (Math.abs(x) < 0.05) return y > 0 ? 'المحور التخيلي الموجب' : 'المحور التخيلي السالب';
  if (Math.abs(y) < 0.05) return x > 0 ? 'المحور الحقيقي الموجب' : 'المحور الحقيقي السالب';
  if (x > 0 && y > 0) return 'الربع الأول';
  if (x < 0 && y > 0) return 'الربع الثاني';
  if (x < 0 && y < 0) return 'الربع الثالث';
  return 'الربع الرابع';
}

function formatThetaPi(thetaRad: number): string {
  const ratio = thetaRad / Math.PI;
  const known: Array<[number, string]> = [
    [0, '0'],
    [1 / 6, '\\frac{\\pi}{6}'],
    [1 / 4, '\\frac{\\pi}{4}'],
    [1 / 3, '\\frac{\\pi}{3}'],
    [1 / 2, '\\frac{\\pi}{2}'],
    [2 / 3, '\\frac{2\\pi}{3}'],
    [3 / 4, '\\frac{3\\pi}{4}'],
    [5 / 6, '\\frac{5\\pi}{6}'],
    [1, '\\pi'],
    [7 / 6, '\\frac{7\\pi}{6}'],
    [5 / 4, '\\frac{5\\pi}{4}'],
    [4 / 3, '\\frac{4\\pi}{3}'],
    [3 / 2, '\\frac{3\\pi}{2}'],
    [5 / 3, '\\frac{5\\pi}{3}'],
    [7 / 4, '\\frac{7\\pi}{4}'],
    [11 / 6, '\\frac{11\\pi}{6}'],
  ];
  for (const [val, tex] of known) {
    if (Math.abs(ratio - val) < 0.025) return tex;
  }
  return `${round2(thetaRad)}\\text{ rad}`;
}

export function ArgandDeMoivreLab() {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState(false);

  // Default to z = 1 + sqrt(3)i (~1.73i) so polar angle is pi/3 clearly
  const [x, setX] = useState<number>(1);
  const [y, setY] = useState<number>(1.73);
  const [demoivreMode, setDemoivreMode] = useState<boolean>(false);
  const [rootN, setRootN] = useState<number>(3);

  const r = Math.hypot(x, y);
  const thetaRad = useMemo(() => {
    const raw = Math.atan2(y, x);
    return raw < 0 ? raw + 2 * Math.PI : raw;
  }, [x, y]);
  const thetaDeg = (thetaRad * 180) / Math.PI;
  const quadrant = getQuadrantLabel(x, y);
  const thetaLatex = formatThetaPi(thetaRad);

  const roots = useMemo(() => {
    if (!demoivreMode || r < 0.01) return [];
    const rootRadius = Math.pow(r, 1 / rootN);
    return Array.from({ length: rootN }, (_, k) => {
      const ang = (thetaRad + 2 * Math.PI * k) / rootN;
      const rx = rootRadius * Math.cos(ang);
      const ry = rootRadius * Math.sin(ang);
      return {
        k,
        ang,
        rx,
        ry,
        radius: rootRadius,
        px: CENTER + rx * SCALE,
        py: CENTER - ry * SCALE,
      };
    });
  }, [demoivreMode, r, rootN, thetaRad]);

  const polygonPoints = roots.map((pt) => `${pt.px},${pt.py}`).join(' ');
  const rootCircleRadiusPx = r > 0.01 ? Math.pow(r, 1 / rootN) * SCALE : 0;

  const updateFromPointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scaleX = SVG_SIZE / Math.max(rect.width, 1);
    const scaleY = SVG_SIZE / Math.max(rect.height, 1);
    const sx = (clientX - rect.left) * scaleX;
    const sy = (clientY - rect.top) * scaleY;
    const nextX = Math.max(-MAX_COORD, Math.min(MAX_COORD, (sx - CENTER) / SCALE));
    const nextY = Math.max(-MAX_COORD, Math.min(MAX_COORD, (CENTER - sy) / SCALE));
    // Gentle 0.1 snapping for super clean classroom demonstrations
    setX(Math.round(nextX * 20) / 20);
    setY(Math.round(nextY * 20) / 20);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = () => setDragging(false);

  const vecPx = CENTER + x * SCALE;
  const vecPy = CENTER - y * SCALE;
  const polarLatex = `z = ${round2(r)}\\left(\\cos(${thetaLatex}) + i\\sin(${thetaLatex})\\right)`;
  const cartesianLatex = `z = ${round2(x)} ${y >= 0 ? '+' : '-'} ${round2(Math.abs(y))}i`;

  const gridLines = [-4, -3, -2, -1, 0, 1, 2, 3, 4];

  return (
    <div dir="rtl" className="space-y-4 rounded-2xl border border-[#E5E3F0] bg-[#FFFFFF] p-4 sm:p-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-cairo text-sm font-bold text-[#231B42]">
            مختبر آركاند ونتيجة مبرهنة ديموافر التفاعلي
          </h3>
          <p className="text-xs text-[#6B6682]">
            اسحب المتجه $z$ على المستوى المركب لرؤية المقياس والسعة الأساسية والأرباع لحظياً.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setX(1);
              setY(1.73);
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E3F0] text-[#5E5875] hover:bg-[#F8F7FC]"
            title="إعادة الضبط"
            aria-label="إعادة الضبط"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setDemoivreMode((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
              demoivreMode
                ? 'border-[#4D3C82] bg-[#4D3C82] text-white'
                : 'border-[#DCD7EC] bg-[#F5F3FB] text-[#4D3C82] hover:bg-[#ECE8F8]'
            }`}
          >
            وضع نتيجة مبرهنة ديموافر
          </button>
        </div>
      </div>

      {/* Root Slider when De Moivre Mode is Active */}
      {demoivreMode ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E5E3F0] bg-[#FAF9FE] px-4 py-2.5">
          <label className="text-xs font-bold text-[#4D3C82]">
            درجة الجذر <span dir="ltr" className="tabular-nums">n = {rootN}</span>
          </label>
          <input
            type="range"
            min={2}
            max={6}
            step={1}
            value={rootN}
            onChange={(e) => setRootN(Number(e.target.value))}
            className="flex-1 accent-[#4D3C82]"
          />
          <span className="text-xs text-[#6B6682] tabular-nums">
            نصف قطر الجذور: r^(1/{rootN}) = {round2(Math.pow(Math.max(r, 0), 1 / rootN))}
          </span>
        </div>
      ) : null}

      {/* Interactive SVG Complex Plane */}
      <div className="flex justify-center">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="h-auto w-full max-w-[340px] touch-none select-none rounded-2xl border border-[#E5E3F0] bg-[#FAF9FE] cursor-crosshair"
          aria-label="مستوى آركاند المركب التفاعلي"
        >
          {/* Grid Lines */}
          {gridLines.map((g) => (
            <React.Fragment key={g}>
              <line
                x1={CENTER + g * SCALE}
                y1={0}
                x2={CENTER + g * SCALE}
                y2={SVG_SIZE}
                stroke={g === 0 ? '#8B85C9' : '#EAE7F4'}
                strokeWidth={g === 0 ? 1.6 : 1}
              />
              <line
                x1={0}
                y1={CENTER - g * SCALE}
                x2={SVG_SIZE}
                y2={CENTER - g * SCALE}
                stroke={g === 0 ? '#8B85C9' : '#EAE7F4'}
                strokeWidth={g === 0 ? 1.6 : 1}
              />
            </React.Fragment>
          ))}

          {/* Axis Labels */}
          <text x={SVG_SIZE - 16} y={CENTER - 8} fontSize="11" fill="#4D3C82" fontWeight="700">
            Re
          </text>
          <text x={CENTER + 8} y={16} fontSize="11" fill="#4D3C82" fontWeight="700">
            Im
          </text>

          {/* Reference Modulus Circle */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={r * SCALE}
            fill="none"
            stroke="#C9C0E4"
            strokeDasharray="4 4"
            strokeWidth={1.2}
          />

          {/* De Moivre Inscribed Regular Polygon */}
          {demoivreMode && roots.length >= 2 ? (
            <>
              <circle
                cx={CENTER}
                cy={CENTER}
                r={rootCircleRadiusPx}
                fill="rgba(240, 183, 117, 0.08)"
                stroke="#D99B52"
                strokeWidth={1.4}
              />
              <polygon
                points={polygonPoints}
                fill="rgba(77, 60, 130, 0.12)"
                stroke="#4D3C82"
                strokeWidth={1.6}
              />
              {roots.map((pt) => (
                <g key={pt.k}>
                  <line
                    x1={CENTER}
                    y1={CENTER}
                    x2={pt.px}
                    y2={pt.py}
                    stroke="#8B85C9"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                  <circle cx={pt.px} cy={pt.py} r={5.5} fill="#F0B775" stroke="#5C3408" strokeWidth={1.4} />
                  <text
                    x={pt.px + (pt.rx >= 0 ? 8 : -20)}
                    y={pt.py + (pt.ry >= 0 ? -7 : 14)}
                    fontSize="10"
                    fontWeight="700"
                    fill="#3D2E6B"
                  >
                    w{pt.k}
                  </text>
                </g>
              ))}
            </>
          ) : null}

          {/* Right-angle projection guides */}
          <line x1={vecPx} y1={vecPy} x2={vecPx} y2={CENTER} stroke="#B5AECB" strokeDasharray="3 3" strokeWidth={1} />
          <line x1={vecPx} y1={vecPy} x2={CENTER} y2={vecPy} stroke="#B5AECB" strokeDasharray="3 3" strokeWidth={1} />

          {/* Main Vector z */}
          <line x1={CENTER} y1={CENTER} x2={vecPx} y2={vecPy} stroke="#4D3C82" strokeWidth={2.6} strokeLinecap="round" />
          <circle cx={CENTER} cy={CENTER} r={3.5} fill="#4D3C82" />
          <circle cx={vecPx} cy={vecPy} r={8.5} fill="#4D3C82" stroke="#FFFFFF" strokeWidth={2.5} />
          <text
            x={vecPx + (x >= 0 ? 11 : -20)}
            y={vecPy + (y >= 0 ? -10 : 18)}
            fontSize="12"
            fontWeight="700"
            fill="#231B42"
          >
            z
          </text>
        </svg>
      </div>

      {/* Live Numeric & KaTeX Readouts */}
      <div className="grid grid-cols-2 gap-2.5 text-center sm:grid-cols-3 tabular-nums">
        <div className="rounded-xl border border-[#ECEAF4] bg-[#FAF9FE] p-2.5">
          <span className="block text-[10px] font-semibold text-[#6B6682]">المقياس (r)</span>
          <span className="font-cairo text-sm font-bold text-[#231B42]">{round2(r)}</span>
        </div>
        <div className="rounded-xl border border-[#ECEAF4] bg-[#FAF9FE] p-2.5">
          <span className="block text-[10px] font-semibold text-[#6B6682]">الربع</span>
          <span className="font-cairo text-xs font-bold text-[#4D3C82]">{quadrant}</span>
        </div>
        <div className="col-span-2 rounded-xl border border-[#ECEAF4] bg-[#FAF9FE] p-2.5 sm:col-span-1">
          <span className="block text-[10px] font-semibold text-[#6B6682]">السعة الأساسية (θ)</span>
          <span className="font-cairo text-sm font-bold text-[#231B42]">
            {round2(thetaDeg)}°
          </span>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-[#DDD8EE] bg-[#F5F3FB] px-4 py-3 text-center">
        <div dir="ltr" className="text-sm text-[#231B42]">
          <MathMarkdown forceDir="ltr" content={`$${cartesianLatex}$`} inline />
        </div>
        <div dir="ltr" className="text-sm text-[#4D3C82]">
          <MathMarkdown forceDir="ltr" content={`$${polarLatex}$`} inline />
        </div>
      </div>

      {/* De Moivre Live Root Coordinates */}
      {demoivreMode && roots.length > 0 ? (
        <div className="space-y-1.5 rounded-xl border border-[#ECC99A] bg-[#FDF6EB] p-3">
          <p className="font-cairo text-xs font-bold text-[#5C3408]">
            إحداثيات الجذور النونية (n = {rootN}):
          </p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {roots.map((pt) => (
              <div
                key={pt.k}
                dir="ltr"
                className="rounded-lg bg-[#FFFFFF] px-2.5 py-1.5 text-center text-xs text-[#231B42] tabular-nums"
              >
                <MathMarkdown
                  forceDir="ltr"
                  content={`$w_${pt.k} = ${round2(pt.rx)} ${pt.ry >= 0 ? '+' : '-'} ${round2(Math.abs(pt.ry))}i$`}
                  inline
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
