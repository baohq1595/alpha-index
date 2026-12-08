// Web inbox (trading.db 0007): what the desk sends the owner, kept for the web desk. Newest first; images are served
// separately so the list stays small.
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

export interface InboxButton { label: string; data: string }

export interface InboxRow {
  id: number;
  ts: number;
  severity: 'urgent' | 'high' | 'info';
  key: string | null;
  replyTo: string | null;
  audience: string;
  html: string;
  hasImage: boolean;
  buttons: InboxButton[];
  answeredAt: number | null;
  answerHtml: string | null;
}

export interface InboxInsert {
  ts: number;
  severity: InboxRow['severity'];
  key?: string | undefined;
  replyTo?: string | undefined;
  audience: string;
  html: string;
  image?: Uint8Array | undefined;
  buttons?: InboxButton[] | undefined;
}

const COLS = 'id, ts, severity, msg_key, reply_to, audience, html, image IS NOT NULL AS has_image, buttons_json, answered_at, answer_html';

const toRow = (r: Row): InboxRow => ({
  id: Number(r.id), ts: Number(r.ts), severity: r.severity as InboxRow['severity'],
  key: r.msg_key == null ? null : String(r.msg_key), replyTo: r.reply_to == null ? null : String(r.reply_to),
  audience: String(r.audience), html: String(r.html), hasImage: Number(r.has_image) === 1,
  buttons: r.buttons_json == null ? [] : (JSON.parse(String(r.buttons_json)) as InboxButton[]),
  answeredAt: r.answered_at == null ? null : Number(r.answered_at), answerHtml: r.answer_html == null ? null : String(r.answer_html),
});

export class InboxRepo {
  constructor(readonly db: Db) {}

  insert(m: InboxInsert): InboxRow {
    const r = this.db.prepare('INSERT INTO inbox (ts, severity, msg_key, reply_to, audience, html, image, buttons_json) VALUES (?,?,?,?,?,?,?,?)')
      .run(m.ts, m.severity, m.key ?? null, m.replyTo ?? null, m.audience, m.html, m.image ? Buffer.from(m.image) : null, m.buttons?.length ? JSON.stringify(m.buttons) : null);
    return this.get(Number(r.lastInsertRowid))!;
  }

  get(id: number): InboxRow | undefined {
    const r = this.db.prepare(`SELECT ${COLS} FROM inbox WHERE id=?`).get(id) as Row | undefined;
    return r ? toRow(r) : undefined;
  }

  /** newest first; `before` pages back by id */
  list(limit = 50, before?: number): InboxRow[] {
    const rows = before === undefined
      ? this.db.prepare(`SELECT ${COLS} FROM inbox ORDER BY id DESC LIMIT ?`).all(limit)
      : this.db.prepare(`SELECT ${COLS} FROM inbox WHERE id<? ORDER BY id DESC LIMIT ?`).all(before, limit);
    return (rows as Row[]).map(toRow);
  }

  image(id: number): Uint8Array | undefined {
    const r = this.db.prepare('SELECT image FROM inbox WHERE id=?').get(id) as { image: Uint8Array | null } | undefined;
    return r?.image ?? undefined;
  }

  /**
   * Record the reply to a button pressed on the web; false when already answered. A card the desk resolved first
   * (`resolve`, while the press ran) still takes the reply.
   */
  answer(id: number, at: number, html: string): boolean {
    return this.db.prepare('UPDATE inbox SET answered_at=COALESCE(answered_at, ?), answer_html=? WHERE id=? AND answer_html IS NULL').run(at, html, id).changes > 0;
  }

  /**
   * A card got its outcome (open item 5): every message with buttons sent under `key` takes the new HTML and is marked
   * answered, so its buttons stop working and it no longer waits for the owner. Returns the changed rows.
   */
  resolve(key: string, at: number, html: string): InboxRow[] {
    const ids = (this.db.prepare('SELECT id FROM inbox WHERE msg_key=? AND buttons_json IS NOT NULL').all(key) as Row[]).map((r) => Number(r.id));
    const upd = this.db.prepare('UPDATE inbox SET html=?, answered_at=COALESCE(answered_at, ?) WHERE id=?');
    for (const id of ids) upd.run(html, at, id);
    return ids.map((id) => this.get(id)!);
  }
}
