import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  ConfigError, D, ManualClock, barClose, barOpen, createLogger, floorToStep, idPrefix, isBinanceVenue, lastClosedBarClose,
  loadConfig, newId, registerSecrets, roundToTick, secretValues, toCanonical,
} from '../src/index.ts';

const base = { ADMIN_TOKEN: 'x'.repeat(32), NOTIFIERS: '' };

describe('decimal helpers', () => {
  it('canonical strings have no exponent or trailing zeros', () => {
    expect(toCanonical('1.2300')).toBe('1.23');
    expect(toCanonical('0.00000001')).toBe('0.00000001');
    expect(toCanonical('1e-12')).toBe('0.000000000001');
    expect(toCanonical('-0')).toBe('0');
    expect(toCanonical('100')).toBe('100');
  });
  it('floorToStep never rounds up; roundToTick snaps to the grid', () => {
    expect(toCanonical(floorToStep('1.2399', '0.01'))).toBe('1.23');
    expect(toCanonical(roundToTick('0.0012346', '0.0000001'))).toBe('0.0012346');
    expect(toCanonical(roundToTick('101.25', '0.5'))).toBe('101');
  });
  it('0.1 + 0.2 is exact', () => expect(toCanonical(D('0.1').plus('0.2'))).toBe('0.3'));
});

describe('time', () => {
  it('bars align to UTC; weekly bars open on Monday', () => {
    const t = Date.UTC(2026, 11, 4, 10, 37); // Friday
    expect(barOpen('1h', t)).toBe(Date.UTC(2026, 11, 4, 10));
    expect(barClose('4h', t)).toBe(Date.UTC(2026, 11, 4, 12) - 1);
    expect(lastClosedBarClose('1d', t)).toBe(Date.UTC(2026, 11, 4) - 1);
    expect(new Date(barOpen('1w', t)).getUTCDay()).toBe(1);
  });
  it('manual clock never goes backwards', () => {
    const c = new ManualClock(10);
    c.advance(5);
    expect(c.now()).toBe(15);
    expect(() => c.set(1)).toThrow();
  });
});

describe('ids', () => {
  it('are prefixed ULIDs', () => {
    const id = newId('trd');
    expect(idPrefix(id)).toBe('trd');
    expect(id).toHaveLength(30);
  });
});

