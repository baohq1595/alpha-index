import { describe, expect, it } from 'vitest';
import { D } from '@alpha/core';
import { DEFAULT_RISK_CONFIG } from '@alpha/db';
import { checkDraft, chooseLeverage, REJECT_CODES, validateRiskConfig, type RejectCode, type RiskResult } from '../src/index.ts';
import { ALT, input, SPOT_BTC } from './helpers.ts';

const codes = (r: RiskResult) => (r.verdict === 'rejected' ? r.rejections.map((x) => x.code) : []);

describe('checkDraft', () => {
  it('sizes a clean BTC long, checked by hand', () => {
    const r = checkDraft(input());
    if (r.verdict !== 'ok') throw new Error(JSON.stringify(r.rejections));
    const c = r.card;
    // 0.5% of 10,000 = 50 at risk over a 3,000 stop → 0.01666 BTC, floored to the 0.001 step
    expect(c.riskPct).toBe(0.5);
    expect(c.multipliers).toEqual([]);
    expect(c.qty.toString()).toBe('0.016');
    expect(c.notional.toString()).toBe('1600');
    expect(c.riskAmount.toString()).toBe('48');
    expect(c.stopDistPct).toBeCloseTo(3, 12);
    // fees 2 × 5 bps + slippage 2 × 7 bps + funding 1 bp × 72 h / 8 h = 33 bps of notional, over a 3% stop
    expect(c.expCostR).toBeCloseTo(0.0033 / 0.03, 12);
    expect(c.heatPct).toBeCloseTo(0.48, 12);
    // 1,600 notional fits 10,000 free margin at 1x; liquidation ≈ 1 − 0.4% away
    expect(c.leverage).toBe(1);
    expect(c.liqDistPct).toBeCloseTo(99.6, 12);
    expect(c.riskConfigVersion).toBe(1);
  });

  it('applies the multipliers from the design table and caps base risk at 1%', () => {
    const one = (o: Parameters<typeof input>[0]) => {
      const r = checkDraft(input(o));
      return r.verdict === 'ok' ? r.card.riskPct : r.partial.riskPct;
    };
    expect(one({ market: { inPerpCore: false } })).toBe(0.25);
    expect(one({ market: { isAlpha: true } })).toBe(0.25);
    expect(one({ draft: { broker: 'live', family: { id: 'trend', versionId: 'trend@1.0.0', status: 'live_half', volMultiplier: false } } })).toBe(0.25);
    expect(one({ account: { equity: D(9_500), peakEquity: D(10_000) } })).toBe(0.25); // exactly −5%
    expect(one({ account: { equity: D(9_501), peakEquity: D(10_000) } })).toBe(0.5);
    // trend opts in to the volatility multiplier: min(1, 25% / 50%)
    expect(one({ draft: { family: { id: 'trend', versionId: 'trend@1.0.0', status: 'paper', volMultiplier: true } } })).toBe(0.25);
    expect(one({ draft: { family: { id: 'trend', versionId: 'trend@1.0.0', status: 'paper', volMultiplier: true } }, market: { realisedVol90dPct: 20 } })).toBe(0.5);
    // all at once multiply
    expect(one({ market: { inPerpCore: false }, account: { equity: D(9_000), peakEquity: D(10_000) } })).toBe(0.125);
    expect(one({ config: { baseRiskPct: 3 } })).toBe(1);
  });

  // one draft per code, each failing for exactly the reason named
  const noAttn = { chase: null, unshortable: null, depth2PctUsd: null, depth2MaxShare: 0.05, squeezeFunding8h: -0.001, shortStopMin: null };
  const cases: Array<[RejectCode, Parameters<typeof input>[0]]> = [
    ['STATE_HALTED', { account: { state: 'HALTED' } }],
    ['STATE_REDUCING', { account: { state: 'REDUCING' } }],
    ['FAMILY_STATUS', { draft: { family: { id: 'trend', versionId: 'trend@1.0.0', status: 'research', volMultiplier: false } } }],
    ['EVENT_LISTING_AGE', { market: { listingAgeDays: 12 } }],
    ['EVENT_DELIST_NOTICE', { market: { delistNotice: true } }],
    ['EVENT_UNLOCK', { market: { unlockPct30d: 2.5 } }],
    ['STALE_FEED', { market: { staleFeeds: ['book'] } }],
    ['POSITION_OPEN', { account: { open: [{ instrument: 'binance-usdm:BTCUSDT', side: 'short', riskAmount: D(10), beta60d: 1 }] } }],
    // the limit counts every open position, either side, on any instrument
    ['MAX_OPEN_TRADES', { config: { maxOpenTrades: 1 }, account: { open: [{ instrument: 'binance-usdm:ETHUSDT', side: 'short', riskAmount: D(10), beta60d: 1 }] } }],
    ['STOP_WRONG_SIDE', { draft: { stop: D(101_000) } }],
    ['STOP_TOO_CLOSE', { draft: { stop: D(99_800) } }],
    ['TOO_MANY_TARGETS', { draft: { targets: [D(103_000), D(106_000), D(109_000)] } }],
    ['VOL_UNKNOWN', { draft: { family: { id: 'trend', versionId: 'trend@1.0.0', status: 'paper', volMultiplier: true } }, market: { realisedVol90dPct: null } }],
    ['CROWDING_BRAKE', { market: { crowded: true } }],
    ['COST_TOO_HIGH', { draft: { stop: D(99_500) } }],
    ['SIZE_ZERO', { account: { equity: D(1), peakEquity: D(1), availableMargin: D(1) } }],
    ['SIZE_BELOW_MIN_NOTIONAL', { draft: { instrument: ALT, entry: D(1), stop: D('0.95') }, account: { equity: D(10), peakEquity: D(10), availableMargin: D(10) }, market: { listingAgeDays: 900 } }],
    ['LIQ_NO_BOOK', { market: { depth1Pct: null } }],
    ['LIQ_BOOK_SHARE', { market: { depth1Pct: { bids: D(1e9), asks: D(10_000) } } }],
    ['RISK_HEAT_CAP', { account: { open: [{ instrument: 'binance-usdm:ETHUSDT', side: 'long', riskAmount: D(280), beta60d: 0.8 }] } }],
    ['LEV_NO_BRACKET', { market: { brackets: [] } }],
    ['LEV_CAP', { account: { availableMargin: D(100) } }],
    ['LEV_LIQ_TOO_CLOSE', { draft: { stop: D(70_000) }, account: { availableMargin: D(60) } }],
    ['LOSS_LIMIT_DAILY', { account: { lossTodayR: 3 } }],
    ['LOSS_LIMIT_WEEKLY', { account: { lossWeekR: 6.2 } }],
    ['FAMILY_VENUE_GATE', { draft: { broker: 'live', family: { id: 'trend', versionId: 'trend@1.0.0', status: 'live', volMultiplier: false, venueGatePass: false } } }],
    ['TURNOVER_CAP', { draft: { broker: 'live', family: { id: 'trend', versionId: 'trend@1.0.0', status: 'live', volMultiplier: false } }, account: { newLiveEntriesToday: 6 } }],
    ['ACCOUNT_MODE', { draft: { broker: 'live', family: { id: 'trend', versionId: 'trend@1.0.0', status: 'live', volMultiplier: false } }, account: { mode: { margin: 'cross', positionMode: 'one_way', multiAssets: false } } }],
    ['CLOCK_SKEW', { account: { clockSkew: 'local clock is 812 ms behind v1 server time (limit 500 ms)' } }],
    ['ATTN_CHASE', { market: { attention: { ...noAttn, chase: { label: 'Blow-off', eventId: 'att_1', until: Date.UTC(2026, 11, 2) } } } }],
    ['ATTN_UNSHORTABLE', { market: { attention: { ...noAttn, unshortable: { eventId: 'att_1', until: Date.UTC(2026, 11, 2) } } } }],
    ['ATTN_DEPTH_CAP', { market: { attention: { ...noAttn, depth2PctUsd: 10_000 } } }],
    ['ATTN_SQUEEZE', { draft: { side: 'short', stop: D(103_000), medianHoldHours: 8 }, market: { fundingRate8h: -0.0015, attention: noAttn } }],
    ['ATTN_SHORT_STOP', { draft: { side: 'short', stop: D(103_000) }, market: { attention: { ...noAttn, shortStopMin: D(105_000) } } }],
    ['SPOT_LONG_ONLY', { draft: { instrument: SPOT_BTC, side: 'short', stop: D(103_000) }, market: { fundingRate8h: 0 } }],
    ['SPOT_CASH', { draft: { instrument: SPOT_BTC }, account: { availableMargin: D(1_000) } }],
  ];
  it.each(cases)('rejects with %s', (code, o) => {
    const r = checkDraft(input(o));
    expect(r.verdict).toBe('rejected');
    expect(codes(r)).toEqual([code]);
    if (r.verdict === 'rejected') expect(r.rejections[0]!.detail.length).toBeGreaterThan(5);
  });
  it('has a case for every code', () => {
    expect(new Set(cases.map((c) => c[0]))).toEqual(new Set(REJECT_CODES));
  });

  it('spot (WP-34): a long is sized with no leverage and paid in full; a short is refused', () => {
    const r = checkDraft(input({ draft: { instrument: SPOT_BTC }, market: { fundingRate8h: 0 } }));
    if (r.verdict !== 'ok') throw new Error(JSON.stringify(r.rejections));
    expect([r.card.leverage, r.card.liqDistPct, r.card.qty.toFixed()]).toEqual([null, null, '0.01666']);
    // free cash just covers the notional (0.01666 × 100,000 = 1,666): accepted; a dollar less is not
    expect(checkDraft(input({ draft: { instrument: SPOT_BTC }, account: { availableMargin: D(1_666) } })).verdict).toBe('ok');
    expect(codes(checkDraft(input({ draft: { instrument: SPOT_BTC }, account: { availableMargin: D(1_665) } })))).toEqual(['SPOT_CASH']);
  });

  it('lets the owner draft a card on a family whatever its status', () => {
    const fam = { id: 'trend', versionId: 'trend@1.0.0', status: 'research' as const, volMultiplier: false };
    expect(codes(checkDraft(input({ draft: { family: fam } })))).toEqual(['FAMILY_STATUS']);
    expect(checkDraft(input({ draft: { family: fam, draftedBy: 'owner' } })).verdict).toBe('ok');
  });

  it('collects every failure, and skips the size checks once the stop is bad', () => {
    const r = checkDraft(input({ account: { state: 'REDUCING', lossTodayR: 4 }, market: { delistNotice: true }, draft: { stop: D(100_500) } }));
    expect(codes(r)).toEqual(['STATE_REDUCING', 'EVENT_DELIST_NOTICE', 'STOP_WRONG_SIDE', 'LOSS_LIMIT_DAILY']);
    if (r.verdict === 'rejected') expect(r.partial.qty).toBeUndefined();
  });

  it('treats shorts by their own rules: no listing-age, unlock or crowding block; funding paid by longs is a credit', () => {
    const r = checkDraft(input({ draft: { side: 'short', stop: D(103_000) }, market: { listingAgeDays: 3, unlockPct30d: 5, crowded: true, fundingRate8h: 0.001 } }));
    if (r.verdict !== 'ok') throw new Error(JSON.stringify(r.rejections));
    expect(r.card.expCostR).toBeCloseTo(0.0024 / 0.03, 12); // fees and slippage only: the funding credit is not counted on
  });

  it('weights heat by beta floored at 1, an unknown beta at 1.5, and never nets opposite sides', () => {
    const open = [
      { instrument: 'a', side: 'long' as const, riskAmount: D(50), beta60d: 2 }, // counts 100
      { instrument: 'b', side: 'long' as const, riskAmount: D(50), beta60d: 0.3 }, // counts 50
      { instrument: 'c', side: 'long' as const, riskAmount: D(20), beta60d: null }, // counts 30
      { instrument: 'd', side: 'short' as const, riskAmount: D(200), beta60d: 1 }, // other side: ignored, not netted
    ];
    const r = checkDraft(input({ account: { open } }));
    if (r.verdict !== 'ok') throw new Error(JSON.stringify(r.rejections));
    expect(r.card.heatPct).toBeCloseTo((100 + 50 + 30 + 48) / 100, 12);
  });

  it('caps leverage at 10x on majors and 5x on alts', () => {
    const alt = (margin: number) => checkDraft(input({ draft: { instrument: ALT, entry: D(150), stop: D(145) }, account: { availableMargin: D(margin) } }));
    // 0.5% of 10,000 over a 5 stop = 10 SOL = 1,500 notional
    const ok = alt(300);
    expect(ok.verdict === 'ok' && ok.card.leverage).toBe(5);
    expect(codes(alt(299))).toEqual(['LEV_CAP']);
    const btc = checkDraft(input({ account: { availableMargin: D(160) } }));
    expect(btc.verdict === 'ok' && btc.card.leverage).toBe(10);
  });

  it('picks the bracket by notional and the lowest leverage the free margin allows', () => {
    const brackets = [{ notionalCap: 1_000, maxLeverage: 20, mmr: 0.01 }, { notionalCap: 5_000, maxLeverage: 10, mmr: 0.025 }];
    expect(chooseLeverage(800, 1_000, 0.02, 10, brackets, 2)).toEqual({ leverage: 1, liqDistFrac: 0.99, mmr: 0.01 });
    expect(chooseLeverage(3_000, 1_000, 0.02, 10, brackets, 2)).toMatchObject({ leverage: 3, mmr: 0.025 });
    expect(chooseLeverage(3_000, 1_000, 0.2, 10, brackets, 2)).toMatchObject({ error: 'LEV_LIQ_TOO_CLOSE' }); // 1/3 − 2.5% < 40%
    expect(chooseLeverage(6_000, 1_000, 0.02, 10, brackets, 2)).toMatchObject({ error: 'LEV_NO_BRACKET' });
    expect(chooseLeverage(3_000, 0, 0.02, 10, brackets, 2)).toMatchObject({ error: 'LEV_CAP' });
  });

  it('Hyperliquid stop-fill gap (WP-46): the worst-case loss adds 10% past the trigger and the size shrinks to fit it', () => {
    // a 3,000 stop at 97,000 may fill 9,700 further: worst 12,700 per BTC, 4.233× the planned R
    const r = checkDraft(input({ market: { stopFillGapPct: 10 } }));
    if (r.verdict !== 'ok') throw new Error(JSON.stringify(r.rejections));
    const c = r.card;
    // 0.5% planned risk would lose 2.117% at the worst fill, over the 2% cap: risk scales by 2 / 2.117
    expect(c.multipliers.map((x) => x.name)).toEqual(['stop_gap']);
    expect(c.riskPct).toBeCloseTo(0.5 * (2 / (0.5 * (12_700 / 3_000))), 12);
    expect(c.qty.toString()).toBe('0.015');
    expect(c.riskAmount.toString()).toBe('45'); // the planned R is still |entry − stop|
    expect(c.worstLossAmount.toString()).toBe('190.5'); // 0.015 × 12,700: 1.905% of equity, inside the 2% cap
    // without the gap, the worst case is the planned R
    const plain = checkDraft(input());
    expect(plain.verdict === 'ok' && plain.card.worstLossAmount.toString()).toBe('48');
    // a wide stop needs no cut: 10% stop, worst (10,000 + 9,000) / 10,000 = 1.9 × 0.5% = 0.95%
    const wide = checkDraft(input({ draft: { stop: D(90_000) }, market: { stopFillGapPct: 10 } }));
    expect(wide.verdict === 'ok' && wide.card.multipliers).toEqual([]);
  });

  it('Hyperliquid stop-fill gap (WP-46): liquidation must sit beyond the stop\'s worst fill', () => {
    const brackets = [{ notionalCap: 1_000, maxLeverage: 20, mmr: 0.01 }, { notionalCap: 5_000, maxLeverage: 10, mmr: 0.025 }];
    // 3x: liquidation 1/3 − 2.5% ≈ 30.8% away; 2 × a 2% stop needs 4%, a worst fill at 40% needs more
    expect(chooseLeverage(3_000, 1_000, 0.02, 10, brackets, 2, 0.3)).toMatchObject({ leverage: 3 });
    expect(chooseLeverage(3_000, 1_000, 0.02, 10, brackets, 2, 0.4)).toMatchObject({ error: 'LEV_LIQ_TOO_CLOSE' });
    // the check: 10x margin needs liquidation beyond the 12.7% worst fill, which 10x (≈ 9.6%) is not
    const r = checkDraft(input({ market: { stopFillGapPct: 10 }, account: { availableMargin: D(150) } }));
    expect(codes(r)).toContain('LEV_LIQ_TOO_CLOSE');
    expect(codes(checkDraft(input({ account: { availableMargin: D(150) } })))).not.toContain('LEV_LIQ_TOO_CLOSE');
  });

  it('live on a gated venue (Hyperliquid) needs the family\'s own ledger row on that venue to pass (WP-46)', () => {
    const fam = (venueGatePass?: boolean) => ({ id: 'trend', versionId: 'trend@1.0.0', status: 'live' as const, volMultiplier: false, ...(venueGatePass === undefined ? {} : { venueGatePass }) });
    expect(codes(checkDraft(input({ draft: { broker: 'live', family: fam(false) } })))).toEqual(['FAMILY_VENUE_GATE']);
    expect(checkDraft(input({ draft: { broker: 'live', family: fam(true) } })).verdict).toBe('ok');
    expect(checkDraft(input({ draft: { broker: 'live', family: fam() } })).verdict).toBe('ok'); // no such rule on this venue
    // paper trades are how the row gets its trades; an owner-drafted card is the owner's call
    expect(checkDraft(input({ draft: { broker: 'paper', family: { ...fam(false), status: 'paper' } } })).verdict).toBe('ok');
    expect(checkDraft(input({ draft: { broker: 'live', draftedBy: 'owner', family: fam(false) } })).verdict).toBe('ok');
  });

  it('only checks account mode and turnover on the live broker, and spot has no leverage', () => {
    const paper = checkDraft(input({ account: { mode: null, newLiveEntriesToday: 50 } }));
    expect(paper.verdict).toBe('ok');
    const spot = checkDraft(input({ draft: { instrument: { ...ALT, market: 'spot' }, entry: D(150), stop: D(145) }, market: { brackets: [] } }));
    expect(spot.verdict === 'ok' && spot.card.leverage).toBeNull();
  });
});

