/** 2-D affine matrix [a,b,c,d,e,f] -> x' = a*x + c*y + e ; y' = b*x + d*y + f */
export type Mat = [number, number, number, number, number, number];

export const IDENT: Mat = [1, 0, 0, 1, 0, 0];

export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function apply(m: Mat, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

const DEG = Math.PI / 180;

/** parse an SVG `transform` string into one matrix (functions compose left-to-right) */
export function parseTransform(str: string | undefined): Mat {
  if (!str) return IDENT;
  let m = IDENT;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let hit: RegExpExecArray | null;
  while ((hit = re.exec(str))) {
    const fn = hit[1]!;
    const n = hit[2]!.split(/[\s,]+/).filter(Boolean).map(Number);
    let t: Mat = IDENT;
    if (fn === 'matrix' && n.length === 6) t = n as Mat;
    else if (fn === 'translate') t = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0];
    else if (fn === 'scale') t = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0];
    else if (fn === 'rotate') {
      const a = (n[0] ?? 0) * DEG;
      const [cx, cy] = [n[1] ?? 0, n[2] ?? 0];
      const r: Mat = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
      t = mul(mul([1, 0, 0, 1, cx, cy], r), [1, 0, 0, 1, -cx, -cy]);
    } else if (fn === 'skewX') t = [1, 0, Math.tan((n[0] ?? 0) * DEG), 1, 0, 0];
    else if (fn === 'skewY') t = [1, Math.tan((n[0] ?? 0) * DEG), 0, 1, 0, 0];
    m = mul(m, t);
  }
  return m;
}