describe('config', () => {
  it('treats empty Telegram values from .env.example as unset when Telegram is off', () => {
    const c = loadConfig({ ...base, NOTIFIERS: '', TELEGRAM_BOT_TOKEN: '', OWNER_TELEGRAM_USER_ID: '' });
    expect(c.NOTIFIERS).toEqual([]);
    expect(c.OWNER_TELEGRAM_USER_ID).toBeUndefined();
    expect(() => loadConfig({ ...base, NOTIFIERS: 'telegram', TELEGRAM_BOT_TOKEN: '', OWNER_TELEGRAM_USER_ID: '' })).toThrow(/OWNER_TELEGRAM_USER_ID/);
  });
  it('CHART_RENDERER: canvas by default, empty or none turns card charts off, anything else stops startup', () => {
    expect(loadConfig(base).CHART_RENDERER).toBe('canvas');
    expect(loadConfig({ ...base, CHART_RENDERER: '' }).CHART_RENDERER).toBe('none');
    expect(loadConfig({ ...base, CHART_RENDERER: 'none' }).CHART_RENDERER).toBe('none');
    expect(() => loadConfig({ ...base, CHART_RENDERER: 'quickchart' })).toThrow(/CHART_RENDERER/);
  });
  it('applies defaults', () => {
    const c = loadConfig(base);
    expect(c.MODE).toBe('paper');
    expect(c.VENUES).toEqual(['binance-usdm', 'binance-spot']);
    expect(c.CONTEXT_SOURCES).toEqual(['fear-greed', 'onchain']); // public, keyless; '' turns context off
    expect(loadConfig({ ...base, CONTEXT_SOURCES: '' }).CONTEXT_SOURCES).toEqual([]);
    expect(c.HTTP_BIND).toBe('127.0.0.1:8790');
  });
  it('invalid env stops startup with every issue listed', () => {
    expect(() => loadConfig({ ADMIN_TOKEN: 'short', MODE: 'live', HTTP_BIND: '0.0.0.0:80' })).toThrow(ConfigError);
    try {
      loadConfig({ ADMIN_TOKEN: 'short', MODE: 'live', HTTP_BIND: '0.0.0.0:80' });
    } catch (e) {
      const msg = (e as Error).message;
      for (const k of ['ADMIN_TOKEN', 'LIVE_CONFIRM', 'HTTP_BIND', 'BINANCE_TRADE_KEY', 'TELEGRAM_BOT_TOKEN']) expect(msg).toContain(k);
    }
  });
  it('execution venues must be loaded venues', () => {
    expect(() => loadConfig({ ...base, VENUES: 'a', EXECUTION_VENUES: 'b' })).toThrow(/not in VENUES/);
  });
  it('hyperliquid: testnet by default; live execution needs the account address and an agent key; the key is a secret', () => {
    expect(loadConfig(base).HYPERLIQUID_TESTNET).toBe(true);
    const live = { ...base, MODE: 'live', LIVE_CONFIRM: 'I_UNDERSTAND', BINANCE_TRADE_KEY: 'k'.repeat(16), BINANCE_TRADE_SECRET: 's'.repeat(16), BINANCE_READ_KEY: 'r'.repeat(16), BINANCE_READ_SECRET: 't'.repeat(16), VENUES: 'binance-usdm,hyperliquid', EXECUTION_VENUES: 'hyperliquid' };
    expect(() => loadConfig(live)).toThrow(/HYPERLIQUID_ACCOUNT_ADDRESS[^]*HYPERLIQUID_AGENT_KEY/);
    const key = `0x${'ab'.repeat(32)}`;
    expect(() => loadConfig({ ...base, HYPERLIQUID_AGENT_KEY: 'not-a-key' })).toThrow(/HYPERLIQUID_AGENT_KEY: must be/);
    const c = loadConfig({ ...live, HYPERLIQUID_ACCOUNT_ADDRESS: `0x${'1'.repeat(40)}`, HYPERLIQUID_AGENT_KEY: key });
    expect(secretValues(c)).toContain(key);
    expect(loadConfig({ ...base, HYPERLIQUID_AGENT_KEY: '' }).HYPERLIQUID_AGENT_KEY).toBeUndefined();
  });
  it('live: the Binance keys are needed only with a Binance execution venue (open item 30)', () => {
    const hl = { HYPERLIQUID_ACCOUNT_ADDRESS: `0x${'1'.repeat(40)}`, HYPERLIQUID_AGENT_KEY: `0x${'ab'.repeat(32)}` };
    const live = { ...base, MODE: 'live', LIVE_CONFIRM: 'I_UNDERSTAND', VENUES: 'binance-usdm,binance-spot,hyperliquid', ...hl };
    // Hyperliquid only: no Binance key asked for, though Binance market data is still loaded
    expect(loadConfig({ ...live, EXECUTION_VENUES: 'hyperliquid' }).BINANCE_TRADE_KEY).toBeUndefined();
    // any Binance market that executes (USDT-M or spot) needs all four
    for (const ex of ['binance-usdm', 'binance-spot', 'hyperliquid,binance-spot']) {
      expect(() => loadConfig({ ...live, EXECUTION_VENUES: ex })).toThrow(/BINANCE_TRADE_KEY[^]*BINANCE_TRADE_SECRET[^]*BINANCE_READ_KEY[^]*BINANCE_READ_SECRET/);
    }
    const keys = { BINANCE_TRADE_KEY: 'k'.repeat(16), BINANCE_TRADE_SECRET: 's'.repeat(16), BINANCE_READ_KEY: 'r'.repeat(16), BINANCE_READ_SECRET: 't'.repeat(16) };
    expect(loadConfig({ ...live, ...keys, EXECUTION_VENUES: 'binance-spot' }).EXECUTION_VENUES).toEqual(['binance-spot']);
    expect(isBinanceVenue('binance-spot')).toBe(true);
    expect(isBinanceVenue('hyperliquid')).toBe(false);
  });
});

describe('logger', () => {
  it('secrets never appear in logs', () => {
    const lines: string[] = [];
    const sink = new Writable({ write(chunk, _e, cb) { lines.push(String(chunk)); cb(); } });
    const cfg = loadConfig({ ...base, BINANCE_READ_KEY: 'readkey-AAAAAAAAAAAA', BINANCE_READ_SECRET: 'readsecret-BBBBBBBBBB' });
    registerSecrets(secretValues(cfg));
    const log = createLogger({ level: 'info' }, sink);
    log.info({ cfg, nested: { apiKey: 'zzz', deep: [{ token: 'ttt' }] }, url: '?signature=1&k=readkey-AAAAAAAAAAAA' }, 'calling with readsecret-BBBBBBBBBB');
    log.error(new Error('failed for readsecret-BBBBBBBBBB'));
    const out = lines.join('');
    for (const s of ['readkey-AAAAAAAAAAAA', 'readsecret-BBBBBBBBBB', 'zzz', 'ttt', 'x'.repeat(32)]) expect(out).not.toContain(s);
    expect(out).toContain('[REDACTED]');
  });
});
