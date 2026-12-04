// Telegram handlers for the desk: /plan <SYM> and the Approve / Reject buttons (owner only; the router enforces it).
import type { CommandReply, InboundCommand, Instrument } from '@alpha/core';
import { escapeHtml } from '@alpha/notify';
import { parseCardButton, type PlanDesk } from './desk.ts';
import { cardHtml } from './render.ts';

/** `channel` is the chat adapter's id as the approvals table records it (the composition root names it) */
export function deskCommands(desk: PlanDesk, venue: string, channel: string, instrumentOf?: (id: string) => Instrument | undefined) {
  return {
    async plan(cmd: InboundCommand): Promise<CommandReply | null> {
      const sym = cmd.args.trim().split(/\s+/)[0];
      if (!sym) return { html: 'Usage: /plan SYMBOL (e.g. /plan BTCUSDT)' };
      const r = await desk.planSymbol(sym, venue);
      if (!r.card) return { html: escapeHtml(r.skipped ?? 'No card.') };
      // a pending card was sent with its buttons (no second reply); a rejected one is shown here with its codes
      return r.card.status === 'pending' ? null : { html: cardHtml(r.card, instrumentOf?.(r.card.instrument)) };
    },
    async callback(cmd: InboundCommand): Promise<CommandReply> {
      const b = parseCardButton(cmd.args);
      if (!b) return { html: 'Unknown button.' };
      const r = b.action === 'a' ? await desk.approve(b.cardId, b.nonce, channel) : await desk.decline(b.cardId, b.nonce, channel);
      return { html: escapeHtml(r.message) };
    },
  };
}
