import { intervalName, validInterval } from './intervals.js';
// The stable numeric codes and plot order correspond to engine/indicator.blood.
const blue = '#659cff', amber = '#f5ab46', teal = '#24c6a1', red = '#ff6076', violet = '#b28afa', cyan = '#65cbd8';
const sources = ['Close', 'Open', 'High', 'Low', 'HL2', 'HLC3', 'OHLC4'];
const num = (key, label, value, min = 2, max = 500, step = 1) => ({ key, label, value, min, max, step });
const choice = (key, label, value, options, first = 1) => ({ key, label, value, options, first });
const src = (value = 0) => choice('source', 'Source', value, sources, 0);
const length = (value, label = 'Length') => num('n', label, value);
const second = (value, label) => num('b', label, value, 1);
const third = (value, label) => num('c', label, value, 1);
const mult = (value, label = 'Multiplier') => num('factor', label, value, .1, 100, .1);
const line = (name, color, shape = 'line') => ({ name, color, shape });
const pair = (first, second) => [line(first, teal), line(second, red)];
const hist = (name = 'Histogram') => line(name, teal, 'histogram');
const channel = [line('Basis', amber), line('Upper', blue), line('Lower', blue)];
const fastSlow = (fast, slow) => [length(fast, 'Fast length'), second(slow, 'Slow length')];
const divergence = [...fastSlow(12, 26), third(9, 'Signal length'), choice('d', 'Oscillator average', 1, ['EMA','SMA']),
  choice('extra', 'Signal average', 1, ['EMA','SMA']), src()];
const macdPlots = [line('Oscillator', blue), line('Signal', amber), hist()];
const bb = [length(20), mult(2, 'Standard deviations'), choice('b','Basis',1,['SMA','EMA','RMA','WMA','VWMA']), src()];
const atr = [length(14),choice('b','Smoothing',1,['RMA','SMA','EMA','WMA'])];
const bounded = { domain: [0, 100], levels: [20, 80] };
const zero = { levels: [0] };
const volSMA = [length(20, 'Average length')];
const T = 'Trend', A = 'Moving averages', M = 'Momentum', V = 'Volatility', F = 'Volume';
function study(code, short, name, group, fields, plots, options = {}) {
  const pane = options.pane ?? (code >= 21 && code !== 46);
  return {
    code, short, name, group, fields, pane,
    plots: plots || [line(short, pane ? violet : blue)], ...options
  };
}

