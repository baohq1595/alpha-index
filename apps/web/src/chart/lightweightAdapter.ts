import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  LineStyle,
  type AutoscaleInfo,
  type ISeriesMarkersPluginApi,
  type Time,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { applyTick } from './bars';
import { scaleHint, widenAutoscale } from './scale';
import type { ChartAdapter, ChartBar, EventMarker, LevelLine } from './types';

const toLwc = (b: ChartBar) => ({ time: (b.time / 1000) as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close });

const ictTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: '2-digit',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export class LightweightAdapter implements ChartAdapter {
  private readonly chart: IChartApi;
  private readonly series: ISeriesApi<'Candlestick'>;
  private lines: IPriceLine[] = [];
  private readonly markers: ISeriesMarkersPluginApi<Time>;
  private last: ChartBar | undefined;
  private bars: ChartBar[] = [];
  private levels: LevelLine[] = [];
  private tfMs = 0;

  constructor(container: HTMLElement) {
    this.chart = createChart(container, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#09090b' }, textColor: '#a1a1aa' },
      grid: { vertLines: { color: '#18181b' }, horzLines: { color: '#18181b' } },
      timeScale: { timeVisible: true, secondsVisible: false },
      localization: { timeFormatter: (t: number) => ictTime.format(t * 1000) },
    });
    this.series = this.chart.addSeries(CandlestickSeries, {
      upColor: '#089981',
      downColor: '#f23645',
      wickUpColor: '#089981',
      wickDownColor: '#f23645',
      borderVisible: false,
      // the candles' own range, widened to the plan lines and the nearest levels (scale.ts), so they are not off-screen
      autoscaleInfoProvider: (base: () => AutoscaleInfo | null) => widenAutoscale(base(), scaleHint(this.levels, this.bars)),
    });
    this.markers = createSeriesMarkers(this.series, []);
  }

  async setCandles(_instrument: string, tfMs: number, bars: ChartBar[]): Promise<void> {
    this.tfMs = tfMs;
    this.series.setData(bars.map(toLwc));
    this.bars = [...bars]; // own copy: ticks update it in place
    this.last = bars.at(-1);
  }

  setLevels(levels: LevelLine[]): void {
    this.levels = levels;
    for (const l of this.lines) this.series.removePriceLine(l);
    this.lines = levels
      .filter((l) => Number.isFinite(l.price))
      .map((l) =>
        this.series.createPriceLine({
          price: l.price,
          color: l.color,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: l.label,
        }),
      );
  }

  setMarkers(markers: EventMarker[]): void {
    this.markers.setMarkers(
      [...markers]
        .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))
        .map((m) => ({
          time: (m.time / 1000) as UTCTimestamp,
          position: m.position === 'above' ? ('aboveBar' as const) : ('belowBar' as const),
          shape: m.position === 'above' ? ('arrowDown' as const) : ('arrowUp' as const),
          color: m.color,
          text: m.label,
        })),
    );
  }

  updatePrice(price: number, ts: number): void {
    if (!this.tfMs) return;
    const next = applyTick(this.last, this.tfMs, price, ts);
    if (!next) return;
    this.last = next;
    if (next.time === this.bars.at(-1)?.time) this.bars[this.bars.length - 1] = next;
    else this.bars.push(next);
    this.series.update(toLwc(next));
  }

  destroy(): void {
    this.chart.remove();
  }
}
