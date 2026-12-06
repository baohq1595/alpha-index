// Records a few `bbo` messages for BTC on testnet (no key).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid';
const t = new WebSocketTransport({ isTestnet: true });
const got: unknown[] = [];
const s = await new SubscriptionClient({ transport: t }).bbo({ coin: 'BTC' }, (d) => void (got.length < 5 && got.push(d)));
await new Promise((r) => setTimeout(r, 15_000));
await s.unsubscribe();
await t.close();
writeFileSync(join(import.meta.dirname, '..', '..', '..', 'docs', 'spikes', 'hl-samples', 'ws-bbo.json'), `${JSON.stringify(got, null, 1)}\n`);
console.log(got.length, JSON.stringify(got[0]));
