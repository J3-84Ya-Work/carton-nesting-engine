import type { Dieline } from 'carton-core';
import { segmentPaths } from 'carton-core';
import { useMemo } from 'react';

/** tiny non-interactive dieline preview for catalog cards */
export function DielineThumb({ dieline, className }: { dieline: Dieline | null; className?: string }) {
  const body = useMemo(() => {
    if (!dieline) return null;
    const { w, h } = dieline.bbox;
    const pad = Math.max(w, h) * 0.06;
    return {
      vb: `${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`,
      paths: segmentPaths(dieline.segments),
      sw: Math.max(w, h) / 260,
    };
  }, [dieline]);

  if (!body) {
    return <div className={`bg-muted/50 ${className ?? ''}`} />;
  }
  return (
    <svg viewBox={body.vb} className={className} preserveAspectRatio="xMidYMid meet">
      <title>dieline preview</title>
      {body.paths.map((p) => (
        <path key={p.type} d={p.d} stroke={p.color} strokeWidth={body.sw} fill="none" />
      ))}
    </svg>
  );
}
