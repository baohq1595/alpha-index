// Records the all-perps `assetCtxs` stream on testnet (no key) to check its shape and cadence.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid';

const OUT = join(import.meta.dirname, '..', '..', '..', 'docs', 'spikes', 'hl-samples');
const ws = new WebSocketTransport({ isTestnet: true });
const subs = new SubscriptionClient({ transport: ws });
const got: Array<{ at: number; dex: string; n: number; btc: unknown; first?: unknown }> = [];
const keep: unknown[] = [];
const s = await subs.assetCtxs((d) => {
  got.push({ at: Date.now(), dex: d.dex, n: d.ctxs.length, btc: d.ctxs[3] });
  if (keep.length < 2) keep.push(d);
});
await new Promise((r) => setTimeout(r, 20_000));
await s.unsubscribe();
await ws.close();
writeFileSync(join(OUT, 'ws-assetCtxs.json'), `${JSON.stringify(keep, null, 1)}\n`);
const gaps = got.slice(1).map((g, i) => g.at - got[i]!.at);
console.log({ messages: got.length, ctxs: got[0]?.n, dex: got[0]?.dex, medianGapMs: gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)], btc: got.at(-1)?.btc });
