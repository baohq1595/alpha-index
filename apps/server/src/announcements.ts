// Announcements witness wiring (open items 15 and 28, spike S5). Polls the venue's listing and delisting catalogs on a
// conservative interval (job `announcements`), stores every article read and writes the parsed notices into
// `listings` (packages/marketdata/src/announcements.ts). Alerts: a delisting notice on a watched or held instrument
// (same key as the exchange-info path, so one alert per instrument), an announced Alpha graduation (same key as the
// Alpha watch's), and a delisting notice the parser could not read fully.
import type { AnnouncementSource, Clock, InstrumentId, Logger, OutboundMessage } from '@alpha/core';
import type { AnnouncementRepo, MarketRepo } from '@alpha/db';
import { runAnnouncements } from '@alpha/marketdata';
import { escapeHtml } from '@alpha/notify';
import { BinanceAnnouncements } from '@alpha/adapter-venue-binance';

const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

export function announcementSource(clock: Clock, log: Logger): AnnouncementSource {
  return new BinanceAnnouncements({ clock, logger: log });
}

export function announcementWatcher(o: {
  source: AnnouncementSource; repo: AnnouncementRepo; market: MarketRepo; clock: Clock; log: Logger; pollMs: number;
  job: (name: string, fn: () => Promise<void>) => Promise<void>;
  alert: (m: OutboundMessage & { key: string }) => void;
  /** the instrument is on a watch list, or an open trade is on it */
  interest: (i: InstrumentId) => { watched: boolean; held: boolean };
}) {
  let timer: NodeJS.Timeout | undefined;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await o.job('announcements', async () => {
        const r = await runAnnouncements({ source: o.source, repo: o.repo, market: o.market, now: o.clock.now(), logger: o.log });
        if (r.read || r.pending) o.log.info({ read: r.read, pending: r.pending, delistNotices: r.delistNotices.length, graduations: r.graduations.length, flagged: r.flagged.length }, 'announcements');
        for (const n of r.delistNotices) {
          const { watched, held } = o.interest(n.instrument);
          if (!watched && !held) continue;
          o.alert({
            html: `<b>Delisting notice</b> ${escapeHtml(n.instrument)}: stops trading ${utc(n.delistAt)}${held ? ' · <b>an open trade is on it</b>' : ''}. New entries are blocked.\n<i>${escapeHtml(n.title)}</i>`,
            severity: 'high', key: `delist:${n.instrument}`, audience: 'owner',
          });
        }
        for (const g of r.graduations) {
          o.alert({
            html: `<b>Alpha → ${g.kind === 'alpha_to_perp' ? 'perp' : 'spot'} announced</b> ${escapeHtml(g.symbol)} <i>(${escapeHtml(g.alphaId)})</i>: ${escapeHtml(g.venueSymbol)} opens ${utc(g.opensAt)} (matched by symbol)\n<i>${escapeHtml(g.title)}</i>\n<i>Alert only: the desk does not trade Alpha tokens.</i>`,
            severity: 'high', key: `alpha:${g.kind === 'alpha_to_perp' ? 'graduated_perp' : 'graduated_spot'}:${g.alphaId}`, audience: 'owner',
          });
        }
        for (const f of r.flagged.filter((x) => x.catalog === 'delisting')) {
          o.alert({ html: `<b>Delisting notice not fully read</b> (${f.status}: ${escapeHtml(f.note ?? '')})\n<i>${escapeHtml(f.title)}</i>\n${escapeHtml(f.url)}`, severity: 'info', key: `announcement:${f.id}`, audience: 'owner' });
        }
        if (r.bodyErrors) throw new Error(`${r.bodyErrors} article bodies failed; ${r.pending} left for the next run`);
      });
    } finally {
      busy = false;
    }
  };
  return {
    tick,
    start() {
      void tick();
      timer = setInterval(() => void tick(), o.pollMs);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
    },
  };
}
