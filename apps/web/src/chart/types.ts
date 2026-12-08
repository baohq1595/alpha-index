// The swap point between the desk and a chart library. ChartView talks only to this.

export interface ChartBar {
  time: number; // open time, epoch ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LevelLine {
  id: string;
  price: number;
  label: string; // e.g. "L3 res"
  color: string;
  /** A plan's own line (a card's entry, stop or target, the open trade's, the ticket's): the price scale keeps it in view. */
  plan?: boolean;
}

/** A structure event drawn on the chart, labelled with the same E id the render prints. */
export interface EventMarker {
  id: string;
  time: number; // open time of the displayed bar that holds the event's bar close, epoch ms
  price: number;
  label: string; // e.g. "E7 bos_up 1h"
  color: string;
  position: 'above' | 'below';
}

export interface ChartAdapter {
  /** Replace the series. Same instrument + tf as before means a refresh (gap fill), not a switch. */
  setCandles(instrument: string, tfMs: number, bars: ChartBar[]): Promise<void>;
  /** Replace all level lines. The price scale also keeps the plan lines and the nearest levels in view (scale.ts). */
  setLevels(levels: LevelLine[]): void;
  /** Replace all structure-event markers. */
  setMarkers(markers: EventMarker[]): void;
  /** Apply a live price to the forming bar (rolls a new bar when ts crosses the bar boundary). */
  updatePrice(price: number, ts: number): void;
  destroy(): void;
}

export type ChartLib = 'vela' | 'lightweight';
export type ChartAdapterFactory = (container: HTMLElement) => ChartAdapter;
