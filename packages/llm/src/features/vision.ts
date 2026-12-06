import { createHash } from 'node:crypto';
import { Decimal, toCanonical, type Level, type Logger } from '@alpha/core';
import { refMap, type Rendered, type Snapshot } from '@alpha/snapshot';
import type { FeatureSpec, Llm, Parsed, TemplateReason } from '../llm.ts';
import { ChartReading, jsonSchemaOf } from '../schemas.ts';
import { visionTemplate } from '../templates.ts';
import { parseJson } from '../validate.ts';

/**
 * Chart vision for uploads (design, "Chart vision (uploads, R4)"; WP-36). The owner sends a chart image; the model
 * reads the horizontal prices drawn on it (lines, zones, entry, stop, targets) and the last price. Those prices are
 * read-outs, never inputs: code checks each one against every level of the snapshot and flags any that has no level
 * within tolerance. A matched price is reported by its level ref and the level's own price, rendered by code.
 */
export const VISION_PROMPT_VERSION = 'vision@1';

export const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ImageMime = (typeof IMAGE_MIMES)[number];
/** larger uploads are refused before any call (a phone screenshot is well under this) */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** The image type from its first bytes; null when it is not PNG, JPEG or WebP (the declared type is not trusted). */
export function sniffImage(b: Uint8Array): ImageMime | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

export interface VisionTolerance {
  /** a read price matches a level when it is within max(pct, atrMult × 1h ATR%) of it */
  pct: number;
  atrMult: number;
  /** the chart's last price is flagged when it is further than this from px_ref */
  lastPricePct: number;
}
export const VISION_TOLERANCE: VisionTolerance = { pct: 0.3, atrMult: 0.25, lastPricePct: 1 };

export interface VisionIn {
  /** upload id, the idempotency key */
  id: string;
  snapshot: Snapshot;
  /** `render(snapshot, 'plan')`, rendered by the caller */
  view: Rendered;
  image: { mime: ImageMime; data: Uint8Array };
}

const SYSTEM = `You read one trading chart image for a trading desk. Report only what is drawn on the image; never predict, never advise, never invent a price you cannot read off the price axis.

You also get the desk's snapshot of the same symbol (the plan view). Its levels are printed as a ref, a kind and a distance from px_ref; the absolute prices are not given on purpose, so read every price from the image itself.

Answer with JSON only: {"symbol_seen","timeframe_seen","last_price","lines","notes"}.
- symbol_seen: the symbol as printed on the chart (e.g. BTCUSDT), or null when none is printed.
- timeframe_seen: the bar interval as printed (e.g. 4h, 1D), or null.
- last_price: the last price as printed on the price axis label, a plain decimal string, or null.
- lines: every horizontal price the chart marks (drawn lines, zone edges, entry, stop, target labels), at most 12. For each: price (a plain decimal string read off the axis or the line's label), what (support, resistance, entry, stop, target, zone_top, zone_bottom, other), ref (the snapshot level ref you think it is, or null) and note (a few words on where it is drawn).
- notes: up to 3 short sentences on the chart's geometry (trend, where price sits between the lines). No forecasts.`;

const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

export const visionSpec: FeatureSpec<VisionIn, ChartReading | null> = {
  feature: 'vision',
  promptVersion: VISION_PROMPT_VERSION,
  key: (v) => ({ symbol: v.snapshot.instrument, eventId: v.id, renderVersion: v.view.renderVersion, snapshotHash: v.view.hash, memoInput: `${sha256(v.image.data)}|${v.view.hash}` }),
  prompt: (v) => ({
    system: SYSTEM,
    messages: [{ role: 'user', content: `${v.view.text}\n\nRead the attached chart.`, image: v.image }],
    output: { jsonSchema: jsonSchemaOf(ChartReading) },
    mediaResolution: 'high',
  }),
  parse: (res): Parsed<ChartReading | null> => parseJson(res, ChartReading, {}),
  template: (_v, _why) => null,
};

export type LineStatus = 'match' | 'wrong_ref' | 'no_level';
export interface LineCheck {
  price: string;
  what: ChartReading['lines'][number]['what'];
  note: string;
  status: LineStatus;
  /** the level nearest to the read price */
  nearest: { id: string; ref: string; kind: Level['kind']; tf: string; price: string; diffPct: number } | null;
  /** the level the model named, when it named one that is not within tolerance */
  citedRef?: string;
}
export interface ChartCheck {
  tolerancePct: number;
  lines: LineCheck[];
  lastPrice: { price: string; pxRef: string; diffPct: number; ok: boolean } | null;
  /** the chart names another symbol than the snapshot's */
  otherSymbol: string | null;
  /** lines that do not match a level, plus a far last price or another symbol */
  flagged: number;
}

const pctDiff = (a: Decimal, b: Decimal) => (b.isZero() ? Infinity : a.minus(b).div(b).times(100).toNumber());
const round2 = (x: number) => Math.round(x * 100) / 100;

/** The 1h ATR% from the snapshot, or the coarsest timeframe that has one. */
function atrPct(s: Snapshot): number {
  const rows = s.mtf.rows;
  return rows.find((r) => r.tf === '1h')?.atrPct ?? [...rows].reverse().find((r) => r.atrPct !== null)?.atrPct ?? 0;
}

