// Golden PNGs: each spec in goldenSpecs() is rendered and compared with test/golden/<name>.png within a pixel tolerance
// (pixelmatch, anti-aliased pixels ignored): at most 0.1% of all pixels may differ, and at most 40 in any 24×24 window.
// Anti-aliasing noise between machines is scattered and passes; a moved line, a lost or renamed label or a wrong colour
// is concentrated and fails. A single changed glyph (18 px) is below the tolerance by design: label text is checked on
// the spec (layout and desk tests). UPDATE_GOLDEN=1 rewrites the files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { D } from '@alpha/core';
import { CanvasChartRenderer } from '../src/index.ts';
import { goldenSpecs } from './helpers.ts';

const GOLDEN = join(import.meta.dirname, 'golden');
/** colour distance per pixel (pixelmatch's 0..1 scale) and the share of pixels allowed to differ */
const THRESHOLD = 0.1;
const MAX_DIFF_SHARE = 0.001;
const WINDOW = 24;
const MAX_DIFF_PER_WINDOW = 40;

/** pixels that differ beyond the threshold; writes actual and diff images to a temp folder when asked */
interface Diff { pixels: number; window: number; total: number; files?: string }

function diff(actualPng: Uint8Array, expectedPng: Uint8Array, name?: string): Diff {
  const a = PNG.sync.read(Buffer.from(actualPng));
  const e = PNG.sync.read(Buffer.from(expectedPng));
  if (a.width !== e.width || a.height !== e.height) return { pixels: Infinity, window: Infinity, total: e.width * e.height };
  const out = new PNG({ width: a.width, height: a.height });
  const pixels = pixelmatch(a.data, e.data, out.data, a.width, a.height, { threshold: THRESHOLD });
  const window = pixelmatch(a.data, e.data, null, a.width, a.height, { threshold: THRESHOLD, windowSize: WINDOW });
  let files: string | undefined;
  if (name && pixels > 0) {
    files = join(tmpdir(), 'alpha-chart-golden');
    mkdirSync(files, { recursive: true });
    writeFileSync(join(files, `${name}.actual.png`), actualPng);
    writeFileSync(join(files, `${name}.diff.png`), PNG.sync.write(out));
  }
  return { pixels, window, total: a.width * a.height, ...(files ? { files } : {}) };
}

const within = (d: Diff) => d.pixels <= d.total * MAX_DIFF_SHARE && d.window <= MAX_DIFF_PER_WINDOW;

describe('CanvasChartRenderer golden PNGs', () => {
  const r = new CanvasChartRenderer();

  for (const [name, spec] of Object.entries(goldenSpecs())) {
    it(`${name} matches its golden file`, async () => {
      const png = await r.render(spec);
      const p = join(GOLDEN, `${name}.png`);
      if (process.env.UPDATE_GOLDEN || !existsSync(p)) writeFileSync(p, png);
      const d = diff(png, readFileSync(p), name);
      expect(within(d), `${d.pixels} of ${d.total} pixels differ, ${d.window} in the worst ${WINDOW}px window; see ${d.files}`).toBe(true);
    });
  }

  it('the tolerance still catches a real change: a stop moved by 0.5% fails', async () => {
    const spec = goldenSpecs()['long-daily']!;
    const moved = { ...spec, plan: { ...spec.plan, stop: spec.plan!.stop!.mul(D('1.005')) } };
    expect(within(diff(await r.render(moved), readFileSync(join(GOLDEN, 'long-daily.png'))))).toBe(false);
  });

  it('a renamed level label and a changed title fail too', async () => {
    const spec = goldenSpecs()['short-4h-far-levels']!;
    const renamed = { ...spec, levels: spec.levels.map((l, i) => (i === 0 ? { ...l, label: 'Support 4h' } : l)) };
    expect(within(diff(await r.render(renamed), readFileSync(join(GOLDEN, 'short-4h-far-levels.png'))))).toBe(false);
    const long = goldenSpecs()['long-daily']!;
    expect(within(diff(await r.render({ ...long, title: long.title.replace('1d', '4h') }), readFileSync(join(GOLDEN, 'long-daily.png'))))).toBe(false);
  });
});
