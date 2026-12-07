// Exit-template management for open paper trades: the trail. At each close of the family's timeframe the trail
// ratchets from the best close since entry at trail.atrMult × the family's ATR, exactly as the backtest runner does,
// so paper results stay comparable with the backtest: a tighter trail moves the stop; a trail already through the
// close exits at market ('trail'). With exitTemplate.maxHoldBars = n the trade exits at market at the close of the n-th
// bar counting the entry bar ('time'), as the runner does.
import { barOpen, D, TF_MS, type Logger, type Tf } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { TERMINAL_ORDER_STATES, type BrokerStore, type TradeBroker } from '@alpha/broker';
import type { SignalFamily } from '@alpha/signals';
import { tradeInstrument } from './context.ts';

export interface ExitManagerOptions {
  market: MarketRepo;
  store: BrokerStore;
  broker: TradeBroker;
  families: readonly SignalFamily<unknown>[];
  log?: Logger;
}

export interface ExitAction {
  tradeId: string;
  action: 'move_stop' | 'close' | 'time_exit';
  from?: string;
  to?: string;
}

/**
 * Run at the close `t` of a `tf` bar: trail every open trade of a family on that timeframe. Only the broker's own
 * venue: with a desk per venue (R5) the store holds every venue's trades.
 */
export async function manageExits(o: ExitManagerOptions, tf: Tf, t: number): Promise<ExitAction[]> {
  const out: ExitAction[] = [];
  for (const tr of o.store.activeTrades(o.broker.venue)) {
    if (tr.state !== 'open' || !tr.familyVersionId || !tr.openedAt) continue;
    const fam = o.families.find((f) => f.version === tr.familyVersionId);
    const trail = fam?.exitTemplate.trail;
    const maxHold = fam?.exitTemplate.maxHoldBars;
    if (!fam || !(trail || maxHold) || fam.timeframes[0] !== tf) continue;
    const i = tradeInstrument(tr);
    if (maxHold && (t + 1 - barOpen(tf, tr.openedAt)) / TF_MS[tf] >= maxHold) {
      const lastBar = o.market.candles(i, tf, t, t).at(-1);
      if (!lastBar || lastBar.closeTime !== t) continue; // this bar has not arrived yet
      await o.broker.closeTrade(tr.id, 'time');
      out.push({ tradeId: tr.id, action: 'time_exit' });
      continue;
    }
    if (!trail) continue;
    const bars = o.market.candles(i, tf, tr.openedAt, t);
    const last = bars.at(-1);
    if (!last || last.closeTime !== t) continue; // this bar has not arrived yet
    const atr = o.market.frameAt(i, tf, fam.analysisVersion, t)?.values[fam.exitTemplate.atrKey ?? 'atr14'];
    if (typeof atr !== 'number' || !(atr > 0)) continue;
    const long = tr.side === 'long';
    // best close since entry, starting from the fill (the runner starts from the entry price)
    let best = tr.avgEntry ?? last.close;
    for (const b of bars) if (long ? b.close.gt(best) : b.close.lt(best)) best = b.close;
    const level = long ? best.minus(D(atr).mul(trail.atrMult)) : best.plus(D(atr).mul(trail.atrMult));
    const sl = o.store.orders(tr.id).filter((x) => x.role === 'sl' && !TERMINAL_ORDER_STATES.includes(x.state)).at(-1);
    const stop = sl?.triggerPrice;
    if (!stop || !(long ? level.gt(stop) : level.lt(stop))) continue;
    if (long ? level.gte(last.close) : level.lte(last.close)) {
      await o.broker.closeTrade(tr.id, 'trail');
      out.push({ tradeId: tr.id, action: 'close', from: stop.toFixed() });
    } else {
      await o.broker.moveStop(tr.id, level);
      out.push({ tradeId: tr.id, action: 'move_stop', from: stop.toFixed(), to: level.toFixed() });
    }
  }
  await o.broker.idle();
  if (out.length) o.log?.info({ tf, t, actions: out.length }, 'exits: trail and time');
  return out;
}
