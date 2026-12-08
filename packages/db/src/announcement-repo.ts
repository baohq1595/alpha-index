// Venue announcements the watcher has read (market migration 0009). Append-only: one row per source and article.
import type { AnnouncementTarget, ParsedAnnouncement } from '@alpha/core';
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

/** What a stored announcement did: the listing events it wrote, per instrument. */
export interface AppliedNotice {
  instrument: string;
  event: string;
  eventAt: number;
}

export interface AnnouncementRow extends ParsedAnnouncement {
  source: string;
  applied: AppliedNotice[];
  fetchedAt: number;
}

export class AnnouncementRepo {
  constructor(readonly db: Db) {}

  has(source: string, id: string): boolean {
    return this.db.prepare('SELECT 1 FROM announcements WHERE source=? AND id=?').get(source, id) !== undefined;
  }

  /** Store one read article; false when it was stored already. */
  insert(source: string, a: ParsedAnnouncement, applied: readonly AppliedNotice[], fetchedAt: number): boolean {
    return Number(this.db.prepare(`INSERT OR IGNORE INTO announcements (source, id, catalog, title, published_at, url, kind, parse_status, parse_note, targets_json, applied_json, fetched_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(source, a.id, a.catalog, a.title, a.publishedAt, a.url, a.kind, a.status, a.note, JSON.stringify(a.targets), JSON.stringify(applied), fetchedAt).changes) > 0;
  }

  /** Stored articles published in [from, to], newest first; `statuses` narrows them (e.g. the ones to review). */
  list(from: number, to: number, statuses?: readonly string[]): AnnouncementRow[] {
    const rows = this.db.prepare('SELECT * FROM announcements WHERE published_at>=? AND published_at<=? ORDER BY published_at DESC').all(from, to) as Row[];
    return rows.filter((r) => !statuses || statuses.includes(String(r.parse_status))).map((r) => ({
      source: String(r.source), id: String(r.id), catalog: r.catalog as AnnouncementRow['catalog'], title: String(r.title), publishedAt: Number(r.published_at),
      url: String(r.url ?? ''), kind: r.kind as AnnouncementRow['kind'], status: r.parse_status as AnnouncementRow['status'], note: (r.parse_note as string | null) ?? null,
      targets: JSON.parse(String(r.targets_json)) as AnnouncementTarget[], applied: JSON.parse(String(r.applied_json)) as AppliedNotice[], fetchedAt: Number(r.fetched_at),
    }));
  }
}
