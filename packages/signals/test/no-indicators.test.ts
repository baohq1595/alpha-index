// Families never compute their own indicator (CLAUDE.md; design: "A family never computes its own indicator"; WP-13
// done-when). A static check over every file in src/families: imports only the contract, the shared readers and plain
// core helpers, and no maths that indicators are built from. It is a tripwire, not a proof; code review does the rest.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ALL_FAMILIES } from '../src/index.ts';

const DIR = fileURLToPath(new URL('../src/families/', import.meta.url));
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.ts'));

/** module → value names a family may import from it (type-only imports are free) */
const ALLOWED: Record<string, readonly string[] | '*'> = {
  '@alpha/core': ['TF_MS', 'DAY_MS', 'barOpen', 'barClose'],
  '../types.ts': '*',
  './shared.ts': '*',
};
const SIBLING = /^\.\/[a-z0-9_]+\.ts$/; // index.ts re-exports the families

/** names an indicator or candle-pattern function would have; reading a frame value into `const atr = ...` is fine */
const INDICATOR_NAMES = '(ema|sma|rma|wma|atr|trueRange|rsi|macd|adx|stdev|stddev|variance|bollinger|donchian|vwap|pivot|swing|cdl\\w*|engulf\\w*|hammer|doji)';
const FORBIDDEN: Array<[RegExp, string]> = [
  [/Math\.(sqrt|log|log10|log2|log1p|exp|expm1|pow|cbrt|hypot|tanh|atan2?)\b/, 'transcendental maths'],
  [/\.(sqrt|ln|log|exp|pow)\(/, 'Decimal maths'],
  [/\*\*/, 'exponentiation'],
  [/\.reduce(Right)?\(/, 'a fold over bars (rolling sums and averages)'],
  [new RegExp(`\\bfunction\\s+${INDICATOR_NAMES}\\b`, 'i'), 'an indicator or pattern function defined here'],
  [new RegExp(`\\b(const|let)\\s+${INDICATOR_NAMES}\\s*=\\s*(function\\b|\\([^)]*\\)\\s*(:[^=]+)?=>|\\w+\\s*=>)`, 'i'), 'an indicator or pattern function defined here'],
];

function imports(src: string): Array<{ from: string; names: string[]; typeOnly: boolean }> {
  const out: Array<{ from: string; names: string[]; typeOnly: boolean }> = [];
  for (const m of src.matchAll(/^(import|export)\s+(type\s+)?(?:\{([^}]*)\}|\*)?\s*(?:from\s+)?'([^']+)';?/gm)) {
    const names = (m[3] ?? '').split(',').map((x) => x.trim()).filter(Boolean)
      .filter((x) => !x.startsWith('type ')).map((x) => x.split(/\s+as\s+/)[0]!.trim());
    out.push({ from: m[4]!, names, typeOnly: !!m[2] });
  }
  return out;
}

describe('families compute no indicator', () => {
  it('checks every family module, and every family in ALL_FAMILIES has one', () => {
    expect(FILES).toContain('shared.ts');
    for (const f of ALL_FAMILIES) expect(FILES, f.id).toContain(`${f.id}.ts`);
  });

  for (const file of FILES) {
    it(`${file}: allowed imports only, no indicator maths`, () => {
      const src = readFileSync(`${DIR}${file}`, 'utf8');
      for (const imp of imports(src)) {
        if (SIBLING.test(imp.from) && file === 'index.ts') continue;
        const allowed = ALLOWED[imp.from];
        expect(allowed, `${file} imports ${imp.from}`).toBeDefined();
        if (imp.typeOnly || allowed === '*') continue;
        for (const n of imp.names) expect(allowed, `${file} imports ${n} from ${imp.from}`).toContain(n);
      }
      const code = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [re, what] of FORBIDDEN) expect(re.test(code), `${file}: ${what} (${re})`).toBe(false);
    });
  }

  it('the check catches an indicator written in a family', () => {
    const bad = "import { sma } from 'technicalindicators';\nconst ema = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;";
    expect(imports(bad)[0]!.from).toBe('technicalindicators');
    expect(ALLOWED['technicalindicators']).toBeUndefined();
    expect(FORBIDDEN.some(([re]) => re.test(bad))).toBe(true);
  });
});
