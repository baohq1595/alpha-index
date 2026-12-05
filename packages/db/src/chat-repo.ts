// Chat (trading.db 0005 + 0001; WP-25): turns in chat_messages, per-symbol notes in symbol_notes, standing owner rules
// in memory_rules. provider_state_json keeps what a provider needs back next step (Gemini thought signatures).
import type { Db } from './sqlite.ts';

type Row = Record<string, unknown>;

export interface ChatMessageRow {
  id: string;
  conversationId: string;
  symbol: string | null;
  role: 'user' | 'assistant' | 'tool';
  /** user and assistant: the text; an assistant step that called tools: the calls as JSON; tool: the result */
  content: string;
  toolName: string | null;
  toolCallId: string | null;
  llmCallId: string | null;
  providerState: unknown;
  compacted: boolean;
  ts: number;
}

const toMsg = (r: Row): ChatMessageRow => ({
  id: String(r.id), conversationId: String(r.conversation_id), symbol: (r.symbol as string | null) ?? null, role: r.role as ChatMessageRow['role'],
  content: String(r.content), toolName: (r.tool_name as string | null) ?? null, toolCallId: (r.tool_call_id as string | null) ?? null,
  llmCallId: (r.llm_call_id as string | null) ?? null, providerState: r.provider_state_json == null ? undefined : JSON.parse(String(r.provider_state_json)),
  compacted: Number(r.compacted) === 1, ts: Number(r.ts),
});

export interface SymbolNotes {
  thesis: string;
  invalidation: string;
  decisions: string[];
}

export class ChatRepo {
  constructor(readonly db: Db) {}

  insert(m: Omit<ChatMessageRow, 'compacted'>): void {
    this.db.prepare(`INSERT INTO chat_messages (id, conversation_id, symbol, role, content, tool_name, tool_call_id, llm_call_id, provider_state_json, compacted, ts)
      VALUES (?,?,?,?,?,?,?,?,?,0,?)`).run(m.id, m.conversationId, m.symbol, m.role, m.content, m.toolName, m.toolCallId, m.llmCallId,
      m.providerState === undefined ? null : JSON.stringify(m.providerState), m.ts);
  }

  /** The conversation's messages not yet compacted, oldest first (rowid breaks ties within one millisecond). */
  open(conversationId: string): ChatMessageRow[] {
    return (this.db.prepare('SELECT * FROM chat_messages WHERE conversation_id=? AND compacted=0 ORDER BY ts, rowid').all(conversationId) as Row[]).map(toMsg);
  }

  markCompacted(ids: readonly string[]): void {
    const st = this.db.prepare('UPDATE chat_messages SET compacted=1 WHERE id=?');
    for (const id of ids) st.run(id);
  }

  // per-symbol notes (thesis, invalidation, decisions); '*' for a conversation without a symbol
  notes(symbol: string | null): SymbolNotes | undefined {
    const r = this.db.prepare('SELECT notes FROM symbol_notes WHERE symbol=?').get(symbol ?? '*') as Row | undefined;
    return r ? (JSON.parse(String(r.notes)) as SymbolNotes) : undefined;
  }

  putNotes(symbol: string | null, n: SymbolNotes, t: number): void {
    this.db.prepare('INSERT INTO symbol_notes (symbol, notes, updated_at) VALUES (?,?,?) ON CONFLICT(symbol) DO UPDATE SET notes=excluded.notes, updated_at=excluded.updated_at')
      .run(symbol ?? '*', JSON.stringify(n), t);
  }

  // standing owner rules (/remember, /memory)
  addRule(rule: string, t: number): number {
    return Number(this.db.prepare('INSERT INTO memory_rules (rule, active, created_at) VALUES (?,1,?)').run(rule, t).lastInsertRowid);
  }

  rules(): { id: number; rule: string; createdAt: number }[] {
    return (this.db.prepare('SELECT id, rule, created_at FROM memory_rules WHERE active=1 ORDER BY id').all() as Row[])
      .map((r) => ({ id: Number(r.id), rule: String(r.rule), createdAt: Number(r.created_at) }));
  }

  /** Turn a rule off (it stays in the table); false when no active rule has that id. */
  forgetRule(id: number): boolean {
    return Number(this.db.prepare('UPDATE memory_rules SET active=0 WHERE id=? AND active=1').run(id).changes) > 0;
  }
}
