# BloodChart

An open-source charting workspace for exploring market data in your browser. Draw on candlesticks, compare indicators and replay a session one bar at a time. The chart engine is written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly.

**[Open the live demo](https://islambaraka90.github.io/bloodchart/)** · [Download for offline use](https://github.com/IslamBaraka90/bloodchart/releases/latest/download/BloodChart.html) · [Source](engine/) · [Build instructions](#build-from-source) · [MIT license](LICENSE)

[![BloodChart showing simulated Bitcoin candles, moving averages, Bollinger Bands, volume, RSI and MACD](docs/bloodchart.png)](https://islambaraka90.github.io/bloodchart/)

## Try it

Open the [live demo](https://islambaraka90.github.io/bloodchart/) in a modern browser. It starts with simulated prices. Choose **Demo → Kraken** for public market data or **Demo → Import CSV** for your own candles.

For offline use, download `BloodChart.html` and open it directly. The file includes the app and the compiled engine.

1. Select **BTCUSD** or press `/` to search the twelve supported USD crypto pairs. Use **+** in the watchlist to change which pairs appear.
2. Choose an interval from five minutes to one week. Scroll to zoom around the pointer, drag to pan, and press `Home` to restore the view.
3. Press `I` or choose **Indicators** to search the [56 built-in indicators](docs/indicators.md) by name or abbreviation. Click a name to add it, or use the sliders to configure it first. Switch between candles, line and area with the chart style control.
4. Select a drawing tool and drag or click twice. The magnet snaps to candle prices. Press `T` for a trend line, `H` for a price level, `M` to measure a move or `Esc` to cancel.
5. Choose **Replay** to hide recent bars. Use the arrow keys to step backward or forward. The recent candles, series summary and CSV export stop at the replay position.
6. Use the camera for a PNG or the data menu for a CSV. The CSV includes every loaded bar up to the replay position, including bars outside the viewport.

## Set up indicators

The [indicator guide](docs/indicators.md) lists all 56 studies, their settings, default values and plots. Search for a study such as MACD, Ichimoku Cloud, Supertrend, VWAP or Stoch RSI. Click the star to keep it in **Favorites**.

Click a chart label to edit **Inputs**, **Style** and **Visibility**. Use **On chart** to duplicate, move up, hide or remove a study. For example, duplicate the EMA, give one copy a length of 9 and the other 21, then set a different color for each. Your active studies, settings and favorites are saved locally in the browser.

[![Indicator library with the momentum category selected](docs/indicators.png)](docs/indicators.md)

## Choose a data source

| Source | Behavior |
| --- | --- |
| **Demo** | The default uses two years of deterministic synthetic five-minute bars ending September 30, 2026 UTC. These prices are fictional. |
| **Kraken** | Your browser requests [candles](https://docs.kraken.com/api-reference/market-data/get-ohlc-data) and [tickers](https://docs.kraken.com/api-reference/market-data/get-ticker-information) directly from Kraken. No account or key is required. The app polls about once a minute while the tab is visible and replay is off. |
| **Import CSV** | Local numeric OHLCV data. Open the **Demo** menu and choose **Import CSV**. No upload is involved. |

Kraken returns up to 720 candles per request. The last one can still change. Quotes and bars are separate snapshots and can differ slightly. The watchlist shows the percentage change since the UTC day open. If a refresh fails the chart keeps the previous data and displays **Stale**. Availability depends on network access and the exchange.

Watchlists and demo or Kraken drawings use browser storage when available. Drawings are separate for each source, market and interval. CSV data and its drawings stay in memory. Reloading starts the demo. There is no account, order submission or brokerage connection.

### CSV format

Use this header and six unquoted numeric fields per row. Times are strictly increasing Unix **seconds**, in UTC. Use positive prices, valid high and low bounds and nonnegative volume. The file limit is 24 MiB and 250,000 rows.

```csv
time,open,high,low,close,volume
1735689600,101,103,100,102,1200
1735689900,102,105,101,104,900
1735690200,104,106,102,103,1500
```

**Raw** preserves timestamps. Choose a larger interval to group candles at UTC boundaries. Weekly groups start on Monday. The engine leaves gaps unfilled and the chart gives each returned bar equal space. Range buttons use 30, 90, 180 and 365 days for 1M, 3M, 6M and 1Y.

## Build from source

Install [Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28), Clang 16 or newer with the WebAssembly target, `wasm-ld` and Node.js 20 or newer. See the [Blood installation guide](https://github.com/anomalyco/blood/tree/v0.0.28#get-started) and [Windows notes](https://github.com/anomalyco/blood/blob/v0.0.28/docs/windows-bootstrap.md). Blood is pre-alpha, so the tested compiler version matters.

```sh
git clone https://github.com/IslamBaraka90/bloodchart.git
cd bloodchart
blood --version
npm run build
npm start
```

Visit [127.0.0.1:4173](http://127.0.0.1:4173) or double-click `dist/BloodChart.html`. Building and serving use Node's standard library. To rebuild just the Blood module, run the following in the repository root.

```sh
blood build --target wasm32-unknown-unknown --emit cdylib -o web/engine.wasm
```

### Run the tests

```sh
npm test
npm ci
npx playwright install chromium --only-shell
npm run test:browser
```

`npm test` runs Blood checks, lint, native-language tests, a WebAssembly build and Node integration tests. Only the browser tests need Playwright. They cover all 56 names and configuration forms, the local server and the offline build. The optional [reference check](docs/indicators.md#reproduce-the-numerical-checks) compares the 87 series against TA-Lib and Python calculations.

## How it works

| File | Responsibility |
| --- | --- |
| [market.blood](engine/market.blood) | Generates the demo, validates OHLCV and aggregates UTC candles. |
| [indicator.blood](engine/indicator.blood) | Dispatches the 56 studies to [averages](engine/averages.blood), [trend](engine/trend.blood), [momentum](engine/momentum.blood) and [volume](engine/volume.blood) calculations. |
| [series.blood](engine/series.blood) and [studies.blood](engine/studies.blood) | Implement rolling windows, smoothing, variance and the original batch interface. |
| [chart.blood](engine/chart.blood) | Calculates price scales, tick spacing, quote summaries and the screen coordinates of price and indicator series. Dense views preserve the highest high, lowest low and total volume in each pixel column. |
| [engine.js](web/engine.js) | Passes typed arrays between the browser and the Blood exports. |
| [library.js](web/library.js) and [study-panel.js](web/study-panel.js) | Define inputs, defaults, validation and the study browser. |
| [plots.js](web/plots.js) | Caches computed series, scales panes and renders overlays, bands, clouds, dots and histograms. |
| [chart.js](web/chart.js) and [app.js](web/app.js) | Paint the canvas and handle user input, file operations and playback. |

Prices are floating-point values for chart display and analysis. Each EMA starts with the first full mean. RSI uses Wilder smoothing and returns 50 for a flat history. Bollinger Bands default to two population standard deviations. VWAP defaults to the typical price of each displayed candle and resets at UTC midnight. Use intraday intervals for session VWAP.

## Contributing

For a calculation change, add a small example in the corresponding `*_tests.blood` file. For interface changes, exercise the offline build and the narrow layout. The [Blood skill](https://github.com/anomalyco/blood/blob/v0.0.28/skills/blood/SKILL.md) covers the compiler workflow.

BloodChart is an independent project from [The Fintech Builder](https://thefintechbuilder.com/), inspired by TradingView's charting workflow. It uses its own chart renderer and has no affiliation with TradingView or Kraken. Released under the [MIT license](LICENSE).
