/**
 * Tiny safe expression evaluator for template dimension formulas.
 * Supports: numbers, identifiers, + - * / and unary -, parentheses, and the
 * functions min max clamp round floor ceil abs. No `eval`, no property access.
 *   evalFormula('clamp(0.5*W, 10, 18)', { W: 40 }) -> 18
 */

type Scope = Record<string, number>;

const FUNCS: Record<string, (...a: number[]) => number> = {
  min: Math.min,
  max: Math.max,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
};

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s*(?:(\d+\.?\d*)|([A-Za-z_]\w*)|([+\-*/(),]))/y;
  let m: RegExpExecArray | null;
  let last = 0;
  while ((m = re.exec(src))) {
    last = re.lastIndex;
    if (m[1] !== undefined) out.push({ t: 'num', v: Number(m[1]) });
    else if (m[2] !== undefined) out.push({ t: 'id', v: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'op', v: m[3] });
  }
  if (last !== src.length) throw new Error(`bad token in formula near "${src.slice(last)}"`);
  return out;
}

export function evalFormula(src: string, scope: Scope): number {
  const toks = tokenize(src);
  let i = 0;
  const peek = () => toks[i];
  const eat = (v?: string) => {
    const tk = toks[i++];
    if (!tk || (v !== undefined && !(tk.t === 'op' && tk.v === v))) {
      throw new Error(`formula "${src}": expected "${v ?? '<token>'}"`);
    }
    return tk;
  };

  const expr = (): number => {
    let a = term();
    while (peek()?.t === 'op' && (peek()!.v === '+' || peek()!.v === '-')) {
      const op = eat().v;
      const b = term();
      a = op === '+' ? a + b : a - b;
    }
    return a;
  };
  const term = (): number => {
    let a = factor();
    while (peek()?.t === 'op' && (peek()!.v === '*' || peek()!.v === '/')) {
      const op = eat().v;
      const b = factor();
      a = op === '*' ? a * b : a / b;
    }
    return a;
  };
  const factor = (): number => {
    if (peek()?.t === 'op' && peek()!.v === '-') {
      eat('-');
      return -factor();
    }
    return primary();
  };
  const primary = (): number => {
    const tk = peek();
    if (!tk) throw new Error(`formula "${src}": unexpected end`);
    if (tk.t === 'num') {
      i++;
      return tk.v;
    }
    if (tk.t === 'op' && tk.v === '(') {
      eat('(');
      const v = expr();
      eat(')');
      return v;
    }
    if (tk.t === 'id') {
      i++;
      if (peek()?.t === 'op' && peek()!.v === '(') {
        eat('(');
        const args: number[] = [];
        if (!(peek()?.t === 'op' && peek()!.v === ')')) {
          args.push(expr());
          while (peek()?.t === 'op' && peek()!.v === ',') {
            eat(',');
            args.push(expr());
          }
        }
        eat(')');
        const fn = FUNCS[tk.v];
        if (!fn) throw new Error(`formula "${src}": unknown function "${tk.v}"`);
        return fn(...args);
      }
      if (!(tk.v in scope)) throw new Error(`formula "${src}": unknown variable "${tk.v}"`);
      return scope[tk.v]!;
    }
    throw new Error(`formula "${src}": unexpected "${tk.v}"`);
  };

  const result = expr();
  if (i !== toks.length) throw new Error(`formula "${src}": trailing input`);
  if (!Number.isFinite(result)) throw new Error(`formula "${src}" did not evaluate to a finite number`);
  return result;
}

/** list identifiers referenced by a formula (for form hints / validation) */
export function formulaVars(src: string): string[] {
  const out = new Set<string>();
  for (const tk of tokenize(src)) {
    if (tk.t === 'id' && !(tk.v in FUNCS)) out.add(tk.v);
  }
  return [...out];
}
