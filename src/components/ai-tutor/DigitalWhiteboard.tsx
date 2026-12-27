import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { WhiteboardCommand } from '../../services/aiTutorService';
import { Button } from '../ui/Button';
import {
  PenTool,
  Eraser,
  Trash2,
  Undo2,
  Grid,
  Send,
  ChevronRight,
  ChevronLeft,
  Presentation,
} from 'lucide-react';

interface DigitalWhiteboardProps {
  commands?: WhiteboardCommand[];
  onSendDrawingToTutor: (imageDataUrl: string, promptText: string) => void;
  isBusy?: boolean;
}

export function DigitalWhiteboard({
  commands = [],
  onSendDrawingToTutor,
  isBusy = false,
}: DigitalWhiteboardProps) {
  const [activeTab, setActiveTab] = useState<'projection' | 'canvas'>(
    commands.length > 0 ? 'projection' : 'canvas'
  );
  const [visibleSteps, setVisibleSteps] = useState<number>(commands.length);

  // Canvas state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [color, setColor] = useState('#1e293b');
  const [lineWidth, setLineWidth] = useState(3);
  const [showGrid, setShowGrid] = useState(true);
  const [history, setHistory] = useState<string[]>([]);
  const [drawingNote, setDrawingNote] = useState('');

  useEffect(() => {
    if (commands.length > 0) {
      setVisibleSteps(commands.length);
      setActiveTab('projection');
    }
  }, [commands]);

  // Initialize white canvas once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHistory([canvas.toDataURL('image/png')]);
  }, []);

  const getCoords = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    if ('touches' in e && e.touches.length > 0) {
      return {
        x: (e.touches[0].clientX - rect.left) * scaleX,
        y: (e.touches[0].clientY - rect.top) * scaleY,
      };
    }
    const mouseEvt = e as React.MouseEvent<HTMLCanvasElement>;
    return {
      x: (mouseEvt.clientX - rect.left) * scaleX,
      y: (mouseEvt.clientY - rect.top) * scaleY,
    };
  };

  const startDraw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = tool === 'eraser' ? '#ffffff' : color;
    ctx.lineWidth = tool === 'eraser' ? 18 : lineWidth;
    setIsDrawing(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const snap = canvas.toDataURL('image/png');
      setHistory((prev) => [...prev.slice(-15), snap]);
    }
  };

  const handleUndo = () => {
    if (history.length <= 1) return;
    const prevList = history.slice(0, -1);
    const lastSnap = prevList[prevList.length - 1];
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx && lastSnap) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
      };
      img.src = lastSnap;
      setHistory(prevList);
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHistory([canvas.toDataURL('image/png')]);
  };

  const handleSubmitCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const prompt =
      drawingNote.trim() || 'افحص حلي أو رسمي الموضح على السبورة الرقمية، وأخبرني أين أخطأت وكيف أكمل.';
    onSendDrawingToTutor(dataUrl, prompt);
  };

  const shownCommands = commands.slice(0, visibleSteps);

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col">
      {/* Header Tabs */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
        <div className="flex items-center gap-2">
          <Presentation className="w-4 h-4 text-primary-600" />
          <span className="text-xs font-bold text-slate-900 font-cairo">السبورة الرقمية التفاعلية</span>
        </div>
        <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('projection')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
              activeTab === 'projection' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            لوح المعلم ({commands.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('canvas')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
              activeTab === 'canvas' ? 'bg-primary-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            لوح رسم الطالب
          </button>
        </div>
      </div>

      {/* Tab 1: AI Teacher Projection */}
      {activeTab === 'projection' && (
        <div className="p-4 space-y-3 bg-slate-950 text-slate-100 min-h-[300px] flex flex-col justify-between">
          {commands.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-10 space-y-2">
              <p className="text-xs text-slate-400">
                عندما يشرح لك المعلم الذكي قانوناً أو مسألة، ستظهر خطوات الحل مرتبة على هذه السبورة.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setActiveTab('canvas')}
                className="border-slate-700 text-slate-200 hover:bg-slate-800 text-xs"
              >
                انتقل إلى لوح الرسم للكتابة بيدك
              </Button>
            </div>
          ) : (
            <>
              <div className="space-y-2.5">
                {shownCommands.map((cmd, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg border ${
                      cmd.kind === 'heading'
                        ? 'bg-slate-900 border-primary-500/40 text-primary-300 font-bold'
                        : cmd.kind === 'callout'
                        ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                        : 'bg-slate-900/80 border-slate-800 text-slate-100'
                    }`}
                  >
                    <div className="text-xs leading-relaxed flex items-start gap-2">
                      <span className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
                        {idx + 1}.
                      </span>
                      <div className="flex-1 space-y-1.5">
                        <p>{cmd.text}</p>
                        {cmd.latex && (
                          <div className="bg-slate-950/90 rounded-md px-3 py-2 border border-slate-800 overflow-x-auto" dir="ltr">
                            <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { strict: false, trust: true, throwOnError: false }]]}>
                              {`$$${cmd.latex}$$`}
                            </ReactMarkdown>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {commands.length > 1 && (
                <div className="flex items-center justify-between pt-3 border-t border-slate-800 text-xs">
                  <span className="text-slate-400 tabular-nums">
                    عرض {visibleSteps} من {commands.length} خطوات
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={visibleSteps <= 1}
                      onClick={() => setVisibleSteps((v) => Math.max(1, v - 1))}
                      className="border-slate-700 text-slate-200 hover:bg-slate-800 h-8 px-2.5 text-xs"
                    >
                      <ChevronRight className="w-3.5 h-3.5" /> خطوة سابقة
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={visibleSteps >= commands.length}
                      onClick={() => setVisibleSteps((v) => Math.min(commands.length, v + 1))}
                      className="border-slate-700 text-slate-200 hover:bg-slate-800 h-8 px-2.5 text-xs"
                    >
                      خطوة تالية <ChevronLeft className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Tab 2: Student Drawing Canvas */}
      {activeTab === 'canvas' && (
        <div className="p-3 space-y-3">
          {/* Drawing Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTool('pen')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 border ${
                  tool === 'pen'
                    ? 'bg-primary-50 border-primary-300 text-primary-700'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" /> قلم
              </button>
              <button
                type="button"
                onClick={() => setTool('eraser')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 border ${
                  tool === 'eraser'
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" /> ممحاة
              </button>

              {/* Colors */}
              <div className="flex items-center gap-1 px-2">
                {['#1e293b', '#2563eb', '#dc2626', '#059669'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`لون ${c}`}
                    onClick={() => {
                      setColor(c);
                      setTool('pen');
                    }}
                    className={`w-5 h-5 rounded-md border-2 ${
                      color === c && tool === 'pen' ? 'border-slate-900 scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>

              <select
                aria-label="سمك الخط"
                value={lineWidth}
                onChange={(e) => setLineWidth(Number(e.target.value))}
                className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-700"
              >
                <option value={2}>رفيع</option>
                <option value={3}>متوسط</option>
                <option value={6}>عريض</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowGrid((g) => !g)}
                className={`p-1.5 rounded-lg border text-xs ${
                  showGrid ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'
                }`}
                title="إظهار/إخفاء الشبكة"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={history.length <= 1}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                title="تراجع"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="p-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50"
                title="مسح اللوح"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Canvas surface */}
          <div className="relative rounded-lg border border-slate-300 overflow-hidden bg-white">
            {showGrid && (
              <div
                className="pointer-events-none absolute inset-0 opacity-25"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)',
                  backgroundSize: '24px 24px',
                }}
              />
            )}
            <canvas
              ref={canvasRef}
              width={640}
              height={320}
              onMouseDown={startDraw}
              onMouseMove={draw}
              onMouseUp={endDraw}
              onMouseLeave={endDraw}
              onTouchStart={startDraw}
              onTouchMove={draw}
              onTouchEnd={endDraw}
              className="w-full h-[260px] touch-none cursor-crosshair block"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={drawingNote}
              onChange={(e) => setDrawingNote(e.target.value)}
              placeholder="ملاحظة اختيارية عن رسمك أو مسألتك..."
              className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800 focus:border-primary-500 focus:outline-none"
            />
            <Button
              type="button"
              size="sm"
              variant="primary"
              isLoading={isBusy}
              onClick={handleSubmitCanvas}
              className="gap-1.5 text-xs shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              إرسال رسمتي للمعلم للفحص
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
