// ChartRenderer on @napi-rs/canvas (Skia, prebuilt binaries for macOS arm64 and Linux x64; no native build, no install
// script). Draws candles, the market levels and the plan layer to a PNG for Telegram. Text uses a bundled font
// (DejaVu Sans Mono) registered under a private family name, so no system font is ever picked and the same spec gives
// the same pixels on every machine, within anti-aliasing.
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import type { ChartRenderer, ChartSpec, Decimal } from '@alpha/core';
import { formatPrice, formatTick, groupClose, priceRange, priceTicks, spreadLabels, timeLabel, timeLabelIndexes } from './layout.ts';

export const FONT_FAMILY = 'AlphaChartMono';
const FONT_FILE = fileURLToPath(new URL('../fonts/DejaVuSansMono.ttf', import.meta.url));
export const MIN_SIZE = 200;
export const MAX_SIZE = 4096;

export const THEME = {
  bg: '#131722', grid: '#1e2230', axis: '#2a2e39', text: '#b2b5be', title: '#e6e8ee', muted: '#787b86',
  up: '#26a69a', down: '#ef5350', level: '#9aa4b2', labelBg: 'rgba(19, 23, 34, 0.85)',
  entry: '#42a5f5', stop: '#ef5350', target: '#26a69a', riskZone: 'rgba(239, 83, 80, 0.12)', rewardZone: 'rgba(38, 166, 154, 0.12)',
};

const FONT = 12;
const TITLE_FONT = 14;
const LABEL_H = 16;
/** level lines closer than this share one label (they would read as one line anyway) */
const MERGE_PX = 10;
/** share of the plot width the candles use; the rest, on the right, holds the plan's risk and reward zones */
const CANDLE_SHARE = 0.86;

let fontReady = false;
function ensureFont(): void {
  if (fontReady) return;
  GlobalFonts.registerFromPath(FONT_FILE, FONT_FAMILY);
  if (!GlobalFonts.has(FONT_FAMILY)) throw new Error(`chart-canvas: could not load the bundled font ${FONT_FILE}`);
  fontReady = true;
}

const font = (px: number, bold = false) => `${bold ? 'bold ' : ''}${px}px ${FONT_FAMILY}`;

function checkSize(spec: ChartSpec): void {
  for (const [k, v] of [['width', spec.width], ['height', spec.height]] as const) {
    if (!Number.isInteger(v) || v < MIN_SIZE || v > MAX_SIZE) throw new RangeError(`chart ${k} must be an integer in ${MIN_SIZE}..${MAX_SIZE}, got ${v}`);
  }
}

interface PlanLine { name: string; price: Decimal; color: string }

function planLines(spec: ChartSpec): PlanLine[] {
  const p = spec.plan;
  if (!p) return [];
  const t = p.targets ?? [];
  return [
    ...(p.entry ? [{ name: 'Entry', price: p.entry, color: THEME.entry }] : []),
    ...(p.stop ? [{ name: 'Stop', price: p.stop, color: THEME.stop }] : []),
    ...t.map((price, i) => ({ name: t.length > 1 ? `Target ${i + 1}` : 'Target', price, color: THEME.target })),
  ];
}

/** a text label on a dark box; `align` left puts the box's left edge at x, right its right edge */
function tag(g: SKRSContext2D, text: string, x: number, y: number, o: { color: string; bg?: string; align?: 'left' | 'right'; fg?: string }): void {
  const w = Math.ceil(g.measureText(text).width) + 8;
  const x0 = o.align === 'right' ? x - w : x;
  g.fillStyle = o.bg ?? THEME.labelBg;
  g.fillRect(Math.round(x0), Math.round(y - LABEL_H / 2), w, LABEL_H);
  g.fillStyle = o.fg ?? o.color;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(text, Math.round(x0) + 4, Math.round(y) + 0.5);
}

export class CanvasChartRenderer implements ChartRenderer {
  readonly id = 'canvas';