describe('risk_config', () => {
  it('accepts the defaults and refuses inconsistent or unknown keys', () => {
    expect(validateRiskConfig(DEFAULT_RISK_CONFIG)).toEqual(DEFAULT_RISK_CONFIG);
    expect(() => validateRiskConfig({ ...DEFAULT_RISK_CONFIG, baseRiskPct: 0.8, maxRiskPct: 0.6 })).toThrow(/baseRiskPct/);
    expect(() => validateRiskConfig({ ...DEFAULT_RISK_CONFIG, maxRiskPct: 2, baseRiskPct: 2 })).toThrow(/hard cap/);
    expect(() => validateRiskConfig({ ...DEFAULT_RISK_CONFIG, venueMult: 1.5 })).toThrow(/venueMult/);
    expect(() => validateRiskConfig({ ...DEFAULT_RISK_CONFIG, typo: 1 })).toThrow();
    // maxOpenTrades: null (the default) is no limit; a limit is a whole number of at least 1
    expect(validateRiskConfig({ ...DEFAULT_RISK_CONFIG, maxOpenTrades: 10 }).maxOpenTrades).toBe(10);
    expect(() => validateRiskConfig({ ...DEFAULT_RISK_CONFIG, maxOpenTrades: 0 })).toThrow(/maxOpenTrades/);
    expect(() => validateRiskConfig({ ...DEFAULT_RISK_CONFIG, maxOpenTrades: 2.5 })).toThrow(/maxOpenTrades/);
  });

  it('maxOpenTrades: below the limit passes, at the limit refuses', () => {
    const open = (n: number) => Array.from({ length: n }, (_, i) => ({ instrument: `binance-usdm:C${i}USDT`, side: 'short' as const, riskAmount: D(1), beta60d: 1 }));
    expect(checkDraft(input({ config: { maxOpenTrades: 3 }, account: { open: open(2) } })).verdict).toBe('ok');
    expect(codes(checkDraft(input({ config: { maxOpenTrades: 3 }, account: { open: open(3) } })))).toEqual(['MAX_OPEN_TRADES']);
    expect(checkDraft(input({ account: { open: open(30) } })).verdict).toBe('ok'); // default: no limit
  });
});
