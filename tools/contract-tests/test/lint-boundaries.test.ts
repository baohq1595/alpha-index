import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: new URL('../../..', import.meta.url).pathname });
async function errors(filePath: string, code: string): Promise<string[]> {
  const [r] = await eslint.lintText(code, { filePath });
  return (r?.messages ?? []).filter((m) => m.severity === 2).map((m) => m.message);
}

describe('import boundaries (WP-01, WP-38)', () => {
  it('an import from llm to broker fails lint', async () => {
    const e = await errors('packages/llm/src/leak.ts', "import { TradeBroker } from '@alpha/broker';\nexport const x = TradeBroker;\n");
    expect(e.join('\n')).toMatch(/no import path to the broker/);
  });
  it('an SDK import outside its adapter fails lint', async () => {
    expect((await errors('packages/risk/src/leak.ts', "import ccxt from 'ccxt';\nexport const x = ccxt;\n")).join('\n')).toMatch(/SDKs stay inside adapters/);
    expect((await errors('apps/server/src/leak.ts', "import { Bot } from 'grammy';\nexport const x = Bot;\n")).join('\n')).toMatch(/SDKs stay inside adapters/);
  });
  it('a venue name literal in core code fails lint', async () => {
    expect((await errors('packages/snapshot/src/leak.ts', "export const v = 'binance-usdm';\n")).join('\n')).toMatch(/Venue\/provider names/);
  });
  it('a packages/ import of an adapter fails lint', async () => {
    expect((await errors('packages/broker/src/leak.ts', "import { x } from '@alpha/adapter-venue-binance';\nexport const y = x;\n")).join('\n')).toMatch(/never adapters/);
  });
  it('a decision query on drawn_at fails lint', async () => {
    expect((await errors('packages/snapshot/src/leak.ts', "export const q = 'SELECT * FROM structure_events WHERE drawn_at <= ?';\n")).join('\n')).toMatch(/final_at/);
  });
  it('the same SDK import inside its adapter passes', async () => {
    expect(await errors('adapters/venue-binance/src/ok.ts', "import WebSocket from 'ws';\nexport const x = WebSocket;\n")).toEqual([]);
  });
});
