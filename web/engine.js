// The Blood exports take Float64 slices as (byte address, element count).
// Use one non-overlapping scratch arena. Copy results before the next call.
export async function createEngine(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes);
  const api = instance.exports;
  api.__wasm_call_ctors?.();
  let base = 0, capacity = 0;

  function run(inputs, length, execute) {
    const total = inputs.reduce((n, a) => n + a.length, length);
    if (total > capacity) {
      if (base) api.blood_free(base, capacity * 8);
      capacity = 0;
      base = api.blood_alloc(total * 8, 16) >>> 0;
      if (!base) throw new Error('Not enough memory for this dataset.');
      capacity = total;
    }
    let pos = base;
    const args = [];
    for (const data of inputs) {
      new Float64Array(api.memory.buffer, pos, data.length).set(data);
      args.push(pos, data.length);
      pos += data.byteLength;
    }
    const count = execute(...args, pos, length);
    if (!count || count > length) throw new Error('Invalid chart input.');
    return new Float64Array(api.memory.buffer, pos, count).slice();
  }

  return {
    demo({ seed, price }, bars = 730 * 288) {
      return run([], bars * 6, (p, n) => {
        api.bc_demo(p, n, seed, price, Date.UTC(2026, 9, 1) / 1000);
        return n;
      });
    },
    demoMinutes(rows) {
      return run([rows],rows.length*5,(...args)=>api.bc_demo_minutes(...args) && rows.length*5);
    },
    compare(rows,other) {
      return run([rows,other],rows.length/6,(...args)=>api.bc_compare(...args) && rows.length/6);
    },
    candles(rows, minutes) {
      return run([rows], rows.length, (...args) => {
        const n = api.bc_candles(...args, Math.round(minutes * 60));
        if (n < 0) throw new Error('Invalid price, volume or time order at data row ' + (-n) + '.');
        return n * 6;
      });
    },
    align(rows, series, chartSeconds, seriesSeconds, confirmed) {
      const count = rows.length / 6;
      return run([rows, series], count, (...args) =>
        api.bc_align(...args, chartSeconds, seriesSeconds, confirmed) && count);
    },
    studies(rows, periods) {
      const { ema, sma, rsi, bands, vwap } = periods;
      return run([rows], rows.length, (...args) =>
        api.bc_studies(...args, ema, sma, rsi, bands, Number(vwap)) && rows.length);
    },
    indicator(rows, definition, params) {
      const { code, plots } = definition;
      const { source = 0, n = 14, b = 1, c = 1, d = 1, factor = 1, extra = 1 } = params;
      const size = rows.length / 6;
      const length = size * plots.length;
      const output = run([rows], length, (...args) =>
        api.bc_indicator(...args, code, source, n, b, c, d, factor, extra) && length);
      return plots.map((_, i) => output.subarray(i * size, (i + 1) * size));
    },
    summary(rows) {
      return run([rows], 6, (...args) => api.bc_summary(...args) && 6);
    },
    profile(rows, bins, percent) {
      const length = 7 + bins * 2;
      return run([rows], length, (...args) => api.bc_profile(...args, bins, percent) && length);
    },
    heikin(rows) {
      return run([rows], rows.length, (...args) => api.bc_heikin(...args) && rows.length);
    },
    columns(rows, kind, box, reversal = 3) {
      for (let capacity = 8192; capacity <= 524288; capacity *= 4) {
        let written;
        const data = run([rows], capacity * 6, (...args) => {
          written = api.bc_columns(...args, kind, box, reversal);
          if (written < -1) throw new Error('Invalid price chart settings.');
          return written > 0 ? written * 6 : 1;
        });
        if (written >= 0) return written ? data : new Float64Array();
      }
      return null;
    },
    frame(rows, lines, width, ticks) {
      const length = 4 + Math.min(rows.length / 6, width) * 12;
      return run([rows, lines], length, (...args) =>
        api.bc_frame(...args, width, ticks) && length);
    }
  };
}
