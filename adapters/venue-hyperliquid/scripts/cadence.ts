// Measures stream cadence for BTC (l2Book, bbo, trades) on mainnet and testnet, 30 s each, public data only.
import { SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid';
async function run(isTestnet: boolean) {
  const t = new WebSocketTransport({ isTestnet });
  const c = new SubscriptionClient({ transport: t });
  const n: Record<string, number[]> = { l2Book: [], bbo: [], trades: [] };
  const s = [
    await c.l2Book({ coin: 'BTC' }, () => void n.l2Book!.push(Date.now())),
    await c.bbo({ coin: 'BTC' }, () => void n.bbo!.push(Date.now())),
    await c.trades({ coin: 'BTC' }, () => void n.trades!.push(Date.now())),
  ];
  await new Promise((r) => setTimeout(r, 30_000));
  for (const x of s) await x.unsubscribe();
  await t.close();
  const med = (a: number[]) => { const g = a.slice(1).map((x, i) => x - a[i]!).sort((p, q) => p - q); return g[Math.floor(g.length / 2)]; };
  console.log(isTestnet ? 'testnet' : 'mainnet', JSON.stringify(Object.fromEntries(Object.entries(n).map(([k, v]) => [k, `${v.length} msgs, median gap ${med(v)} ms`]))));
}
await Promise.all([run(false), run(true)]);
