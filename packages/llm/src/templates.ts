import type { TemplateReason } from './llm.ts';
import type { GuardianOutput } from './schemas.ts';

/**
 * What each feature sends when the LLM is off, capped or failed (design, "Budgets"; WP-22). These are the desk's
 * no-LLM outputs: the guardian's rule alert has already gone out, the brief is the rendered template, and the rest
 * say plainly that no model answer is coming.
 */
const UNTIL = 'until 00:00 UTC';

/** Rules-only alerts: no annotation follows the rule alert. */
export const guardianTemplate = (_why: TemplateReason): GuardianOutput => ({ verdicts: [] });

/** The template brief is the rendered brief itself (`renderBrief(...).text`), as the desk sends it with no LLM. */
export const briefTemplate = (renderedBrief: string, _why: TemplateReason): string => renderedBrief;

export function chatTemplate(why: TemplateReason): string {
  if (why === 'cap') return `Chat limit reached for today; it is back ${UNTIL}. The desk, cards and commands still work.`;
  if (why === 'disabled') return 'Chat is off: no LLM provider is configured. The desk, cards and commands still work.';
  return 'No answer: the model failed twice. Try again, or use /plan and /pos.';
}

export type AuditTemplate = { status: 'queued' | 'failed'; text: string };
export function auditTemplate(why: TemplateReason): AuditTemplate {
  if (why === 'cap') return { status: 'queued', text: 'Audit queued for tomorrow (daily audit limit reached).' };
  if (why === 'disabled') return { status: 'failed', text: 'Audits are off: no LLM provider is configured.' };
  return { status: 'failed', text: 'Audit failed: the model gave no valid answer. No verdict.' };
}

/** A news item the reader could not classify is not stored (null), never guessed. */
export const newsTemplate = (_why: TemplateReason): null => null;

export function visionTemplate(why: TemplateReason): string {
  if (why === 'cap') return `Image declined: the daily chart-reading limit is reached ${UNTIL}.`;
  if (why === 'disabled') return 'Image declined: chart reading is off (no LLM provider configured).';
  return 'Image declined: the model could not read it.';
}
