/**
 * Manual smoke test against the real Bot API. Not run in CI.
 *   TELEGRAM_BOT_TOKEN=... OWNER_TELEGRAM_USER_ID=... [TELEGRAM_ALLOWED_CHAT_IDS=-100...] pnpm tsx adapters/notify-telegram/scripts/smoke.ts
 * Starts long polling, answers /status from a fake provider, sends one test alert, and stops on Ctrl-C.
 */
import { createLogger, systemClock } from '@alpha/core';
// @alpha/notify is not a dependency of this adapter; a relative import keeps the manual script self-contained.
import { AlertQueue, CommandRouter, statusCommand, type StatusProvider } from '../../../packages/notify/src/index.ts';
import { createTelegramNotifier } from '../src/index.ts';

const token = process.env.TELEGRAM_BOT_TOKEN;
const owner = Number(process.env.OWNER_TELEGRAM_USER_ID);
if (!token || !Number.isInteger(owner) || owner <= 0) {
  console.error('set TELEGRAM_BOT_TOKEN and OWNER_TELEGRAM_USER_ID');
  process.exit(2);
}
const allowedChatIds = (process.env.TELEGRAM_ALLOWED_CHAT_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(Number);
const tz = process.env.TZ_DISPLAY ?? 'Asia/Ho_Chi_Minh';

const log = createLogger({ level: 'debug', name: 'notify-smoke' });
const notifier = createTelegramNotifier({ token, ownerUserId: owner, allowedChatIds, log });

const fake: StatusProvider = {
  async status() {
    const now = systemClock.now();
    return {
      tradingState: 'ACTIVE',
      mode: 'paper',
      equity: '10000.00',
      equityCurrency: 'USDT',
      heatPct: 1.5,
      openTrades: 2,
      feeds: [{ venue: 'smoke-venue', connected: true, staleFeeds: ['XYZUSDT'] }],
      jobs: [
        { job: 'candle-sync', lastOkAt: now - 60_000, lastError: null },
        { job: 'reconciler', lastOkAt: now - 30_000, lastError: 'example <error> & detail' },
      ],
    };
  },
};

const router = new CommandRouter({ ownerUserId: owner, log });
router.on('status', statusCommand(fake, { tz, clock: systemClock }), 'trading state, equity, heat, feeds');
notifier.onCommand(router.handle);

await notifier.start();
const alerts = new AlertQueue({ notifiers: [notifier], clock: systemClock, log });
const outcome = await alerts.push({ html: '<b>Smoke test</b>\nAlert path works. Send /status.', severity: 'info', key: 'smoke', audience: 'owner' });
log.info({ outcome }, 'smoke: test alert pushed; send /status to the bot, Ctrl-C to stop');

process.once('SIGINT', () => {
  void notifier.stop().then(() => process.exit(0));
});
