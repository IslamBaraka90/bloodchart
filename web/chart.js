const bg = '#0e1117', grid = '#202630', muted = '#94a0b3', up = '#19b997', down = '#fa5366';
export const colors = { ema: '#f5ab46', sma: '#659cff', rsi: '#b28afa', bands: '#74ced5', vwap: '#eb83ce' };
export const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
export const money = (n, digits) => Number.isFinite(n)
  ? n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—';
export const compact = n => n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const crisp = n => Math.floor(n) + .5;
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
export function dateLabel(seconds, full = false, intraday = true) {
  const date = new Date(seconds * 1000);
  const day = date.getUTCDate() + ' ' + months[date.getUTCMonth()];
  const hour = date.toISOString().slice(11, 16);
  if (full) return day + ' ' + date.getUTCFullYear() + '  ' + hour;
  return intraday && hour !== '00:00' ? hour : day;
}

export class Chart {
  constructor(canvas, engine, events) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = engine;
    this.events = events;
    this.style = 'candles';
    this.tool = 'cross';
    this.hidden = this.snap = false;
    this.marks = [];
    this.redo = [];
    new ResizeObserver(() => this.paint()).observe(canvas);
    this.bind();
  }

  load(rows, coin, periods, marks, preserve = false) {
    const old = this.total;
    const behind = old - this.end;
    this.coin = coin;
    this.rows = rows;
    this.total = this.limit = rows.length / 6;
    this.periods = periods;
    this.lines = this.engine.studies(rows, periods);
    this.marks = marks;
    this.redo = [];
    this.cursor = this.anchor = this.drag = null;
    if (preserve && old) this.window(this.count, this.limit - behind);
    else this.reset();
  }
  study(periods) {
    this.periods = periods;
    this.lines = this.engine.studies(this.rows, periods);
    this.paint();
  }
  reset() {
    this.window(Math.max(36, Math.round((this.canvas.clientWidth - 90) / 7.8)), this.limit);
  }
  window(count, end) {
    this.count = clamp(Math.round(count), Math.min(8, this.limit), this.limit);
    this.end = clamp(Math.round(end), this.count, this.limit);
    this.start = this.end - this.count;
    this.paint();
  }
  zoom(factor, center = 1) {
    const count = clamp(Math.round(this.count * factor), Math.min(8, this.limit), this.limit);
    this.window(count, this.end + (count - this.count) * (1 - center));
  }

  paint() {
    if (!this.rows || this.pending) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = 0;
      this.render();
    });
  }

  stroke(x1, y1, x2, y2, color, width = 1, dash = []) {
    const c = this.ctx;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  }
  tag(text, x, y, width, color, ink = '#fff') {
    const c = this.ctx;
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y - 10.5, width, 21, 3);
    c.fill();
    c.fillStyle = ink;
    c.textAlign = 'center';
    c.fillText(text, x + width / 2, y + .5);
  }

  render() {
    const { canvas, ctx: c, rows, lines, start, end, count, coin, periods } = this;
    const dpr = Math.min(devicePixelRatio || 1, 3);
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (width < 130 || height < 80) return;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = bg;
    c.fillRect(0, 0, width, height);
    const mobile = width < 560;
    c.font = (mobile ? '10px' : '12px') + ' "Segoe UI", sans-serif';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    const axis = Math.ceil(Math.max(mobile ? 65 : 80, c.measureText(money(rows[end * 6 - 2], coin.digits)).width + 15));
    const w = width - axis;
    const bottom = height - 29;
    const rsiH = periods.rsi && height > 295 ? Math.round(bottom * .2) : 0;
    const divider = bottom - rsiH;
    const volume = periods.volume ? Math.round(divider * .175) : 0;
    const top = Math.min(divider * .25, mobile ? 103 : 72);
    const priceH = divider - top - volume - 6;
    const plotW = Math.floor(w * (end === this.limit ? .958 : 1));
    const ticks = Math.max(2, Math.floor(priceH / (mobile ? 42 : 48)));
    const a = start * 6, b = end * 6;
    const key = [start, end, plotW, ticks].join('/');
    if (this.key !== key || this.prevLines !== lines) {
      this.frame = this.engine.frame(rows.subarray(a, b), lines.subarray(a, b), plotW, ticks);
      this.key = key;
      this.prevLines = lines;
    }
    const f = this.frame;
    const [low, high, step] = f;
    const x = i => (i - start + .5) * plotW / count;
    const py = value => top + priceH * value;
    const y = price => py((high - price) / (high - low));
    const priceAt = pos => high - (high - low) * (pos - top) / priceH;
    const ry = value => divider + rsiH * (1 - value / 100);
    const index = pos => clamp(start + Math.floor(pos / plotW * count), start, end - 1);
    this.view = { w, plotW, priceAt, x, y, index, bottom, divider };
    const p = this.cursor;
    const hover = p && !this.drag && p.x >= 0 && p.x < w && p.y >= 0 && p.y < bottom;
    const selected = hover ? index(p.x) : end - 1;
    const cursorLeft = clamp(x(selected) - 66, 0, Math.max(0, w - 132));

    c.fillStyle = muted;
    c.textAlign = 'left';
    const last = rows[b - 2], rsi = lines[b - 4];
    const digits = Math.min(14, Math.max(coin.digits, Math.ceil(-Math.log10(step)) + (step < 1 ? 1 : 0)));
    for (let i = Math.ceil(priceAt(divider - 14) / step); i <= Math.floor(priceAt(12) / step); i++) {
      const value = i * step, pos = crisp(y(value));
      this.stroke(0, pos, w, pos, grid);
      if (hover && Math.abs(p.y - pos) < 18) continue;
      if (end !== this.limit || Math.abs(y(last) - pos) > 17) c.fillText(money(value, digits), w + 9, pos);
    }
    const maxTicks = Math.max(1, Math.floor(plotW / (mobile ? 68 : 89)));
    const rough = count / maxTicks;
    const stride = [1, 2, 3, 4, 6, 8, 12, 24, 48, 72, 96, 144, 288, 576, 1008, 2016, 4032, 8064, 16128, 32256, 64512]
      .find(n => n >= rough * .88) || Math.ceil(rough);
    const intraday = (rows[b - 6] - rows[a]) / maxTicks < 86400;
    let previousDay;
    c.textAlign = 'center';
    for (let i = Math.ceil(start / stride) * stride; i < end; i += stride) {
      const pos = crisp(x(i));
      if (pos < 21 || pos > w - 20) continue;
      this.stroke(pos, 0, pos, bottom, grid);
      if (hover && pos >= cursorLeft - 25 && pos < cursorLeft + 157) continue;
      const day = Math.floor(rows[i * 6] / 86400);
      const differentDay = day !== previousDay;
      c.fillStyle = differentDay ? '#c2cbd8' : muted;
      c.fillText(dateLabel(rows[i * 6], false, intraday && !differentDay), pos, bottom + 15);
      previousDay = day;
    }
    this.stroke(w + .5, 0, w + .5, bottom, '#292f39');
    this.stroke(0, bottom + .5, width, bottom + .5, '#292f39');

    if (rsiH) {
      c.fillStyle = '#a576ff0f';
      c.fillRect(0, ry(70), w, rsiH * .4);
      this.stroke(0, divider + .5, width, divider + .5, '#343a46');
      for (const n of [30, 50, 70]) {
        this.stroke(0, crisp(ry(n)), w, crisp(ry(n)), n === 50 ? '#303144' : '#4f4764', 1, [4, 5]);
        c.fillStyle = muted;
        c.textAlign = 'left';
        if (!Number.isFinite(rsi) || Math.abs(ry(rsi) - ry(n)) > 17) c.fillText(n.toFixed(2), w + 9, ry(n));
      }
    }

    const spacing = plotW / ((f.length - 4) / 12);
    const body = Math.max(1, Math.floor(spacing * .76));
    for (let i = 4; i < f.length; i += 12) {
      const pos = crisp(f[i] * plotW);
      const color = f[i + 4] <= f[i + 1] ? up : down;
      const left = Math.round(pos - body / 2);
      if (volume) {
        const h = f[i + 5] * volume;
        c.fillStyle = color + '76';
        c.fillRect(left, divider - 3 - h, body, h);
      }
      if (this.style === 'candles') {
        this.stroke(pos, py(f[i + 2]), pos, py(f[i + 3]), color);
        const o = py(f[i + 1]), close = py(f[i + 4]);
        c.fillStyle = color;
        c.fillRect(left, Math.min(o, close), body, Math.max(1, Math.abs(close - o)));
      }
    }
    const path = (field, color, project = py, weight = 1.6, fill = false) => {
      c.beginPath();
      let began = false;
      for (let i = 4; i < f.length; i += 12) {
        const v = f[i + field];
        if (!Number.isFinite(v)) { began = false; continue; }
        if (began) c.lineTo(f[i] * plotW, project(v));
        else c.moveTo(f[i] * plotW, project(v));
        began = true;
      }
      c.lineWidth = weight;
      c.strokeStyle = color;
      c.stroke();
      if (fill) {
        c.lineTo(f[f.length - 12] * plotW, divider);
        c.lineTo(f[4] * plotW, divider);
        const gradient = c.createLinearGradient(0, top, 0, divider);
        gradient.addColorStop(0, color + '55');
        gradient.addColorStop(1, color + '04');
        c.fillStyle = gradient;
        c.fill();
      }
    };
    if (this.style !== 'candles') path(4, '#6b9fff', py, 2, this.style === 'area');
    if (periods.bands) { path(9, colors.bands); path(10, colors.bands); }
    if (periods.vwap) path(11, colors.vwap);
    if (periods.sma) path(7, colors.sma);
    if (periods.ema) path(6, colors.ema);
    if (rsiH) path(8, colors.rsi, ry);

    if (end === this.limit) {
      const color = last >= rows[b - 5] ? up : down;
      this.stroke(0, crisp(y(last)), w, crisp(y(last)), color, 1, [3, 4]);
      this.tag(money(last, coin.digits), w, y(last), axis, color, '#071415');
    }
    if (rsiH && Number.isFinite(rsi)) this.tag(rsi.toFixed(2), w, ry(rsi), axis, '#9265d2');
    c.save();
    c.beginPath();
    c.rect(0, 0, w, divider);
    c.clip();
    if (!this.hidden) for (const mark of this.marks) this.drawMark(mark);
    if (this.anchor && this.cursor) this.drawMark({ tool: this.tool, a: this.anchor, b: this.point(this.cursor) });
    c.restore();

    if (hover) {
      const pos = crisp(x(selected));
      this.stroke(pos, 0, pos, bottom, '#9199aa', 1, [4, 4]);
      this.stroke(0, crisp(p.y), w, crisp(p.y), '#9199aa', 1, [4, 4]);
      const label = p.y > divider ? ((bottom - p.y) * 100 / rsiH).toFixed(2) : money(priceAt(p.y), coin.digits);
      this.tag(label, w, p.y, axis, '#414a5a');
      this.tag(dateLabel(rows[selected * 6], true), cursorLeft, bottom + 14, 132, '#414a5a');
    }
    this.events.legend(selected, rsiH ? divider : 0);
  }

  point(p) {
    const { index, priceAt } = this.view;
    const i = index(p.x) * 6;
    const price = priceAt(p.y);
    const nearest = this.snap ? this.rows.subarray(i + 1, i + 5)
      .reduce((a, b) => Math.abs(b - price) < Math.abs(a - price) ? b : a) : price;
    return { time: this.rows[i], price: nearest };
  }

  drawMark({ tool, a, b }) {
    const { w, x, y } = this.view;
    const c = this.ctx;
    const find = time => {
      let l = 0, r = this.limit;
      while (l < r) {
        const mid = (l + r) >>> 1;
        if (this.rows[mid * 6] < time) l = mid + 1;
        else r = mid;
      }
      return l;
    };
    const ia = find(a.time), ib = find(b.time);
    if (ia >= this.limit || ib >= this.limit) return;
    const l = x(ia), r = x(ib), u = y(a.price), v = y(b.price);
    const color = '#77a6ff';
    if (tool === 'horizontal') return this.stroke(0, u, w, u, color, 1.5);
    if (tool === 'trend') this.stroke(l, u, r, v, color, 2);
    if (tool === 'fib') {
      [0, .236, .382, .5, .618, .786, 1].forEach((ratio, i) => {
        const pos = v + (u - v) * ratio;
        const shade = ['#a3adbc','#e48083','#e8a85e','#76bea7','#3fca9f','#729cf3','#a3adbc'][i];
        this.stroke(l, pos, r, pos, shade, 1.4);
        c.textAlign = 'right';
        c.fillStyle = shade;
        c.fillText((ratio * 100).toFixed(1) + '%', Math.min(l, r) - 4, pos);
      });
    }
    if (tool === 'box' || tool === 'measure') {
      c.fillStyle = '#659cff20';
      c.fillRect(l, u, r - l, v - u);
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.strokeRect(l, u, r - l, v - u);
      if (tool === 'measure') {
        const pct = ((b.price / a.price - 1) * 100).toFixed(2);
        this.tag(`${pct}% · ${Math.abs(ia - ib)} bars`, clamp((l + r) / 2 - 66, 0, w - 132), Math.max(13, Math.min(u, v) - 16), 132, '#39558b');
      }
    }
    for (const [cx, cy] of [[l,u], [r,v]]) {
      c.beginPath();
      c.arc(cx, cy, 3, 0, 2 * Math.PI);
      c.fillStyle = color;
      c.fill();
    }
  }

  bind() {
    const el = this.canvas;
    const position = e => ({ x: e.offsetX, y: e.offsetY });
    el.addEventListener('wheel', e => {
      if (!this.view) return;
      e.preventDefault();
      this.zoom(e.deltaY > 0 ? 1.15 : .86, clamp(e.offsetX / this.view.plotW, 0, 1));
    }, { passive: false });
    el.onpointerdown = e => {
      if (!this.view || e.button !== 0 || !e.isPrimary) return;
      const p = this.cursor = position(e);
      if (p.x > this.view.w || p.y > this.view.bottom) return;
      el.setPointerCapture(e.pointerId);
      if (this.tool === 'cross') {
        this.drag = { x: p.x, end: this.end };
        el.style.cursor = 'grabbing';
      } else if (p.y < this.view.divider) {
        if (this.anchor || this.tool === 'horizontal') this.finish(p);
        else {
          this.anchor = this.point(p);
          this.origin = p;
        }
      }
      this.paint();
    };
    el.onpointermove = e => {
      if (!this.view || !e.isPrimary) return;
      this.cursor = position(e);
      if (this.drag) {
        const delta = (this.drag.x - e.offsetX) * this.count / this.view.plotW;
        this.window(this.count, this.drag.end + delta);
      } else this.paint();
    };
    el.onpointerup = e => {
      if (!e.isPrimary) return;
      const p = position(e);
      if (this.anchor && Math.hypot(this.origin.x - p.x, this.origin.y - p.y) > 5) this.finish(p);
      this.drag = null;
      this.cursor = p;
      el.style.cursor = '';
      this.paint();
    };
    el.onpointercancel = () => {
      this.drag = this.anchor = this.cursor = null;
      el.style.cursor = '';
      this.paint();
    };
    el.onpointerleave = () => { this.cursor = null; this.paint(); };
  }
  finish(p) {
    const b = this.point(p);
    this.marks.push({ tool: this.tool, a: this.anchor || b, b });
    this.redo = [];
    this.anchor = null;
    this.events.drawn();
  }
}
