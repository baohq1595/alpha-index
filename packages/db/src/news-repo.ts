// news_items (trading.db 0001; WP-23): the quarantined news reader's structured output, one row per raw item read.
// Only these fields ever leave the quarantine: no title, no body, no url.
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

export type NewsEventType = 'listing' | 'delisting' | 'unlock' | 'hack' | 'partnership' | 'regulatory' | 'macro' | 'other';
export type NewsSentiment = 'neg' | 'neutral' | 'pos';

export interface NewsItemRow {
  /** `<source>:<item id>` */
  id: string;
  sourceId: string;
  publishedAt: number;
  eventType: NewsEventType;
  sentiment: NewsSentiment;
  /** universe symbols (canonicals) only */
  entities: string[];
  /** where the raw text lives: `context_blocks:<source>:<as_of>:<item id>` in market.db */
  rawRef: string;
}

const toRow = (r: Row): NewsItemRow => ({
  id: String(r.id), sourceId: String(r.source_id), publishedAt: Number(r.published_at), eventType: r.event_type as NewsEventType,
  sentiment: r.sentiment as NewsSentiment, entities: JSON.parse(String(r.entities_json)) as string[], rawRef: String(r.raw_ref),
});

export class NewsRepo {
  constructor(readonly db: Db) {}

  /** Insert once; a second read of the same item keeps the first row. */
  insert(n: NewsItemRow): void {
    this.db.prepare('INSERT OR IGNORE INTO news_items (id, source_id, published_at, event_type, sentiment, entities_json, raw_ref) VALUES (?,?,?,?,?,?,?)')
      .run(n.id, n.sourceId, n.publishedAt, n.eventType, n.sentiment, JSON.stringify(n.entities), n.rawRef);
  }

  has(id: string): boolean {
    return this.db.prepare('SELECT 1 FROM news_items WHERE id=?').get(id) !== undefined;
  }

  /** Items published in [from, to], newest first; with a symbol, only items that name it. */
  items(o: { from: number; to: number; symbol?: string; limit?: number }): NewsItemRow[] {
    const bySymbol = o.symbol ? ' AND EXISTS (SELECT 1 FROM json_each(entities_json) WHERE value=?)' : '';
    const args: (string | number)[] = [o.from, o.to, ...(o.symbol ? [o.symbol.toUpperCase()] : []), o.limit ?? 50];
    return (this.db.prepare(`SELECT * FROM news_items WHERE published_at>=? AND published_at<=?${bySymbol} ORDER BY published_at DESC, id LIMIT ?`).all(...args) as Row[]).map(toRow);
  }
}
