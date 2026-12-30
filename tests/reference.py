"""Independent cross-check of the built Wasm. Requires numpy, pandas and TA-Lib."""
import json
from pathlib import Path
import subprocess

import numpy as np
import pandas as pd
import talib as ta

ROOT = Path(__file__).resolve().parents[1]
COLLECT = """
import { readFileSync } from 'node:fs';
import { catalog, defaults } from './web/library.js';
import { createEngine } from './web/engine.js';
const e = await createEngine(readFileSync('web/engine.wasm'));
const bars = e.candles(e.demo({ seed: 939, price: 120 }, 512 * 12), 60);
const actual = catalog.map(d => e.indicator(bars, d, defaults(d.code).params).map(s => Array.from(s)));
console.log(JSON.stringify({ rows: Array.from(bars), actual }));
"""
data = json.loads(subprocess.check_output(
    ["node", "--input-type=module"], input=COLLECT.encode(), cwd=ROOT))
t, o, h, l, c, v = np.array(data["rows"]).reshape(-1, 6).T
hl = (h + l) / 2
typical = (h + l + c) / 3
sma, ema, wma = ta.SMA, ta.EMA, ta.WMA
maxn, minn = ta.MAX, ta.MIN
std = ta.STDDEV


def lag(x, k=1):
    return pd.Series(x).shift(k).to_numpy()


def total(x, n):
    return pd.Series(x).rolling(n).sum().to_numpy()


def wilder(x, n):
    # TA-Lib starts ATR after the first close-to-close transition. The
    # BloodChart convention includes the first candle's high-low as TR.
    seed = np.flatnonzero(np.isfinite(x))[0] + n - 1
    z = x.copy()
    z[seed] = z[seed+1-n:seed+1].mean()
    z[:seed] = np.nan
    return pd.Series(z).ewm(alpha=1/n, adjust=False).mean().to_numpy()


def stoch(x, n, smooth):
    lo, hi = minn(x, n), maxn(x, n)
    k = sma(100 * (x-lo) / (hi-lo), smooth)
    return k, sma(k, 3)


def osc(x):
    # The two EMAs start at their own first complete windows.
    signal = ema(x, 9)
    return x, signal, x-signal


def supertrend():
    upper = hl + 3*wilder(tr, 10)
    lower = hl - 3*wilder(tr, 10)
    result = np.full_like(c, np.nan)
    result[9] = upper[9]
    for i in range(10, len(c)):
        if c[i-1] <= upper[i-1]:
            upper[i] = min(upper[i], upper[i-1])
        if c[i-1] >= lower[i-1]:
            lower[i] = max(lower[i], lower[i-1])
        threshold = upper[i] if result[i-1] == upper[i-1] else lower[i]
        result[i] = lower[i] if c[i] > threshold else upper[i]
    return np.where(result == lower, result, np.nan), np.where(result == upper, result, np.nan)


def fisher():
    scale = 2 * (hl - minn(hl, 9)) / (maxn(hl, 9) - minn(hl, 9)) - 1
    result = np.full_like(c, np.nan)
    state = last = 0.
    for i in range(8, len(c)):
        state = np.clip(.33 * scale[i] + .67 * state, -.999, .999)
        last = result[i] = np.arctanh(state) + .5 * last
    return result, lag(result)


def mid(n):
    return (maxn(h, n) + minn(l, n)) / 2


def with_average(x):
    return x, sma(x, 20)


