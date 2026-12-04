import React, { useMemo, useState } from 'react';
import { CategorySpend } from '../../types/finance';
import { fmtBRL, fmtPercent } from '../../utils/format';

interface InteractiveDonutChartProps {
  data: CategorySpend[];
  selectedIdx: number | null;
  totalLabel: string;
  totalValue: number;
  totalValueClassName?: string;
  isDark?: boolean;
  onSelectSlice: (idx: number, cat: string) => void;
}

const CX = 110;
const CY = 110;
const INNER_R = 54;
const OUTER_R = 84;
const DEG_TO_RAD = Math.PI / 180;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = angleDeg * DEG_TO_RAD;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildDonutArcPath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number
): string {
  const sweep = endAngle - startAngle;
  // Full 360-degree ring fallback (single-slice chart)
  if (sweep >= 359.95) {
    const o1 = polarToCartesian(cx, cy, outerR, startAngle);
    const o2 = polarToCartesian(cx, cy, outerR, startAngle + 180);
    const i1 = polarToCartesian(cx, cy, innerR, startAngle);
    const i2 = polarToCartesian(cx, cy, innerR, startAngle + 180);
    return [
      `M ${o1.x} ${o1.y}`,
      `A ${outerR} ${outerR} 0 1 1 ${o2.x} ${o2.y}`,
      `A ${outerR} ${outerR} 0 1 1 ${o1.x} ${o1.y}`,
      `M ${i1.x} ${i1.y}`,
      `A ${innerR} ${innerR} 0 1 0 ${i2.x} ${i2.y}`,
      `A ${innerR} ${innerR} 0 1 0 ${i1.x} ${i1.y}`,
      'Z',
    ].join(' ');
  }

  const outerStart = polarToCartesian(cx, cy, outerR, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerR, endAngle);
  const innerEnd = polarToCartesian(cx, cy, innerR, endAngle);
  const innerStart = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArcFlag = sweep > 180 ? 1 : 0;

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArcFlag} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArcFlag} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const InteractiveDonutChart: React.FC<InteractiveDonutChartProps> = ({
  data,
  selectedIdx,
  totalLabel,
  totalValue,
  totalValueClassName = 'text-slate-900 dark:text-slate-100',
  isDark = false,
  onSelectSlice,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const slices = useMemo(() => {
    const sum = data.reduce((acc, item) => acc + Math.max(0, item.val), 0);
    if (sum <= 0) return [];

    let cursor = -90; // Start at 12 o'clock (Chart.js style)
    return data.map((item, idx) => {
      const pct = (item.val / sum) * 100;
      const sweep = (item.val / sum) * 360;
      const startAngle = cursor;
      const endAngle = cursor + sweep;
      const midAngle = startAngle + sweep / 2;
      cursor = endAngle;

      return {
        idx,
        item,
        pct,
        midAngle,
        path: buildDonutArcPath(CX, CY, INNER_R, OUTER_R, startAngle, endAngle),
      };
    });
  }, [data]);

  const activeItem =
    selectedIdx !== null && data[selectedIdx] ? data[selectedIdx] : null;
  const hoveredSlice =
    hoveredIdx !== null && slices[hoveredIdx] ? slices[hoveredIdx] : null;

  const hasSelection = selectedIdx !== null;

  return (
    <div className="relative w-full h-56 flex items-center justify-center select-none">
      <svg
        viewBox="0 0 220 220"
        className="w-full h-full max-w-[228px] max-h-[228px] overflow-visible outline-none"
        role="img"
        aria-label={`Gráfico de rosca: ${totalLabel}`}
      >
        {slices.map(({ idx, item, midAngle, path }) => {
          const isSelected = hasSelection && idx === selectedIdx;
          const isDimmed = hasSelection && !isSelected;
          const isHovered = hoveredIdx === idx;

          const offset = isSelected ? 14 : isHovered && !hasSelection ? 4 : 0;
          const rad = midAngle * DEG_TO_RAD;
          const dx = Number((offset * Math.cos(rad)).toFixed(2));
          const dy = Number((offset * Math.sin(rad)).toFixed(2));

          return (
            <g
              key={item.cat}
              className="donut-slice-group"
              onClick={() => onSelectSlice(idx, item.cat)}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() =>
                setHoveredIdx((prev) => (prev === idx ? null : prev))
              }
              style={{
                transformOrigin: `${CX}px ${CY}px`,
                transform: `translate(${dx}px, ${dy}px) scale(${
                  isSelected ? 1.03 : 1
                })`,
                opacity: isDimmed ? 0.22 : 1,
                filter: isSelected
                  ? 'drop-shadow(0 6px 12px rgba(15, 23, 42, 0.28))'
                  : 'drop-shadow(0 0 0 rgba(15, 23, 42, 0))',
              }}
            >
              <path
                d={path}
                fill={item.color}
                stroke={isDark ? '#0f172a' : '#ffffff'}
                strokeWidth={2.2}
                strokeLinejoin="round"
                className="outline-none"
              />
            </g>
          );
        })}
      </svg>

      {/* Center KPI inside Donut Hole */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
        <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider truncate max-w-[96px]">
          {activeItem ? activeItem.cat : totalLabel}
        </span>
        <span
          className={`text-xs font-bold font-mono tabular-nums mt-0.5 transition-colors duration-200 ${totalValueClassName}`}
        >
          {fmtBRL(activeItem ? activeItem.val : totalValue)}
        </span>
      </div>

      {/* Floating Hover Tooltip */}
      <div
        className={`pointer-events-none absolute -top-1 left-1/2 -translate-x-1/2 z-10 px-2.5 py-1.5 rounded-lg bg-slate-900/95 dark:bg-slate-800 text-white border border-transparent dark:border-slate-700 text-[11px] shadow-md whitespace-nowrap transition-all duration-200 ${
          hoveredSlice
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-1'
        }`}
      >
        {hoveredSlice && (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-xs shrink-0"
              style={{ backgroundColor: hoveredSlice.item.color }}
            />
            <span className="font-medium">{hoveredSlice.item.cat}:</span>
            <span className="font-mono font-bold tabular-nums">
              {fmtBRL(hoveredSlice.item.val)}
            </span>
            <span className="text-slate-300 font-mono tabular-nums">
              ({fmtPercent(hoveredSlice.pct)})
            </span>
          </span>
        )}
      </div>
    </div>
  );
};
