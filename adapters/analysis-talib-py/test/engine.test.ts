import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TalibPyEngine, WorkerError } from '../src/index.ts';
import { loadAnalysisFixture, loadBars } from './helpers.ts';

const VERSION = 'analysis@1.0.0';
const bars = loadBars('BTCUSDT');
const req = (from: number, to: number) => ({ instrument: bars[0]!.instrument, tf: bars[0]!.tf, version: VERSION, bars: bars.slice(from, to) });

describe('analysis-talib-py against the committed fixtures', () => {
  let e: TalibPyEngine;
  beforeAll(() => {
    e = new TalibPyEngine();
  });
  afterAll(() => e.close());

  it('reports the pinned library versions, the same as in the fixture files', async () => {
    const v = await e.versions();
    expect(v['TA-Lib']).toBe('0.8.3');
    expect(v['ta-lib-python']).toBe('0.8.3.post1');
    expect(v).toEqual(loadAnalysisFixture('BTCUSDT').versions);
  });

  it('frames and patterns match the fixture steps; events carry Decimal prices', async () => {
    const fx = loadAnalysisFixture('BTCUSDT');
    const steps = [...fx.steps.filter((s) => s.kind === 'warmup'), ...fx.steps.filter((s) => s.kind === 'full').slice(-5)];
    for (const s of steps) {
      const r = await e.compute(req(s.start, s.end));
      expect(r.frame.closeTime).toBe(s.closeTime);
      expect(r.frame.values).toEqual(s.frame.values);
      expect(r.frame.structure).toBe(s.frame.structure);
      expect(r.frame.warm).toBe(s.frame.warm);
      expect(r.patterns).toEqual(s.patterns);
      expect(r.events.length).toBe(s.eventCount);
      for (const ev of r.events) {
        expect(ev.finalAt).toBe(s.closeTime);
        expect(ev.price.isFinite()).toBe(true);
      }
    }
  });

  it('rejects a bad request without killing the worker', async () => {
    await expect(e.compute({ ...req(0, 10), version: 'analysis@9.9.9' })).rejects.toThrow(/unsupported version/);
    expect(e.healthy).toBe(true);
    await expect(e.compute(req(0, 10))).resolves.toBeTruthy();
  });
});

describe('supervision', () => {
  it('killing the worker mid-request rejects it, restarts the worker and the next request succeeds', async () => {
    const downs: string[] = [];
    let ups = 0;
    const e = new TalibPyEngine({ onDown: (r) => downs.push(r), onUp: () => ups++, backoffMs: { initial: 50, max: 1000 } });
    try {
      await e.ping();
      expect(e.healthy).toBe(true);
      expect(ups).toBe(1);
      const pid = e.pid!;
      const p = e.compute(req(500, 1500));
      process.kill(pid, 'SIGKILL');
      await expect(p).rejects.toBeInstanceOf(WorkerError);
      expect(e.healthy).toBe(false);
      expect(downs.length).toBe(1);
      const r = await e.compute(req(500, 1500)); // queued until the restarted worker is up
      expect(r.frame.closeTime).toBe(bars[1499]!.closeTime);
      expect(e.healthy).toBe(true);
      expect(ups).toBe(2);
      expect(e.pid).not.toBe(pid);
    } finally {
      await e.close();
    }
  }, 60_000);

  it('a request over the timeout fails and the worker is restarted', async () => {
    // a fake worker that answers ping but never answers anything else
    const script = `process.stdin.setEncoding('utf8');let b='';process.stdin.on('data',c=>{b+=c;let i;while((i=b.indexOf('\\n'))>=0){const m=JSON.parse(b.slice(0,i));b=b.slice(i+1);if(m.op==='ping')process.stdout.write(JSON.stringify({id:m.id,ok:true,result:{pong:true}})+'\\n');}});`;
    let downs = 0;
    const e = new TalibPyEngine({ command: [process.execPath, '-e', script], timeoutMs: 300, backoffMs: { initial: 20, max: 100 }, onDown: () => downs++ });
    try {
      await e.ping();
      const pid = e.pid;
      await expect(e.compute(req(0, 10))).rejects.toThrow(/timed out after 300 ms/);
      expect(downs).toBe(1);
      await e.ping();
      expect(e.pid).not.toBe(pid);
    } finally {
      await e.close();
    }
  });

  it('a worker that writes a non-JSON line is restarted', async () => {
    const script = `process.stdin.setEncoding('utf8');process.stdin.on('data',c=>{for(const l of c.split('\\n').filter(Boolean)){const m=JSON.parse(l);if(m.op==='ping')process.stdout.write(JSON.stringify({id:m.id,ok:true,result:{}})+'\\n');else process.stdout.write('hello from a library\\n');}});`;
    let downs = 0;
    const e = new TalibPyEngine({ command: [process.execPath, '-e', script], backoffMs: { initial: 20, max: 100 }, onDown: () => downs++ });
    try {
      await e.ping();
      await expect(e.compute(req(0, 10))).rejects.toBeInstanceOf(WorkerError);
      expect(downs).toBe(1);
    } finally {
      await e.close();
    }
  });

  it('requests fail instead of hanging when the worker cannot start', async () => {
    const e = new TalibPyEngine({ command: ['/nonexistent/worker'], startTimeoutMs: 200, timeoutMs: 100, backoffMs: { initial: 20, max: 50 } });
    try {
      expect(e.healthy).toBe(false);
      await expect(e.compute(req(0, 10))).rejects.toThrow(/down/);
    } finally {
      await e.close();
    }
  });
});