tr = ta.TRANGE(h, l, c)
tr[0] = h[0]-l[0]
atr = wilder(tr, 14)
weights = np.exp(-.5 * ((np.arange(9) - .85*8) / (9/6))**2)
alma = pd.Series(c).rolling(9).apply(lambda x: np.average(x, weights=weights), raw=True)
day = t // 86400
vwap = pd.Series(v*typical).groupby(day).cumsum() / pd.Series(v).groupby(day).cumsum()
up, mid_bb, low = ta.BBANDS(c, 20, 2, 2)
kc = 2*wilder(tr, 10)
exit_width = 3*wilder(tr, 22)
rsi = ta.RSI(c, 14)
k = sma(100 * (c-minn(l, 14)) / (maxn(h, 14)-minn(l, 14)), 3)
delta = c-lag(c)
up_dm, dn_dm = h-lag(h), lag(l)-l
tr2 = ta.TRANGE(h, l, c)
pos = 100*wilder(np.where(up_dm > dn_dm, np.maximum(up_dm, 0), 0)[1:], 14)
neg = 100*wilder(np.where(dn_dm > up_dm, np.maximum(dn_dm, 0), 0)[1:], 14)
pos = np.r_[np.nan, pos] / wilder(tr2, 14)
neg = np.r_[np.nan, neg] / wilder(tr2, 14)
adx = wilder(100 * abs(pos-neg)/(pos+neg), 14)
ar_down, ar_up = ta.AROON(h, l, 14)
tsi = 100*ema(ema(delta, 25), 13) / ema(ema(abs(delta), 25), 13)
ad = ta.AD(h, l, c, v)
vo = 100*(ema(v, 5)-ema(v, 10))/ema(v, 10)
pvt = np.nancumsum(delta * v / lag(c))
expected = {
    1: sma(c, 50), 2: ema(c, 20), 3: wma(c, 20), 4: wilder(c, 14),
    5: wma(2*wma(c, 8)-wma(c, 16), 4), 6: total(c*v, 20)/total(v, 20),
    7: ta.DEMA(c, 20), 8: ta.TEMA(c, 20), 9: ta.KAMA(c, 10), 10: alma,
    11: ta.LINEARREG(c, 25), 12: vwap, 13: (mid_bb, up, low),
    14: (ema(c, 20), ema(c, 20)+kc, ema(c, 20)-kc), 15: (mid(20), maxn(h, 20), minn(l, 20)),
    16: (mid_bb, mid_bb*1.025, mid_bb*.975), 17: supertrend(), 18: ta.SAR(h, l, .02, .2),
    19: (mid(9), mid(26), (mid(9)+mid(26))/2, mid(52), c),
    20: (maxn(h, 22)-exit_width, minn(l, 22)+exit_width),
    21: rsi, 22: (k, sma(k, 3)), 23: stoch(rsi, 14, 3),
    24: osc(ema(c, 12)-ema(c, 26)), 25: ta.CCI(h, l, c, 20),
    26: ta.WILLR(h, l, c, 14), 27: ta.ROC(c, 12), 28: ta.MOM(c, 10),
    29: 100*total(delta, 9)/total(abs(delta), 9), 30: sma(hl, 5)-sma(hl, 34),
    31: ta.TRIX(c, 15), 32: osc(100*(ema(c, 12)/ema(c, 26)-1)), 33: (pos, neg, adx),
    34: (ar_up, ar_down), 35: (tsi, ema(tsi, 13)), 36: ta.ULTOSC(h, l, c, 7, 14, 28),
    37: fisher(), 38: (h-ema(c, 13), l-ema(c, 13)), 39: lag(c, 11)-mid_bb,
    40: atr, 41: 100*atr/c, 42: std(c, 20), 43: 100*(up-low)/mid_bb, 44: (c-low)/(up-low),
    45: 100*np.log10(total(tr, 14)/(maxn(h, 14)-minn(l, 14)))/np.log10(14),
    46: with_average(v), 47: with_average(ta.OBV(c, v)-v[0]), 48: ta.MFI(h, l, c, v, 14),
    49: total(v*((c-l)-(h-c))/(h-l), 20)/total(v, 20), 50: with_average(ad),
    51: ema(ad, 3)-ema(ad, 10), 52: with_average(pvt), 53: vo,
    54: ema(delta*v, 13), 55: ta.BOP(o, h, l, c),
    56: (total(abs(h-lag(l)), 14)/total(tr2, 14), total(abs(l-lag(h)), 14)/total(tr2, 14))
}

assert len(expected) == len(data["actual"])
checked = 0
for code, reference in expected.items():
    target = np.atleast_2d(reference)
    actual = np.asarray(data["actual"][code-1], dtype=float)
    np.testing.assert_allclose(actual, target, rtol=1e-7, atol=1e-7,
                               equal_nan=True, err_msg=f"indicator {code}")
    checked += target.shape[0]
print(f"Verified {len(expected)} indicators, {checked} plots, {len(c)} bars each, including warm-up positions.")
