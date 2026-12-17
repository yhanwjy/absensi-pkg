import { useState } from 'react';
import { motion } from 'framer-motion';

interface TrendPoint {
  date: string;
  on_time: number;
  late: number;
  total: number;
}

interface ModernTrendChartProps {
  data: TrendPoint[];
  maxRef?: number;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

export function ModernTrendChart({ data, maxRef = 8 }: ModernTrendChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const w = 620;
  const h = 195;
  const padX = 28;
  const padTop = 20;
  const padBottom = 30;
  const plotH = h - padTop - padBottom;
  const plotW = w - padX * 2;

  const peak = Math.max(
    maxRef,
    ...data.map((d) => Math.max(d.total, d.on_time, d.late)),
    4
  );

  const pts = data.map((d, idx) => {
    const x =
      data.length <= 1 ? w / 2 : padX + (idx / (data.length - 1)) * plotW;
    const yTotal = padTop + plotH - (d.total / peak) * plotH;
    const yOnTime = padTop + plotH - (d.on_time / peak) * plotH;
    return { ...d, x, yTotal, yOnTime, idx };
  });

  const totalLine = buildSmoothPath(pts.map((p) => ({ x: p.x, y: p.yTotal })));
  const onTimeLine = buildSmoothPath(pts.map((p) => ({ x: p.x, y: p.yOnTime })));
  const baseY = padTop + plotH;
  const totalArea =
    pts.length > 0
      ? `${totalLine} L ${pts[pts.length - 1].x} ${baseY} L ${pts[0].x} ${baseY} Z`
      : '';
  const onTimeArea =
    pts.length > 0
      ? `${onTimeLine} L ${pts[pts.length - 1].x} ${baseY} L ${pts[0].x} ${baseY} Z`
      : '';

  const activePoint = hoveredIdx !== null ? pts[hoveredIdx] : pts[pts.length - 1] || null;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-52 w-full overflow-visible select-none">
        <defs>
          <linearGradient id="pkg-blue-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563EB" stopOpacity="0.30" />
            <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id="pkg-sky-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Horizontal dashed grid */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padTop + plotH * (1 - t);
          return (
            <g key={t}>
              <line
                x1={padX}
                x2={w - padX}
                y1={y}
                y2={y}
                stroke="#E2E8F0"
                strokeDasharray={t === 0 ? undefined : '4 4'}
                strokeWidth="1"
              />
              <text
                x={6}
                y={y + 3}
                fontSize="9"
                fill="#94A3B8"
                className="font-mono-num"
              >
                {Math.round(peak * t)}
              </text>
            </g>
          );
        })}

        {/* Area Fills */}
        {totalArea && (
          <motion.path
            d={totalArea}
            fill="url(#pkg-sky-area)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5 }}
          />
        )}
        {onTimeArea && (
          <motion.path
            d={onTimeArea}
            fill="url(#pkg-blue-area)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6 }}
          />
        )}

        {/* Total Curve */}
        {totalLine && (
          <motion.path
            d={totalLine}
            fill="none"
            stroke="#0EA5E9"
            strokeWidth="2.5"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.85, ease: 'easeOut' }}
          />
        )}

        {/* On-Time Curve */}
        {onTimeLine && (
          <motion.path
            d={onTimeLine}
            fill="none"
            stroke="#2563EB"
            strokeWidth="3"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.95, ease: 'easeOut', delay: 0.08 }}
          />
        )}

        {/* Crosshair guide */}
        {activePoint && (
          <line
            x1={activePoint.x}
            x2={activePoint.x}
            y1={padTop}
            y2={baseY}
            stroke="#93C5FD"
            strokeDasharray="3 3"
            strokeWidth="1.2"
          />
        )}

        {/* Interactive Hit Areas & Points */}
        {pts.map((p) => {
          const isActive = activePoint?.idx === p.idx;
          return (
            <g
              key={p.date}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(p.idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <rect
                x={p.x - plotW / Math.max(pts.length * 2, 2)}
                y={padTop}
                width={plotW / Math.max(pts.length, 1)}
                height={plotH + 22}
                fill="transparent"
              />
              <circle
                cx={p.x}
                cy={p.yTotal}
                r={isActive ? 5 : 3}
                fill="#FFFFFF"
                stroke="#0EA5E9"
                strokeWidth={isActive ? 2.5 : 2}
              />
              <motion.circle
                cx={p.x}
                cy={p.yOnTime}
                r={isActive ? 5.5 : 3.5}
                fill={isActive ? '#2563EB' : '#FFFFFF'}
                stroke="#2563EB"
                strokeWidth={2.5}
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: 0.25 + p.idx * 0.05 }}
              />
              <text
                x={p.x}
                y={h - 6}
                textAnchor="middle"
                fontSize="10"
                fontWeight={isActive ? '700' : '500'}
                fill={isActive ? '#2563EB' : '#64748B'}
                className="font-mono-num"
              >
                {p.date.slice(5)}
              </text>
            </g>
          );
        })}
      </svg>

      {activePoint && (
        <motion.div
          key={activePoint.date}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3.5 py-2 text-[11px] ring-1 ring-slate-200/80"
        >
          <span className="font-mono-num font-bold text-slate-800">{activePoint.date}</span>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5 font-semibold text-blue-700">
              <span className="h-2 w-2 rounded-full bg-blue-600" />
              Tepat Waktu: {activePoint.on_time}
            </span>
            <span className="flex items-center gap-1.5 font-semibold text-sky-700">
              <span className="h-2 w-2 rounded-full bg-sky-500" />
              Total Hadir: {activePoint.total}
            </span>
            <span className="font-semibold text-amber-600">
              Terlambat: {activePoint.late}
            </span>
          </div>
        </motion.div>
      )}
    </div>
  );
}
