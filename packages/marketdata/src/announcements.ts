// Announcements witness (open items 15 and 28, spike S5). Reads the venue's listing and delisting notices through an
// AnnouncementSource and writes what they say into `listings`, point in time (announced_at = the notice's publish time):
// - delisting notices (perp contracts, spot coins, spot pairs) become `delist_notice` on every stored instrument they
//   name, at the stated time; a notice whose time could not be read is stamped at its publish time (the notice is out,
//   as the exchange-info path does for a delisting without a date). Event risk (EVENT_DELIST_NOTICE) and the guardian
//   read these rows, so a spot delisting is now seen, and a perp one before the venue sets its delivery date.
// - listing notices become `listed` at the stated open time (only when a time was read: a guessed time would make the
//   listing-age rule pass early), and, when the base is a live Alpha token, `alpha_to_perp` / `alpha_to_spot` on that
//   token, so a graduation is seen when it is announced (CT: 75 minutes before its perp opened).
// Every article read is stored with its parse status; nothing is written for ignored, unrecognised or failed ones.
import type { AnnouncementCatalog, AnnouncementSource, Instrument, InstrumentId, Logger, ParsedAnnouncement } from '@alpha/core';
import type { AlphaTokenRow, AnnouncementRepo, AppliedNotice, MarketRepo } from '@alpha/db';

const DAY = 86_400_000;
const BODY_KINDS = new Set(['perp_listing', 'perp_delist', 'spot_listing', 'spot_delist', 'spot_pair_removal', 'alpha_removal']);

export interface AnnouncementRunOptions {
  source: AnnouncementSource;
  repo: AnnouncementRepo;
  market: MarketRepo;
  now: number;
  logger?: Logger;
  /** articles per catalog list call (20) */
  listLimit?: number;
  /** article bodies fetched per run at most (6): a first run works through its backlog over a few runs */
  maxBodies?: number;
  /** older articles are not read (30 days): their markets have opened or closed and the venue lists show it */
  lookbackMs?: number;
}

export interface DelistNoticeSeen { instrument: InstrumentId; delistAt: number; title: string; url: string }
export interface GraduationAnnounced {
  alphaId: string;
  symbol: string;
  alphaInstrument: InstrumentId;
  kind: 'alpha_to_perp' | 'alpha_to_spot';
  venueSymbol: string;
  opensAt: number;
  title: string;
  url: string;
}

export interface AnnouncementRunResult {
  /** articles stored this run */
  read: number;
  /** articles left for a later run (body budget used up, or the body fetch failed) */
  pending: number;
  bodyErrors: number;
  delistNotices: DelistNoticeSeen[];
  /** graduations whose market opens after now */
  graduations: GraduationAnnounced[];
  /** stored this run with a status a person should look at: partial, failed, unrecognised */
  flagged: ParsedAnnouncement[];
}

/** The live, non-stock Alpha token with this symbol, when exactly one matches (one symbol can name several tokens). */
function alphaFor(base: string, perp: boolean, tokens: readonly AlphaTokenRow[]): AlphaTokenRow | 'ambiguous' | null {
  const b = base.toUpperCase();
  const names = perp ? [b, b.replace(/^1000000/, ''), b.replace(/^1000/, '')] : [b];
  const hits = tokens.filter((t) => t.live && !t.stock && names.includes(t.symbol.toUpperCase()));
  return hits.length === 1 ? hits[0]! : hits.length > 1 ? 'ambiguous' : null;
}

