import type { Decimal } from '../decimal.ts';
import type { Candle } from './types.ts';

export interface ChartSpec {
  title: string;
  candles: Candle[];
  levels: Array<{ id: string; price: Decimal; kind: string }>;
  plan?: { entry?: Decimal; stop?: Decimal; targets?: Decimal[] };
  width: number;
  height: number;
}
export interface ChartRenderer {
  readonly id: string;
  render(spec: ChartSpec): Promise<Uint8Array>; // PNG bytes
}
