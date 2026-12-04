import { Vela, type DataProvider, type OHLCV } from '@luxalgo/vela';
import { applyTick } from './bars';
import type { ChartAdapter, ChartBar, EventMarker, LevelLine } from './types';

// Vela draws from a data provider. Ours serves the bars the desk already fetched from
// /api/candles and pushes live bars built from /stream through `subscribe`, so the chart
// never talks to an exchange itself.
const PROVIDER = 'alpha';

const velaTimeframe = (tfMs: number): string => {
  const min = Math.round(tfMs / 60_000);
  return min % 1440 === 0 ? `${min / 1440}D` : String(min);
};

// Instrument ids contain ':' ("binance-usdm:BTCUSDT"), which Vela reads as a provider prefix.
const tickerOf = (instrument: string) => instrument.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();

export class VelaAdapter implements ChartAdapter {
  private chart: Vela | null = null;
  private ticker = '';
  private tfMs = 0;
  private bars: ChartBar[] = [];
  private levels: LevelLine[] = [];
  private markers: EventMarker[] = [];
  private drawingIds: string[] = [];
  private markerIds: string[] = [];
  private loaded = false;
  private destroyed = false;
  private readonly subs = new Map<string, Set<(bar: OHLCV) => void>>();

  private readonly provider: DataProvider = {
    info: () => ({ name: PROVIDER, displayName: 'Alpha Index', capabilities: { enumerate: false, stream: true, symbolInfo: false } }),
    getBars: async (ticker, _tf, range) => {
      if (ticker !== this.ticker) return [];
      let out = this.bars.filter((b) => (range.from === undefined || b.time >= range.from) && (range.to === undefined || b.time <= range.to));
      if (range.limit !== undefined && out.length > range.limit) out = out.slice(-range.limit);
      return out.map((b) => ({ ...b }));
    },
    subscribe: (ticker, _tf, onBar) => {
      const set = this.subs.get(ticker) ?? new Set();
      set.add(onBar);
      this.subs.set(ticker, set);
      return () => set.delete(onBar);
    },
  };

  constructor(private readonly container: HTMLElement) {}

  async setCandles(instrument: string, tfMs: number, bars: ChartBar[]): Promise<void> {
    if (this.destroyed) return;
    const ticker = tickerOf(instrument);
    const sameMarket = this.chart !== null && ticker === this.ticker && tfMs === this.tfMs;
    const prevLast = this.bars.at(-1)?.time ?? -Infinity;
    this.bars = bars;
    if (sameMarket) {
      // Refresh (e.g. after a stream reconnect): stream the bars from the old forming bar onward.
      for (const b of bars) if (b.time >= prevLast) this.emit(b);
      return;
    }
    this.ticker = ticker;
    this.tfMs = tfMs;
    this.loaded = false;
    const symbol = `${PROVIDER}:${ticker}`;
    const timeframe = velaTimeframe(tfMs);
    const depth = Math.max(bars.length, 1);
    if (!this.chart) {
      this.chart = new Vela(this.container, {
        symbol,
        timeframe,
        bars: depth,
        live: true,
        theme: 'dark',
        drawings: false, // no drawing toolbar; levels are placed from code
        currentPriceLine: true,
      });
      this.chart.data.registerProvider(PROVIDER, this.provider);
      try {
        this.chart.renderer.set({ timezone: 'Asia/Ho_Chi_Minh' }); // display in ICT; data stays UTC
      } catch {
        // older renderer without the option: keep UTC
      }
      await this.chart.ready();
    } else {
      await this.chart.setMarket({ symbol, timeframe, bars: depth });
    }
    if (this.destroyed || ticker !== this.ticker || tfMs !== this.tfMs) return; // superseded by a newer switch
    this.loaded = true;
    this.drawLevels();
    this.drawMarkers();
  }

  setLevels(levels: LevelLine[]): void {
    this.levels = levels;
    if (this.loaded) this.drawLevels();
  }

  setMarkers(markers: EventMarker[]): void {
    this.markers = markers;
    if (this.loaded) this.drawMarkers();
  }

  updatePrice(price: number, ts: number): void {
    if (!this.loaded) return;
    const next = applyTick(this.bars.at(-1), this.tfMs, price, ts);
    if (!next) return;
    if (next.time === this.bars.at(-1)?.time) this.bars[this.bars.length - 1] = next;
    else this.bars.push(next);
    this.emit(next);
  }

  destroy(): void {
    this.destroyed = true;
    this.subs.clear();
    this.chart?.destroy();
    this.chart = null;
  }

  private emit(bar: ChartBar): void {
    for (const fn of this.subs.get(this.ticker) ?? []) fn({ ...bar });
  }

  private drawLevels(): void {
    const chart = this.chart;
    if (!chart) return;
    chart.drawings.removeMany(this.drawingIds);
    this.drawingIds = [];
    const anchorTime = this.bars.at(-1)?.time ?? Date.now();
    for (const l of this.levels) {
      if (!Number.isFinite(l.price)) continue;
      const d = chart.drawings.add('hline', {
        paneId: 'price',
        anchors: [{ time: anchorTime, price: l.price }],
        style: { lineColor: l.color, lineWidth: 1, lineStyle: 'dashed' },
        // labels at the left end: the right end is where the newest candles (always near the levels) are drawn
        text: { value: l.label, color: l.color, size: 'small', hAlign: 'left', vAlign: 'center', place: 'start', side: 'above' },
      });
      if (!d) continue;
      chart.drawings.lock(d.id);
      this.drawingIds.push(d.id);
    }
  }

  /** Structure events as locked text labels at the event's bar and price, with the E id the render prints. */
  private drawMarkers(): void {
    const chart = this.chart;
    if (!chart) return;
    chart.drawings.removeMany(this.markerIds);
    this.markerIds = [];
    for (const m of this.markers) {
      if (!Number.isFinite(m.price)) continue;
      const d = chart.drawings.add('text', {
        paneId: 'price',
        anchors: [{ time: m.time, price: m.price }],
        text: { value: `${m.position === 'above' ? '▼' : '▲'} ${m.label}`, color: m.color, size: 'small', hAlign: 'center', vAlign: m.position === 'above' ? 'bottom' : 'top' },
      });
      if (!d) continue;
      chart.drawings.lock(d.id);
      this.markerIds.push(d.id);
    }
  }
}
