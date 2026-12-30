import { krakenStep } from './intervals.js';

export const coins = [
  // Symbol, name, synthetic last, demo seed, precision, ticker response key.
  ['BTC', 'Bitcoin', 68432.15, 234, 2, 'XXBTZUSD'],
  ['ETH', 'Ethereum', 3542.87, 8, 2, 'XETHZUSD'],
  ['SOL', 'Solana', 148.63, 13, 2],
  ['XRP', 'XRP', 0.6218, 5, 4, 'XXRPZUSD'],
  ['DOGE', 'Dogecoin', 0.1486, 15, 5, 'XDGUSD'],
  ['ADA', 'Cardano', 0.4532, 7, 4],
  ['AVAX', 'Avalanche', 36.74, 16, 2],
  ['LINK', 'Chainlink', 16.38, 4, 2],
  ['DOT', 'Polkadot', 6.82, 27, 3],
  ['LTC', 'Litecoin', 83.14, 31, 2, 'XLTCZUSD'],
  ['BCH', 'Bitcoin Cash', 429.75, 35, 2],
  ['UNI', 'Uniswap', 10.22, 33, 3]
].map(([id, name, price, seed, digits, key]) =>
  ({ id, name, price, seed, digits, key: key || id + 'USD', pair: id + 'USD' }));

export const intervals = new Map([[5, '5m'], [15, '15m'], [60, '1h'], [240, '4h'], [1440, '1D'], [10080, '1W']]);

export function demoQuotes(engine) {
  return Object.fromEntries(coins.map(coin => {
    const rows = engine.demo(coin, 288);
    const line = engine.candles(rows, 30).filter((_, i) => i % 6 === 4);
    return [coin.id, { stats: engine.summary(rows), line }];
  }));
}

async function kraken(path) {
  const response = await fetch('https://api.kraken.com/0/public/' + path, {
    signal: AbortSignal.timeout(12000), cache: 'no-store', credentials: 'omit'
  });
  if (!response.ok) throw new Error('Kraken returned HTTP ' + response.status);
  const { result, error } = await response.json();
  if (error?.length || !result) throw new Error(error?.[0] || 'Kraken returned no data.');
  return result;
}

export async function periodFor(engine, coin, minutes) {
  const step=krakenStep(minutes);
  const history = await kraken(`OHLC?pair=${coin.pair}&interval=${step}`);
  const bars = Object.values(history).find(Array.isArray);
  if (!bars?.length) throw new Error('No candles returned.');
  const base = engine.candles(Float64Array.from(
    bars.flatMap(([time, o, h, l, c, , volume]) => [time, o, h, l, c, volume])), 0);
  return {base,step,rows:aggregatePeriod(engine,base,step,minutes)};
}

export function aggregatePeriod(engine,base,step,minutes) {
  if (step===minutes) return base;
  const rows=engine.candles(base,minutes);
  // The first bucket may predate Kraken's available history.
  return rows.length>6 && rows[0]<base[0] ? rows.subarray(6) : rows;
}

export async function historyFor(engine,coin,minutes) {
  return (await periodFor(engine,coin,minutes)).rows;
}

export async function quotesFor(engine) {
  const tickers = await kraken('Ticker?pair=' + coins.map(c => c.pair).join(','));
  const quotes = {};
  for (const c of coins) {
    const t = tickers[c.key];
    if (!t) continue;
    const stats = engine.summary(Float64Array.of(0, t.o, t.h[0], t.l[0], t.c[0], t.v[0]));
    if (stats.every(Number.isFinite)) quotes[c.id] = { stats };
  }
  return quotes;
}

export async function market(engine, coin, minutes) {
  const [period,quotes] = await Promise.all([periodFor(engine,coin,minutes), quotesFor(engine)]);
  if (!quotes[coin.id]) throw new Error('No quote returned.');
  return { ...period, quotes };
}

// A narrow, unquoted OHLCV dialect. Reject missing values before Number("") can become 0.
export function parseCSV(engine, text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const fields = header.toLowerCase().split(',').map(s => s.trim()).join(',');
  if (fields !== 'time,open,high,low,close,volume') {
    throw new Error('Use the header time,open,high,low,close,volume');
  }
  if (lines.length < 2 || lines.length > 250000) throw new Error('Load 2 to 250,000 rows.');
  const values = new Float64Array(lines.length * 6);
  const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
  lines.forEach((line, i) => {
    const parts = line.split(',').map(value => value.trim());
    if (parts.length !== 6 || !parts.every(x => numeric.test(x))) {
      throw new Error('Expected six numbers at data row ' + (i + 1) + '.');
    }
    values.set(parts.map(Number), i * 6);
  });
  const rows = engine.candles(values, 0);
  let shortest = Infinity;
  for (let i = 6; i < rows.length; i += 6) shortest = Math.min(shortest, rows[i] - rows[i - 6]);
  const digits = Math.min(10, Math.max(2, 4 - Math.floor(Math.log10(rows.at(-2)))));
  const coin = { id: 'CSV', pair: 'CSV', name: 'Imported data', digits };
  return { rows, coin, shortest };
}
