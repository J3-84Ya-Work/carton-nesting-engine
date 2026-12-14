export interface Cluster {
  members: number[];
  centroid: number;
}

/** greedy 1-D clustering: values within `tol` of the running cluster min join it */
export function cluster1d(values: number[], tol: number): Cluster[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: Cluster[] = [];
  for (const v of sorted) {
    const last = out[out.length - 1];
    if (last && v - last.members[0]! <= tol) {
      last.members.push(v);
      last.centroid = last.members.reduce((s, x) => s + x, 0) / last.members.length;
    } else {
      out.push({ members: [v], centroid: v });
    }
  }
  return out;
}

/** express `value` as a readable formula of one of the given bases, else a fixed number */
export function ratioFormula(
  value: number,
  bases: { name: string; val: number }[],
): string {
  const snaps = [0.25, 0.33, 0.5, 0.6, 0.667, 0.7, 0.75, 0.8, 1, 1.25, 1.5, 2];
  for (const { name, val } of bases) {
    if (!(val > 0)) continue;
    const r = value / val;
    for (const s of snaps) {
      if (Math.abs(r - s) <= 0.02) return s === 1 ? name : `${+s.toFixed(3)}*${name}`;
    }
    const d = val - value;
    if (d >= 1.5 && d <= 10 && Math.abs(d - Math.round(d)) < 0.2) return `${name}-${Math.round(d)}`;
    const e = value - val;
    if (e >= 1.5 && e <= 10 && Math.abs(e - Math.round(e)) < 0.2) return `${name}+${Math.round(e)}`;
  }
  return `${Math.round(value * 10) / 10}`;
}
