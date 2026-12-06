import { monotonicFactory } from 'ulid';

export type IdPrefix = 'pln' | 'trd' | 'ord' | 'sig' | 'evt' | 'llm' | 'aud' | 'msg' | 'vis';
const ulid = monotonicFactory();

/** Prefixed ULID, e.g. trd_01JF... Exchange IDs are stored beside these, never used as keys. */
export function newId(prefix: IdPrefix, t?: number): string {
  return `${prefix}_${ulid(t)}`;
}

export function idPrefix(id: string): IdPrefix | null {
  const m = /^(pln|trd|ord|sig|evt|llm|aud|msg)_[0-9A-HJKMNP-TV-Z]{26}$/.exec(id);
  return m ? (m[1] as IdPrefix) : null;
}
