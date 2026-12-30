# BloodChart indicator guide

Press **I** or choose **Indicators**. Enter a name or abbreviation and press **Enter** to add the first match. The star saves the study in Favorites. The sliders open its settings before you add it. Use **On chart** to edit, duplicate, move up, hide or remove an instance. Click its chart label for direct access.

For a two-average comparison, duplicate the default EMA in **On chart**. Change the two lengths to 9 and 21. Give them different colors on **Style**. For a separate momentum pane, search for MACD, open the sliders, then choose your fast, slow and signal lengths.

- **Inputs** apply independently to each copy. Where offered, Source can be Close, Open, High, Low, HL2, HLC3 or OHLC4. The last three average the indicated prices on each bar.
- **Style** controls visible plots, colors, line or dot widths, histogram colors, reference levels and shading where applicable. Keep at least one plot enabled. **Reset defaults** restores the entire instance when you apply.
- **Timeframe** in Inputs defaults to Chart. Select a fixed interval to calculate that indicator on its own bars. On a different chart interval the last closed value carries forward until the next calculation bar closes. When sampling a shorter interval, each chart bar displays its last available completed sample. On a matching chart interval the current candle updates live.
- **Visibility** filters by chart interval, including Raw for imported candles. Settings, visibility and favorites persist in the current browser when local storage is available. Save multiple named configurations with the layers button or `L`.
- **On the chart**, move the crosshair to inspect values. The chevron next to the ticker folds price indicator labels. Scroll the workspace vertically to reach additional panes. Hold Ctrl or Command while scrolling to zoom when the chart is taller than the window.

The 56 built-ins draw 87 series in total. The tables give initial values from the [catalog](../web/library.js). For DMI, searching for ADX opens the same indicator. You can hide +DI and −DI on the Style tab to view ADX alone.

## Moving averages (11)

| Indicator | Placement | Inputs and defaults | Plots |
| --- | --- | --- | --- |
| Simple Moving Average (SMA) | Price | Length 50, Source Close | SMA |
| Exponential Moving Average (EMA) | Price | Length 20, Source Close | EMA |
| Weighted Moving Average (WMA) | Price | Length 20, Source Close | WMA |
| Wilder’s Moving Average (RMA) | Price | Length 14, Source Close | RMA |
| Hull Moving Average (HMA) | Price | Length 16, Source Close | HMA |
| Volume Weighted Moving Average (VWMA) | Price | Length 20, Source Close | VWMA |
| Double Exponential Moving Average (DEMA) | Price | Length 20, Source Close | DEMA |
| Triple Exponential Moving Average (TEMA) | Price | Length 20, Source Close | TEMA |
| Kaufman Adaptive Moving Average (KAMA) | Price | Efficiency length 10, Fast length 2, Slow length 30, Source Close | KAMA |
| Arnaud Legoux Moving Average (ALMA) | Price | Length 9, Offset 0.85, Sigma 6, Source Close | ALMA |
| Least Squares Moving Average (LSMA) | Price | Length 25, Source Close | LSMA |

## Trend (8)

| Indicator | Placement | Inputs and defaults | Plots |
| --- | --- | --- | --- |
| Moving Average Envelopes (ENV) | Price | Length 20, Distance (%) 2.5, Basis SMA, Source Close | Basis, Upper, Lower |
| Supertrend (ST) | Price | ATR length 10, Multiplier 3 | Up trend, Down trend |
| Parabolic SAR (PSAR) | Price | Acceleration step 0.02, Maximum 0.2 | SAR |
| Ichimoku Cloud (Ichimoku) | Price | Conversion length 9, Base length 26, Span B length 52, Displacement 26 | Conversion, Base, Span A, Span B, Lagging |
| Chandelier Exit (CE) | Price | Lookback 22, ATR length 22, Multiplier 3 | Long stop, Short stop |
| Directional Movement Index · ADX (DMI) | Pane | DI length 14, ADX smoothing 14 | +DI, −DI, ADX |
| Aroon Up / Down (Aroon) | Pane | Length 14 | Up, Down |
| Vortex Indicator (VI) | Pane | Length 14 | VI+, VI− |

## Momentum (18)

| Indicator | Placement | Inputs and defaults | Plots |
| --- | --- | --- | --- |
| Relative Strength Index (RSI) | Pane | Length 14, Source Close | RSI |
| Stochastic Oscillator (Stoch) | Pane | %K length 14, %K smoothing 3, %D smoothing 3 | %K, %D |
| Stochastic RSI (Stoch RSI) | Pane | RSI length 14, Stochastic length 14, %K smoothing 3, %D smoothing 3, Source Close | %K, %D |
| Moving Average Convergence Divergence (MACD) | Pane | Fast length 12, Slow length 26, Signal length 9, Oscillator average EMA, Signal average EMA, Source Close | Oscillator, Signal, Histogram |
| Commodity Channel Index (CCI) | Pane | Length 20, Scale constant 0.015, Source HLC3 | CCI |
| Williams %R (W%R) | Pane | Length 14 | W%R |
| Rate of Change (ROC) | Pane | Length 12, Source Close | ROC |
| Momentum (MOM) | Pane | Length 10, Source Close | MOM |
| Chande Momentum Oscillator (CMO) | Pane | Length 9, Source Close | CMO |
| Awesome Oscillator (AO) | Pane | Fast length 5, Slow length 34, Source HL2 | AO |
| Triple Exponential Oscillator (TRIX) | Pane | Length 15, Source Close | TRIX |
| Percentage Price Oscillator (PPO) | Pane | Fast length 12, Slow length 26, Signal length 9, Oscillator average EMA, Signal average EMA, Source Close | Oscillator, Signal, Histogram |
| True Strength Index (TSI) | Pane | Long length 25, Short length 13, Signal length 13, Source Close | TSI, Signal |
| Ultimate Oscillator (UO) | Pane | Short length 7, Medium length 14, Long length 28 | UO |
| Fisher Transform (Fisher) | Pane | Length 9, Source HL2 | Fisher, Trigger |
| Bull and Bear Power (Elder) | Pane | EMA length 13, Source Close | Bull, Bear |
| Detrended Price Oscillator (DPO) | Pane | Length 20, Source Close | DPO |
| Balance of Power (BOP) | Pane | Smoothing 1 | BOP |