export const catalog = [
  study(1, 'SMA', 'Simple Moving Average', A, [length(50), src()]),
  study(2, 'EMA', 'Exponential Moving Average', A, [length(20), src()], [line('EMA', amber)]),
  study(3, 'WMA', 'Weighted Moving Average', A, [length(20), src()], [line('WMA', cyan)]),
  study(4, 'RMA', 'Wilder’s Moving Average', A, [length(14), src()], [line('RMA', violet)], { aliases: 'SMMA smoothed' }),
  study(5, 'HMA', 'Hull Moving Average', A, [length(16), src()], [line('HMA', teal)]),
  study(6, 'VWMA', 'Volume Weighted Moving Average', A, [length(20), src()]),
  study(7, 'DEMA', 'Double Exponential Moving Average', A, [length(20), src()], [line('DEMA', red)]),
  study(8, 'TEMA', 'Triple Exponential Moving Average', A, [length(20), src()], [line('TEMA', violet)]),
  study(9, 'KAMA', 'Kaufman Adaptive Moving Average', A,
    [length(10, 'Efficiency length'), second(2, 'Fast length'), third(30, 'Slow length'), src()], null, { order: ['b','c'] }),
  study(10, 'ALMA', 'Arnaud Legoux Moving Average', A,
    [length(9), num('factor', 'Offset', .85, 0, 1, .01), num('extra', 'Sigma', 6, .1, 30, .1), src()]),
  study(11, 'LSMA', 'Least Squares Moving Average', A, [length(25), src()], null, { aliases: 'linear regression linreg' }),
  study(12, 'VWAP', 'Volume Weighted Average Price', F,
    [choice('b', 'Anchor', 1, ['Day · UTC', 'Week · Monday UTC', 'All loaded bars']), src(5)], [line('VWAP', '#eb83ce')]),
  study(13, 'BB', 'Bollinger Bands', V, bb, channel, { fill: [1,2] }),
  study(14, 'KC', 'Keltner Channels', V, [length(20, 'EMA length'), second(10, 'ATR length'), mult(2), src()], channel, { fill: [1,2] }),
  study(15, 'DC', 'Donchian Channels', V, [length(20)], channel, { fill: [1,2] }),
  study(16, 'ENV', 'Moving Average Envelopes', T,
    [length(20), mult(2.5, 'Distance (%)'), choice('b', 'Basis', 1, ['SMA','EMA']), src()], channel, { fill: [1,2] }),
  study(17, 'ST', 'Supertrend', T, [length(10, 'ATR length'), mult(3)], pair('Up trend','Down trend')),
  study(18, 'PSAR', 'Parabolic SAR', T,
    [num('factor','Acceleration step',.02,.001,1,.001), num('extra','Maximum',.2,.001,1,.001)],
    [line('SAR',blue,'dots')], { order: ['factor','extra'] }),
  study(19, 'Ichimoku', 'Ichimoku Cloud', T,
    [length(9,'Conversion length'), second(26,'Base length'), third(52,'Span B length'), num('d','Displacement',26,1,200)],
    [line('Conversion',blue), line('Base',red), line('Span A',teal), line('Span B','#df6e77'), line('Lagging',amber)],
    { aliases: 'kumo tenkan kijun chikou', fill: [2,3] }),
  study(20, 'CE', 'Chandelier Exit', T, [length(22, 'Lookback'), second(22, 'ATR length'), mult(3)], pair('Long stop','Short stop')),
  study(21, 'RSI', 'Relative Strength Index', M, [length(14), src()], null, { domain: [0,100], levels: [30,70] }),
  study(22, 'Stoch', 'Stochastic Oscillator', M, [length(14, '%K length'), second(3, '%K smoothing'), third(3, '%D smoothing')],
    [line('%K',blue), line('%D',amber)], bounded),
  study(23, 'Stoch RSI', 'Stochastic RSI', M, [length(14,'RSI length'), second(14,'Stochastic length'), third(3,'%K smoothing'),
    num('d','%D smoothing',3,1), src()], [line('%K',blue),line('%D',amber)], { ...bounded, aliases: 'stochrsi' }),
  study(24, 'MACD', 'Moving Average Convergence Divergence', M, divergence, macdPlots, { ...zero, order: ['n','b'] }),
  study(25, 'CCI', 'Commodity Channel Index', M, [length(20), num('factor','Scale constant',.015,.001,1,.001), src(5)], null, { levels: [-100,100] }),
  study(26, 'W%R', 'Williams %R', M, [length(14)], null, { domain: [-100,0], levels: [-80,-20], aliases: 'willr' }),
  study(27, 'ROC', 'Rate of Change', M, [length(12), src()], null, zero),
  study(28, 'MOM', 'Momentum', M, [length(10), src()], null, zero),
  study(29, 'CMO', 'Chande Momentum Oscillator', M, [length(9), src()], null, { domain: [-100,100], levels: [-50,50] }),
  study(30, 'AO', 'Awesome Oscillator', M, [...fastSlow(5,34), src(4)], [hist('AO')], { ...zero, order: ['n','b'], slope: true }),
  study(31, 'TRIX', 'Triple Exponential Oscillator', M, [length(15), src()], null, zero),
  study(32, 'PPO', 'Percentage Price Oscillator', M, divergence, macdPlots, { ...zero, order: ['n','b'] }),
  study(33, 'DMI', 'Directional Movement Index · ADX', T, [length(14,'DI length'),second(14,'ADX smoothing')],
    [...pair('+DI','−DI'),line('ADX',violet)], { aliases: 'average directional index', levels: [25] }),
  study(34, 'Aroon', 'Aroon Up / Down', T, [length(14)], pair('Up','Down'), { domain: [0,100], levels: [30,70] }),
  study(35, 'TSI', 'True Strength Index', M, [length(25,'Long length'), second(13,'Short length'), third(13,'Signal length'), src()],
    [line('TSI',blue),line('Signal',amber)], zero),
  study(36, 'UO', 'Ultimate Oscillator', M, [length(7,'Short length'),second(14,'Medium length'),third(28,'Long length')],
    null, { ...bounded, order: ['n','b','c'], levels: [30,70] }),
  study(37, 'Fisher', 'Fisher Transform', M, [length(9), src(4)], [line('Fisher',blue),line('Trigger',amber)], zero),
  study(38, 'Elder', 'Bull and Bear Power', M, [length(13,'EMA length'), src()], pair('Bull','Bear'), { ...zero, aliases: 'elder ray' }),
  study(39, 'DPO', 'Detrended Price Oscillator', M, [length(20), src()], null, zero),
  study(40, 'ATR', 'Average True Range', V, atr, [line('ATR',red)]),
  study(41, 'NATR', 'Normalized Average True Range', V, atr),
  study(42, 'StdDev', 'Standard Deviation', V, [length(20), src()], [line('σ',cyan)]),
  study(43, 'BBW', 'Bollinger BandWidth', V, bb),
  study(44, '%B', 'Bollinger Bands %B', V, bb, null, { levels: [0,1] }),
  study(45, 'CHOP', 'Choppiness Index', V, [length(14)], null, { levels: [38.2,61.8] }),
  study(46, 'Vol', 'Volume', F, volSMA, [hist('Volume'),line('Average',blue)], { slope: false }),
  study(47, 'OBV', 'On Balance Volume', F, [...volSMA,src()], [line('OBV',cyan),line('SMA',amber)]),
  study(48, 'MFI', 'Money Flow Index', F, [length(14),src(5)], null, bounded),
  study(49, 'CMF', 'Chaikin Money Flow', F, [length(20)], [line('CMF',teal)], zero),
  study(50, 'ADL', 'Accumulation / Distribution', F, volSMA, [line('A/D',cyan),line('SMA',amber)], { aliases: 'chaikin ad' }),
  study(51, 'Chaikin', 'Chaikin Oscillator', F, fastSlow(3,10), null, { ...zero, order: ['n','b'], aliases: 'adosc' }),
  study(52, 'PVT', 'Price Volume Trend', F, [...volSMA,src()], [line('PVT',blue),line('SMA',amber)], { aliases: 'vpt' }),
  study(53, 'VO', 'Volume Oscillator', F, [...fastSlow(5,10),choice('c','Average',1,['EMA','SMA'])],
    null, { ...zero, order: ['n','b'], aliases: 'pvo' }),
  study(54, 'EFI', 'Elder Force Index', F, [length(13,'EMA length'),src()], [line('Force',cyan)], zero),
  study(55, 'BOP', 'Balance of Power', M, [num('n','Smoothing',1,1)], null, zero),
  study(56, 'VI', 'Vortex Indicator', T, [length(14)], pair('VI+','VI−'), { levels: [1] })
];