/** Write one parsed notice into `listings`. Returns what it wrote and the alerts it raises. */
export function applyAnnouncement(market: MarketRepo, a: ParsedAnnouncement, source: string, now: number): {
  applied: AppliedNotice[]; delistNotices: DelistNoticeSeen[]; graduations: GraduationAnnounced[]; notes: string[];
} {
  const applied: AppliedNotice[] = [];
  const delistNotices: DelistNoticeSeen[] = [];
  const graduations: GraduationAnnounced[] = [];
  const notes: string[] = [];
  const events = (id: InstrumentId) => market.listingEvents(id, Number.MAX_SAFE_INTEGER);
  const delisting = a.kind === 'perp_delist' || a.kind === 'spot_delist' || a.kind === 'spot_pair_removal';
  const listing = a.kind === 'perp_listing' || a.kind === 'spot_listing';
  if (!delisting && !listing) return { applied, delistNotices, graduations, notes };
  const byVenue = new Map<string, Instrument[]>();
  const stored = (venue: string) => {
    let l = byVenue.get(venue);
    if (!l) byVenue.set(venue, (l = market.instruments(venue)));
    return l;
  };
  const tokens = listing ? market.alphaTokens() : [];

  for (const t of a.targets) {
    if (t.market === 'alpha') continue;
    if (delisting) {
      const at = t.at ?? a.publishedAt;
      const insts = stored(t.venue).filter((i) => i.status !== 'delisted' && (t.venueSymbol
        ? i.venueSymbol.toUpperCase() === t.venueSymbol.toUpperCase()
        : i.base.toUpperCase() === t.base.toUpperCase()));
      for (const i of insts) {
        if (events(i.id).some((e) => e.event === 'delist_notice')) continue; // the venue list (or an earlier notice) has it
        market.addListing(i.id, 'delist_notice', at, source, a.publishedAt, a.url);
        applied.push({ instrument: i.id, event: 'delist_notice', eventAt: at });
        delistNotices.push({ instrument: i.id, delistAt: at, title: a.title, url: a.url });
      }
      continue;
    }
    // listing: a named market at a time that was read; never a guessed time
    if (!t.venueSymbol || t.at === null) continue;
    const id = `${t.venue}:${t.venueSymbol.toUpperCase()}` as InstrumentId;
    if (!events(id).some((e) => e.event === 'listed')) {
      market.addListing(id, 'listed', t.at, source, a.publishedAt, a.url);
      applied.push({ instrument: id, event: 'listed', eventAt: t.at });
    }
    if (t.quote !== 'USDT') continue; // graduations are matched to USDT markets, as the Alpha watch does
    const tok = alphaFor(t.base, t.market === 'perp', tokens);
    if (tok === 'ambiguous') { notes.push(`${t.base}: several live Alpha tokens share the symbol, no graduation written`); continue; }
    if (!tok) continue;
    const ev = t.market === 'perp' ? 'alpha_to_perp' : 'alpha_to_spot';
    if (events(tok.instrument).some((e) => e.event === ev)) continue; // one per token and kind, like the Alpha watch
    market.addListing(tok.instrument, ev, t.at, source, a.publishedAt, a.url);
    applied.push({ instrument: tok.instrument, event: ev, eventAt: t.at });
    if (t.at > now) graduations.push({ alphaId: tok.alphaId, symbol: tok.symbol, alphaInstrument: tok.instrument, kind: ev, venueSymbol: t.venueSymbol, opensAt: t.at, title: a.title, url: a.url });
  }
  return { applied, delistNotices, graduations, notes };
}

/** One poll: list both catalogs, read new articles (bodies within the budget), store each, apply the parsed ones. */
export async function runAnnouncements(o: AnnouncementRunOptions): Promise<AnnouncementRunResult> {
  const res: AnnouncementRunResult = { read: 0, pending: 0, bodyErrors: 0, delistNotices: [], graduations: [], flagged: [] };
  const lookback = o.lookbackMs ?? 30 * DAY;
  let bodies = o.maxBodies ?? 6;
  // delistings first: they block trades; listings only inform
  for (const catalog of ['delisting', 'listing'] as AnnouncementCatalog[]) {
    const headers = await o.source.list(catalog, o.listLimit ?? 20);
    for (const h of headers) {
      if (h.publishedAt < o.now - lookback || o.repo.has(o.source.id, h.id)) continue;
      if (BODY_KINDS.has(o.source.classify(h))) {
        if (bodies <= 0) { res.pending++; continue; }
        bodies--;
      }
      let a: ParsedAnnouncement;
      try {
        a = await o.source.parse(h);
      } catch (err) {
        res.bodyErrors++;
        res.pending++;
        o.logger?.warn({ source: o.source.id, id: h.id, err: (err as Error).message }, 'announcement body failed; retried next run');
        continue;
      }
      const r = applyAnnouncement(o.market, a, o.source.id, o.now);
      const stored = r.notes.length ? { ...a, note: [a.note, ...r.notes].filter(Boolean).join('; ') } : a;
      if (!o.repo.insert(o.source.id, stored, r.applied, o.now)) continue;
      res.read++;
      res.delistNotices.push(...r.delistNotices);
      res.graduations.push(...r.graduations);
      if (a.status === 'partial' || a.status === 'failed' || a.status === 'unrecognised') res.flagged.push(stored);
    }
  }
  return res;
}