## Volatility (9)

| Indicator | Placement | Inputs and defaults | Plots |
| --- | --- | --- | --- |
| Bollinger Bands (BB) | Price | Length 20, Standard deviations 2, Basis SMA, Source Close | Basis, Upper, Lower |
| Keltner Channels (KC) | Price | EMA length 20, ATR length 10, Multiplier 2, Source Close | Basis, Upper, Lower |
| Donchian Channels (DC) | Price | Length 20 | Basis, Upper, Lower |
| Average True Range (ATR) | Pane | Length 14, Smoothing RMA | ATR |
| Normalized Average True Range (NATR) | Pane | Length 14, Smoothing RMA | NATR |
| Standard Deviation (StdDev) | Pane | Length 20, Source Close | σ |
| Bollinger BandWidth (BBW) | Pane | Length 20, Standard deviations 2, Basis SMA, Source Close | BBW |
| Bollinger Bands %B (%B) | Pane | Length 20, Standard deviations 2, Basis SMA, Source Close | %B |
| Choppiness Index (CHOP) | Pane | Length 14 | CHOP |

## Volume (10)

| Indicator | Placement | Inputs and defaults | Plots |
| --- | --- | --- | --- |
| Volume Weighted Average Price (VWAP) | Price | Anchor Day · UTC, Source HLC3 | VWAP |
| Volume (Vol) | Below price | Average length 20 | Volume, Average |
| On Balance Volume (OBV) | Pane | Average length 20, Source Close | OBV, SMA |
| Money Flow Index (MFI) | Pane | Length 14, Source HLC3 | MFI |
| Chaikin Money Flow (CMF) | Pane | Length 20 | CMF |
| Accumulation / Distribution (ADL) | Pane | Average length 20 | A/D, SMA |
| Chaikin Oscillator (Chaikin) | Pane | Fast length 3, Slow length 10 | Chaikin |
| Price Volume Trend (PVT) | Pane | Average length 20, Source Close | PVT, SMA |
| Volume Oscillator (VO) | Pane | Fast length 5, Slow length 10, Average EMA | VO |
| Elder Force Index (EFI) | Pane | EMA length 13, Source Close | Force |

## Calculation notes

- Missing values stay blank until the required history exists. A dash indicates that no enabled plot has a value for the selected bar. A longer period may require more history than the feed provides.
- Demo and CSV timeframes are aggregated from the original bars. CSV uses the shortest observed timestamp gap as its base spacing. Finer and incompatible choices are disabled. Kraken supplies a separate history for each requested interval. Shorter intervals may cover only the recent part of a long chart. A loading or stale label identifies outstanding or failed requests.
- Press `A` to add a price or indicator alert. Lagging plots such as the shifted Ichimoku close cannot be evaluated at the newest bar. See [alert behavior](../README.md#alert-behavior) for scope, frequency and replay details.
- EMA and Wilder's RMA start with a full arithmetic mean. RSI uses Wilder smoothing and returns 50 for flat prices. ATR uses the first bar's high minus low for the initial true range. MACD and PPO accept independent EMA or SMA smoothing for the oscillator and signal.
- Bollinger deviation is the population standard deviation. Standard BB, BBW and %B can use SMA, EMA, RMA, WMA or VWMA for the basis. A zero-width channel leaves %B undefined.
- VWAP defaults to HLC3 and resets at midnight UTC. Its weekly option starts on Monday UTC. The third option accumulates all loaded candles. A session with zero volume has no VWAP. OBV and PVT start at zero.
- Ichimoku moves its spans forward and its lagging line backward by the configured number of bars. Replay limits the underlying observation time, including for shifted plots. Moving averages and cumulative values use all available preceding candles, even the ones outside the viewport.
- Chandelier Exit shows rolling high and low stops offset by ATR. DPO subtracts the current simple mean from the price at an earlier bar, with a lag of half the length rounded down plus one. Fisher uses the preceding value for its trigger.
- Different feeds, session boundaries, smoothing seeds and starting bars can produce differences across charting products. The default demo is synthetic.

## Reproduce the numerical checks

Run `npm test` in the repository root to compile the Blood module and exercise the current catalog. For an additional comparison with [TA-Lib](https://ta-lib.org/functions/) and independent Python calculations, run the following in a Python environment with the supported packages.

```sh
python -m pip install numpy pandas TA-Lib
python tests/reference.py
```

The [reference test](../tests/reference.py) compares the 87 raw series at default settings over 512 deterministic candles. Both absolute and relative tolerances are 1e-7. The check includes missing-value positions. [Integration tests](../tests/engine.test.mjs) also cover custom settings, replay displacement, flat markets and very short histories.
