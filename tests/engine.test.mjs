import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEngine } from '../web/engine.js';
import { parseCSV, coins, demoQuotes, intervals } from '../web/data.js';

const bytes = await readFile(new URL('../web/engine.wasm', import.meta.url));
const engine = await createEngine(bytes);
const header = 'time,open,high,low,close,volume\n';

test('the browser engine is a freestanding Blood WebAssembly module', () => {
  const module = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const names = WebAssembly.Module.exports(module).map(e => e.name);
  for (const name of ['candles', 'demo', 'frame', 'studies', 'summary']) assert.ok(names.includes('bc_' + name));
});

test('CSV validation and interval aggregation share the Blood boundary', () => {
  const { rows, shortest } = parseCSV(engine, header + '300,1,5,1,3,2\n600,3,6,2,5,8\n');
  assert.equal(shortest, 300);
  assert.deepEqual([...engine.candles(rows, 15)], [0,1,6,1,5,10]);
  assert.deepEqual([...engine.summary(rows)], [1,6,1,5,10,400]);
});

test('reject missing prices, non-numeric fields, duplicates and impossible OHLC', () => {
  for (const row of ['60,,4,2,2,0', '60,2,4,2,2,-1', '60,2,2,3,1,1',
    '60,2,4,1,NaN,0', '60,2,4,1,2,=1', '60,2,1e500,1,2,0', '0,2,4,1,2,0']) {
    assert.throws(() => parseCSV(engine, header + '0,2,4,2,2,0\n' + row), /row 2/);
  }
});

test('watchlist and last candle agree across all intervals and memory growth', () => {
  const book = demoQuotes(engine);
  const rows = engine.demo(coins[0]);
  for (const minutes of intervals.keys()) {
    const bars = engine.candles(rows, minutes);
    assert.equal(bars.at(-2), book.BTC.stats[3]);
    const lines = engine.studies(bars, { ema: 20, sma: 50, rsi: 14, bands: 20, vwap: true });
    assert.equal(lines.length, bars.length);
    assert.ok(Number.isNaN(lines[0]));
    assert.ok(lines.at(-4) >= 0 && lines.at(-4) <= 100);
    assert.ok(lines.at(-3) <= lines.at(-2));
    const frame = engine.frame(bars, lines, 37, 6);
    assert.equal(frame.length, 4 + 37 * 12);
    assert.ok(frame[1] > frame[0] && frame[2] > 0 && frame[3] > 0);
    for (let i = 4; i < frame.length; i += 12) {
      assert.ok(frame[i + 2] <= frame[i + 3]);
      assert.ok(frame[i + 5] > 0 && frame[i + 5] <= 1);
    }
  }
  assert.equal(book.BTC.stats[3], coins[0].price);
});

test('warming an indicator does not fill its past values', () => {
  const rows = engine.candles(engine.demo(coins[1], 12 * 60), 60);
  const lines = engine.studies(rows, { ema: 5, sma: 20, rsi: 14, bands: 0, vwap: false });
  for (let i = 0; i < 60; i++) {
    assert.equal(Number.isFinite(lines[6*i]), i >= 4);
    assert.equal(Number.isFinite(lines[6*i+1]), i >= 19);
    assert.equal(Number.isFinite(lines[6*i+2]), i >= 14);
    assert.ok(Number.isNaN(lines[6*i+3]) && Number.isNaN(lines[6*i+5]));
  }
});