  constructor() {
    ensureFont();
  }

  async render(spec: ChartSpec): Promise<Uint8Array> {
    checkSize(spec);
    const { width: W, height: H } = spec;
    const canvas = createCanvas(W, H);
    const g = canvas.getContext('2d');
    g.fillStyle = THEME.bg;
    g.fillRect(0, 0, W, H);

    const range = priceRange(spec);
    const { step, ticks } = priceTicks(range.lo, range.hi, Math.max(3, Math.round(H / 70)));
    const plan = planLines(spec);

    // price axis wide enough for its labels and the plan tags
    g.font = font(FONT);
    const axisTexts = [...ticks.map((t) => formatTick(t, step)), ...plan.map((p) => formatPrice(p.price))];
    const axisW = Math.max(64, Math.ceil(Math.max(...axisTexts.map((s) => g.measureText(s).width), 0)) + 16);
    const box = { left: 8, top: 30, right: W - axisW, bottom: H - 24 };
    const plotW = box.right - box.left;
    const y = (price: number) => box.top + ((range.hi - price) / (range.hi - range.lo)) * (box.bottom - box.top);
    const crisp = (v: number) => Math.round(v) + 0.5;

    // title and last close
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = font(TITLE_FONT, true);
    g.fillStyle = THEME.title;
    g.fillText(spec.title, box.left, 15);
    const last = spec.candles.at(-1);
    if (last) {
      g.font = font(FONT);
      g.fillStyle = THEME.text;
      g.textAlign = 'right';
      g.fillText(`Last close ${formatPrice(last.close)}`, W - 8, 15);
    }

    // grid and price axis
    g.font = font(FONT);
    g.lineWidth = 1;
    g.strokeStyle = THEME.grid;
    g.fillStyle = THEME.muted;
    g.textAlign = 'left';
    for (const t of ticks) {
      const yy = crisp(y(t));
      g.beginPath();
      g.moveTo(box.left, yy);
      g.lineTo(box.right, yy);
      g.stroke();
      g.fillText(formatTick(t, step), box.right + 8, yy);
    }
    g.strokeStyle = THEME.axis;
    g.beginPath();
    g.moveTo(crisp(box.right), box.top);
    g.lineTo(crisp(box.right), box.bottom);
    g.moveTo(box.left, crisp(box.bottom));
    g.lineTo(box.right, crisp(box.bottom));
    g.stroke();

    // candles with time labels
    const n = spec.candles.length;
    const slot = n ? (plotW * CANDLE_SHARE) / n : 0;
    const xAt = (i: number) => box.left + slot * (i + 0.5);
    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (const i of timeLabelIndexes(n, Math.max(2, Math.floor(plotW / 140)))) {
      const c = spec.candles[i]!;
      const xx = crisp(xAt(i));
      g.strokeStyle = THEME.grid;
      g.beginPath();
      g.moveTo(xx, box.top);
      g.lineTo(xx, box.bottom);
      g.stroke();
      g.fillStyle = THEME.muted;
      g.fillText(timeLabel(c.openTime, c.tf), xx, box.bottom + 6);
    }
    const bodyW = Math.max(1, Math.floor(slot * 0.7));
    spec.candles.forEach((c, i) => {
      const [o, h, l, cl] = [c.open, c.high, c.low, c.close].map((d) => y(d.toNumber())) as [number, number, number, number];
      const color = c.close.gte(c.open) ? THEME.up : THEME.down;
      const xx = crisp(xAt(i));
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(xx, Math.round(h));
      g.lineTo(xx, Math.round(l));
      g.stroke();
      g.fillStyle = color;
      const top = Math.round(Math.min(o, cl));
      g.fillRect(Math.round(xx - bodyW / 2), top, bodyW, Math.max(1, Math.round(Math.max(o, cl)) - top));
    });
    if (!n) {
      g.fillStyle = THEME.muted;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('No candles', (box.left + box.right) / 2, (box.top + box.bottom) / 2);
    }

    // plan zones in the empty space right of the candles: stop side red, target side green
    const zoneX = box.left + plotW * CANDLE_SHARE;
    const entry = spec.plan?.entry?.toNumber();
    if (entry !== undefined) {
      const stop = spec.plan?.stop?.toNumber();
      const far = spec.plan?.targets?.length ? spec.plan.targets.map((t) => t.toNumber()) : [];
      const zone = (a: number, b: number, color: string) => {
        g.fillStyle = color;
        g.fillRect(Math.round(zoneX), Math.round(Math.min(y(a), y(b))), Math.round(box.right - zoneX), Math.round(Math.abs(y(a) - y(b))));
      };
      if (stop !== undefined) zone(entry, stop, THEME.riskZone);
      if (far.length) zone(entry, far.reduce((m, t) => (Math.abs(t - entry) > Math.abs(m - entry) ? t : m), far[0]!), THEME.rewardZone);
    }

    // market levels: dashed lines; close ones share a label at the left end; far ones are noted at the edge
    const inRange = spec.levels.map((_, i) => i).filter((i) => !range.above.includes(i) && !range.below.includes(i));
    const plainLabel = (i: number) => `${spec.levels[i]!.label ?? spec.levels[i]!.kind} ${formatPrice(spec.levels[i]!.price)}`;
    const groupText = (g0: number[], prefix = '') => `${prefix}${plainLabel(g0[0]!)}${g0.length > 1 ? ` +${g0.length - 1} more` : ''}`;
    g.strokeStyle = THEME.level;
    g.lineWidth = 1;
    g.setLineDash([6, 4]);
    for (const i of inRange) {
      const yy = crisp(y(spec.levels[i]!.price.toNumber()));
      g.beginPath();
      g.moveTo(box.left, yy);
      g.lineTo(box.right, yy);
      g.stroke();
    }
    g.setLineDash([]);
    g.font = font(FONT);
    const lvYs = inRange.map((i) => y(spec.levels[i]!.price.toNumber()));
    const groups = groupClose(lvYs, MERGE_PX).map((grp) => grp.map((k) => inRange[k]!));
    const labels: Array<{ text: string; y: number }> = groups.map((grp) => ({ text: groupText(grp), y: y(spec.levels[grp[0]!]!.price.toNumber()) }));
    if (range.above.length) labels.push({ text: groupText(range.above, '↑ '), y: box.top + LABEL_H / 2 });
    if (range.below.length) labels.push({ text: groupText(range.below, '↓ '), y: box.bottom - LABEL_H / 2 });
    const lvPos = spreadLabels(labels.map((l) => l.y), LABEL_H + 1, box.top + LABEL_H / 2, box.bottom - LABEL_H / 2);
    labels.forEach((l, k) => tag(g, l.text, box.left, lvPos[k]!, { color: THEME.level }));

    // plan layer: solid lines, a name at the right of the plot and a price tag on the axis
    const planYs = plan.map((p) => y(p.price.toNumber()));
    g.lineWidth = 2;
    plan.forEach((p, k) => {
      g.strokeStyle = p.color;
      g.beginPath();
      g.moveTo(box.left, Math.round(planYs[k]!));
      g.lineTo(box.right, Math.round(planYs[k]!));
      g.stroke();
    });
    g.lineWidth = 1;
    const tagPos = spreadLabels(planYs, LABEL_H + 1, box.top + LABEL_H / 2, box.bottom - LABEL_H / 2);
    plan.forEach((p, k) => {
      tag(g, p.name, box.right - 4, tagPos[k]!, { color: p.color, align: 'right' });
      tag(g, formatPrice(p.price), box.right + 1, tagPos[k]!, { color: p.color, bg: p.color, fg: '#ffffff' });
    });

    const png = await canvas.encode('png');
    return new Uint8Array(png.buffer, png.byteOffset, png.byteLength);
  }
}