/** Check every read price against every level of the snapshot (not only the ones the view prints). Pure. */
export function checkChart(reading: ChartReading, s: Snapshot, tol: VisionTolerance = VISION_TOLERANCE): ChartCheck {
  const tolerancePct = round2(Math.max(tol.pct, tol.atrMult * atrPct(s)));
  const refs = refMap(s);
  const byRef = new Map(s.levels.items.map((l) => [refs.get(l.id) ?? l.id, l]));
  const lines = reading.lines.map((ln): LineCheck => {
    const px = new Decimal(ln.price);
    let best: Level | undefined;
    for (const l of s.levels.items) if (!best || px.minus(l.price).abs().lt(px.minus(best.price).abs())) best = l;
    const diff = best ? pctDiff(px, best.price) : Infinity;
    const nearest = best ? { id: best.id, ref: refs.get(best.id) ?? best.id, kind: best.kind, tf: best.tf, price: toCanonical(best.price), diffPct: round2(diff) } : null;
    const cited = ln.ref ? byRef.get(ln.ref) : undefined;
    const citedOk = !ln.ref || (cited !== undefined && Math.abs(pctDiff(px, cited.price)) <= tolerancePct);
    const status: LineStatus = Math.abs(diff) > tolerancePct ? 'no_level' : citedOk ? 'match' : 'wrong_ref';
    return { price: toCanonical(px), what: ln.what, note: ln.note, status, nearest, ...(citedOk ? {} : { citedRef: ln.ref! }) };
  });
  const lastPrice = reading.last_price === null ? null : (() => {
    const d = round2(pctDiff(new Decimal(reading.last_price), s.pxRef));
    return { price: toCanonical(new Decimal(reading.last_price)), pxRef: toCanonical(s.pxRef), diffPct: d, ok: Math.abs(d) <= tol.lastPricePct };
  })();
  const seen = reading.symbol_seen?.toUpperCase().replace(/[^A-Z0-9]/g, '') ?? null;
  const otherSymbol = seen && !seen.includes(s.canonical.toUpperCase()) ? reading.symbol_seen : null;
  const flagged = lines.filter((l) => l.status !== 'match').length + (lastPrice && !lastPrice.ok ? 1 : 0) + (otherSymbol ? 1 : 0);
  return { tolerancePct, lines, lastPrice, otherSymbol, flagged };
}

const fmtPct = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}%`;

/** The owner's report: the model's read-outs, each with what code found. Every level price comes from the snapshot. */
export function chartReport(r: ChartReading, c: ChartCheck, s: Snapshot): string {
  const out = [`Chart read for ${s.canonical} (prices read off the image by the model; checked by code against the desk's levels, tolerance ${c.tolerancePct}%)`];
  if (c.otherSymbol) out.push(`FLAG: the chart shows ${c.otherSymbol}, not ${s.canonical}.`);
  if (c.lastPrice) out.push(c.lastPrice.ok ? `last price ${c.lastPrice.price} vs px_ref ${c.lastPrice.pxRef} (${fmtPct(c.lastPrice.diffPct)}): ok`
    : `FLAG: last price ${c.lastPrice.price} is ${fmtPct(c.lastPrice.diffPct)} from px_ref ${c.lastPrice.pxRef}: an old chart or another market?`);
  if (!c.lines.length) out.push('No price lines read on the chart.');
  for (const l of c.lines) {
    const n = l.nearest;
    const lvl = n ? `${n.ref} ${n.kind} ${n.tf} ${n.price}` : '';
    if (l.status === 'match') out.push(`${l.what} ${l.price}: matches ${lvl} (${fmtPct(n!.diffPct)})`);
    else if (l.status === 'wrong_ref') out.push(`FLAG ${l.what} ${l.price}: named ${l.citedRef}, which is not within ${c.tolerancePct}%; nearest is ${lvl} (${fmtPct(n!.diffPct)})`);
    else out.push(`FLAG ${l.what} ${l.price}: no desk level within ${c.tolerancePct}%${n ? `; nearest is ${lvl} (${fmtPct(n.diffPct)})` : ''}`);
  }
  if (r.notes) out.push(`notes: ${r.notes}`);
  out.push(c.flagged ? `${c.flagged} flagged.` : 'Nothing flagged.');
  return out.join('\n');
}

export type ChartReadResult =
  | { ok: true; reading: ChartReading; check: ChartCheck; text: string; source: 'llm' | 'memo' | 'replay'; costUsd: number }
  | { ok: false; reason: TemplateReason; text: string };

/** One upload: model read-out → code check → report. Declines with the template text when the model is off, capped or failed. */
export async function readChart(o: { llm: Llm; input: VisionIn; tolerance?: VisionTolerance; log?: Logger }): Promise<ChartReadResult> {
  const r = await o.llm.run(visionSpec, o.input);
  if (!r.value || r.source === 'template') return { ok: false, reason: r.reason ?? 'failed', text: visionTemplate(r.reason ?? 'failed') };
  const check = checkChart(r.value, o.input.snapshot, o.tolerance);
  o.log?.info({ instrument: o.input.snapshot.instrument, lines: check.lines.length, flagged: check.flagged, source: r.source }, 'chart read');
  return { ok: true, reading: r.value, check, text: chartReport(r.value, check, o.input.snapshot), source: r.source, costUsd: r.costUsd };
}
