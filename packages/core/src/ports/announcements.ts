import type { VenueId } from './types.ts';

/**
 * Venue announcements (open items 15 and 28, spike S5): listing and delisting notices, read-only. The adapter parses
 * the venue's own text into targets; it never guesses: a symbol or a time it cannot read is left out and the parse
 * status says so. Times are UTC ms.
 */
export type AnnouncementCatalog = 'listing' | 'delisting';

/** One entry of a catalog list: enough to decide whether the body is needed. */
export interface AnnouncementHeader {
  /** the source's own article key */
  id: string;
  catalog: AnnouncementCatalog;
  title: string;
  /** when the venue published it: the notice's point-in-time `announced_at` */
  publishedAt: number;
  url: string;
}

export type AnnouncementKind =
  | 'perp_listing' // new perpetual contract(s)
  | 'perp_delist' // perpetual contract(s) settled and removed
  | 'spot_listing' // a new coin and its spot pairs
  | 'spot_delist' // a coin removed from every spot pair
  | 'spot_pair_removal' // named spot pairs removed (the coin stays)
  | 'alpha_removal' // tokens removed from the venue's Alpha list
  | 'ignored' // a known kind that is not a listing or delisting of a market (margin, earn, stocks, tags)
  | 'unrecognised'; // a title the parser does not know

/**
 * parsed: every target has a time; partial: targets found but at least one time could not be read; failed: a listing
 * or delisting kind with no readable target; ignored / unrecognised: see the kind.
 */
export type AnnouncementParseStatus = 'parsed' | 'partial' | 'failed' | 'ignored' | 'unrecognised';

export interface AnnouncementTarget {
  venue: VenueId;
  market: 'perp' | 'spot' | 'alpha';
  base: string;
  /** null: every quote of the base on that venue (a coin delisting) */
  quote: string | null;
  /** the venue symbol when the notice names the market (CTUSDT, MON/USDT -> MONUSDT); null for a coin-wide notice */
  venueSymbol: string | null;
  /** when it opens (listing) or stops trading (delisting); null when the text gave no time the parser could read */
  at: number | null;
}

export interface ParsedAnnouncement extends AnnouncementHeader {
  kind: AnnouncementKind;
  status: AnnouncementParseStatus;
  /** why the status is not `parsed` (human text, stored with the row) */
  note: string | null;
  targets: AnnouncementTarget[];
}

export interface AnnouncementSource {
  /** stored as the rows' source */
  readonly id: string;
  /** newest first */
  list(catalog: AnnouncementCatalog, limit: number): Promise<AnnouncementHeader[]>;
  /** the kind from the title alone (no request): decides whether `parse` needs the body */
  classify(h: AnnouncementHeader): AnnouncementKind;
  /** fetch the body when the kind needs it and parse the targets */
  parse(h: AnnouncementHeader): Promise<ParsedAnnouncement>;
}
