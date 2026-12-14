import type { Dieline } from 'carton-core';
import { segmentPaths } from 'carton-core';
import { useMemo } from 'react';

/** one carton dieline drawn as coloured cut/crease paths, placed + rotated in sheet space */
export function DielineGlyph({
  dieline,
  x,
  y,
  rot,
  strokeWidth = 0.35,
  arrow,
}: {
  dieline: Dieline;
  x: number;
  y: number;
  rot: 0 | 90 | 180 | 270;
  strokeWidth?: number;
  /** a small double-headed arrow at the blank's centre along this axis (in blank space, so it turns with `rot`) */
  arrow?: { axis: 'w' | 'h'; color: string };
}) {
  const paths = useMemo(() => segmentPaths(dieline.segments), [dieline]);
  const { w, h } = dieline.bbox;
  const t =
    rot === 0
      ? `translate(${x} ${y})`
      : rot === 90
        ? `translate(${x + h} ${y}) rotate(90)`
        : rot === 180
          ? `translate(${x + w} ${y + h}) rotate(180)`
          : `translate(${x} ${y + w}) rotate(270)`;
  return (
    <g transform={t}>
      {paths.map((p) => (
        <path key={p.type} d={p.d} stroke={p.color} strokeWidth={strokeWidth} fill="none" />
      ))}
      {arrow && <FluteArrow axis={arrow.axis} cx={w / 2} cy={h / 2} len={Math.min(40, (arrow.axis === 'h' ? h : w) * 0.4)} color={arrow.color} />}
    </g>
  );
}

function FluteArrow({ axis, cx, cy, len, color }: { axis: 'w' | 'h'; cx: number; cy: number; len: number; color: string }) {
  const a = len / 2;
  const k = Math.min(4, len / 4); // arrowhead size
  const [x1, y1, x2, y2] = axis === 'h' ? [cx, cy - a, cx, cy + a] : [cx - a, cy, cx + a, cy];
  const head = (x: number, y: number, s: 1 | -1) =>
    axis === 'h' ? `M${x - k},${y + s * k} L${x},${y} L${x + k},${y + s * k}` : `M${x + s * k},${y - k} L${x},${y} L${x + s * k},${y + k}`;
  return (
    <path
      d={`M${x1},${y1} L${x2},${y2} ${head(x1, y1, 1)} ${head(x2, y2, -1)}`}
      stroke={color}
      strokeWidth={1.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  );
}
