// One live read of the announcement catalogs (S5): lists both, parses the newest few of each. Public, keyless.
// pnpm exec tsx adapters/venue-binance/scripts/announcements-smoke.ts [n=3]
import { BinanceAnnouncements } from '../src/index.ts';

const n = Number(process.argv[2] ?? 3);
const src = new BinanceAnnouncements();
for (const catalog of ['delisting', 'listing'] as const) {
  const list = await src.list(catalog, 20);
  console.log(`${catalog}: ${list.length} articles, newest ${new Date(list[0]!.publishedAt).toISOString()}`);
  for (const h of list.slice(0, n)) {
    const p = await src.parse(h);
    console.log(`  [${p.kind} ${p.status}] ${p.title}`);
    for (const t of p.targets) console.log(`     ${t.market} ${t.venueSymbol ?? `${t.base}/*`} at ${t.at === null ? 'unknown' : new Date(t.at).toISOString()}`);
    if (p.note) console.log(`     note: ${p.note}`);
  }
}
