import type { Decimal } from '../decimal.ts';
import type { Candle } from './types.ts';

export interface ChartSpec {
  title: string;
  /** oldest first */
  candles: Candle[];
  /** market levels; `label` is what the chart prints ("Resistance 4h"), `kind` the code when no label is given */
  levels: Array<{ id: string; price: Decimal; kind: string; label?: string }>;
  /** the plan layer: entry, stop and target lines */
  plan?: { entry?: Decimal; stop?: Decimal; targets?: Decimal[] };
  width: number;
  height: number;
}
export interface ChartRenderer {
  readonly id: string;
  render(spec: ChartSpec): Promise<Uint8Array>; // PNG bytes
}