export const byCode = new Map(catalog.map(def => [def.code, def]));
export function defaults(code) {
  const def = byCode.get(code);
  return {
    code, enabled: true, timeframe: 0, custom:true,
    params: Object.fromEntries(def.fields.map(f => [f.key, f.value])),
    plots: def.plots.map(p => ({ enabled:true, color:p.color, thickness:1.6 })),
    levels: [...(def.levels ?? [])], fill: Boolean(def.fill), negative: red,
    intervals: [0,5,15,60,240,1440,10080]
  };
}

export function validate(item) {
  const def = byCode.get(item?.code);
  if (!def || !item.params || !Array.isArray(item.plots) || item.plots.length !== def.plots.length) return 'Unsupported study.';
  if ((item.timeframe ?? 0)!==0 && !validInterval(item.timeframe)) return 'Check the calculation timeframe.';
  for (const f of def.fields) {
    const v = item.params[f.key];
    if (!Number.isFinite(v) || (f.options ? !Number.isInteger(v) || v < f.first || v >= f.first + f.options.length
      : v < f.min || v > f.max || (f.step === 1 && !Number.isInteger(v)))) return 'Check ' + f.label + '.';
  }
  if (def.order?.some((k,i) => i && item.params[k] <= item.params[def.order[i-1]])) {
    return def.order.map(k => def.fields.find(f=>f.key===k).label).join(' < ') + ' is required.';
  }
  if (!Array.isArray(item.levels) || item.levels.length !== (def.levels?.length || 0) ||
      item.levels.some((v,i) => !Number.isFinite(v) || Math.abs(v)>1e8 || (i && v<=item.levels[i-1]) ||
        (def.domain && (v<def.domain[0] || v>def.domain[1])))) return 'Check the reference levels and their order.';
  const color = value => /^#[0-9a-f]{6}$/i.test(value);
  if (!item.plots.some(p => p?.enabled) || !color(item.negative) ||
      item.plots.some(p => !color(p?.color) || !Number.isFinite(p.thickness) || p.thickness<.5 || p.thickness>5)) {
    return 'Keep at least one plot visible and select a valid style.';
  }
  if (!Array.isArray(item.intervals) || (!item.intervals.length && item.custom===false)) return 'Select at least one interval.';
  return '';
}

export const caption = item => {
  const def = byCode.get(item.code);
  const values = def.fields.filter(f => !f.options && !['extra'].includes(f.key)).map(f => item.params[f.key]);
  const tf = item.timeframe ? intervalName(item.timeframe) : '';
  return [def.short,...values].join(' ') + (tf ? ' · '+tf : '');
};
