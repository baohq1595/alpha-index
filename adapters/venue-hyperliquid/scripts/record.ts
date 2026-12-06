// Records public testnet info and stream responses as fixtures (S11/S12 docs part). No key, testnet only.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HttpTransport, InfoClient, SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid';

const OUT = process.argv[2] ?? join(import.meta.dirname, '..', '..', '..', 'docs', 'spikes', 'hl-samples');
const save = (n: string, x: unknown) => writeFileSync(join(OUT, `${n}.json`), `${JSON.stringify(x, null, 1)}\n`);
const info = new InfoClient({ transport: new HttpTransport({ isTestnet: true }) });
const now = Date.now();
const H = 3_600_000;
const ZERO = '0x0000000000000000000000000000000000000000';

save('meta', await info.meta());
save('metaAndAssetCtxs', await info.metaAndAssetCtxs());
save('candleSnapshot-BTC-1h', await info.candleSnapshot({ coin: 'BTC', interval: '1h', startTime: now - 24 * H, endTime: now }));
save('candleSnapshot-BTC-1d', await info.candleSnapshot({ coin: 'BTC', interval: '1d', startTime: now - 10 * 24 * H, endTime: now }));
save('l2Book-BTC', await info.l2Book({ coin: 'BTC' }));
save('fundingHistory-BTC', await info.fundingHistory({ coin: 'BTC', startTime: now - 6 * H }));
save('allMids', await info.allMids());
save('userRateLimit-zero', await info.userRateLimit({ user: ZERO }));
save('clearinghouseState-zero', await info.clearinghouseState({ user: ZERO }));
save('frontendOpenOrders-zero', await info.frontendOpenOrders({ user: ZERO }));
save('userFillsByTime-zero', await info.userFillsByTime({ user: ZERO, startTime: now - 24 * H }));

const ws = new WebSocketTransport({ isTestnet: true });
const subs = new SubscriptionClient({ transport: ws });
const got: Record<string, unknown[]> = { candle: [], activeAssetCtx: [], allMids: [], l2Book: [] };
const s1 = await subs.candle({ coin: 'BTC', interval: '1m' }, (d) => void got.candle!.push(d));
const s2 = await subs.activeAssetCtx({ coin: 'BTC' }, (d) => void got.activeAssetCtx!.push(d));
const s3 = await subs.allMids((d) => void (got.allMids!.length < 2 && got.allMids!.push(d)));
const s4 = await subs.l2Book({ coin: 'BTC' }, (d) => void (got.l2Book!.length < 2 && got.l2Book!.push(d)));
await new Promise((r) => setTimeout(r, 70_000));
for (const s of [s1, s2, s3, s4]) await s.unsubscribe();
await ws.close();
for (const [k, v] of Object.entries(got)) save(`ws-${k}`, v);
console.log(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.length])));
