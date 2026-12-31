import { compute, visibleFrame, paintStudies, formatValue } from './plots.js';
import { forward, inverse, paintComparison } from './scales.js';
import { lowerBound, drawSpecial } from './prices.js';
import { paintProfile } from './profile.js';
const bg = '#0e1117', grid = '#202630', muted = '#94a0b3', up = '#19b997', down = '#fa5366';
export const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
export const money = (n, digits) => Number.isFinite(n)
  ? n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—';
export const compact = n => n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const crisp = n => Math.floor(n) + .5;
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
export function dateLabel(seconds, full = false, intraday = true, precise = false) {
  const date = new Date(seconds * 1000);
  const day = date.getUTCDate() + ' ' + months[date.getUTCMonth()];
  const hour = date.toISOString().slice(11, precise || seconds%60!==0 ? 19 : 16);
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
    this.scaleMode = 0;
    this.boxes = {};
    this.reversal = 3;
    this.comparisons = [];
    this.tool = 'cross';
    this.hidden = this.snap = false;
    this.marks = [];
    this.redo = [];
    this.stage = canvas.parentElement;
    this.observer = new ResizeObserver(() => this.paint());
    this.observer.observe(this.stage);
    this.bind();
  }

  load(rows, coin, items, marks, preserve = false, interval = 0, frames = null) {
    const old = this.total;
    const behind = old - this.end;
    if (coin.id!==this.coin?.id) this.boxes={};
    this.coin = coin;
    this.derived = this.distribution = this.linkedTime = null;
    this.rows = rows;
    this.total = this.limit = rows.length / 6;
    this.interval = interval;
    this.frames = frames;
    this.studies = compute(this.engine, rows, items, interval, null, frames);
    this.marks = marks;
    this.redo = [];
    this.cursor = this.anchor = this.drag = null;
    if (preserve && old) this.window(this.count, this.limit - behind);
    else this.reset();
  }
  study(items, invalidate = false) {
    this.studies = compute(this.engine, this.rows, items, this.interval, invalidate ? null : this.studies.cache, this.frames);
    this.paint();
  }
  tick(rows, items) {
    const previousStart = this.rows[this.start*6];
    const follow = this.end === this.limit;
    this.rows = rows;
    this.total = this.limit = rows.length/6;
    this.study(items, true);
    let start = Math.min(this.start,this.total-1);
    while (start>0 && rows[start*6]>previousStart) start--;
    while (start+1<this.total && rows[start*6]<previousStart) start++;
    this.window(this.count, follow ? this.total : start+this.count);
  }
  reset() {
    this.auto();
    this.window(Math.max(36, Math.round((this.canvas.clientWidth - 90) / 7.8)), this.limit);
  }
  auto() {
    this.manual=null;
    this.events.scale?.(false);
    this.paint();
  }
  adjust(factor, bounds=this.manual || this.view, shift=0) {
    const [lo,hi]=Array.isArray(bounds)?bounds:[bounds.low,bounds.high];
    const mid=(hi+lo)/2+shift;
    const minSpan=Math.max(Math.abs(mid)*1e-10,1e-16);
    const span=clamp((hi-lo)*factor,minSpan,this.scaleMode===1?50:Math.max(1,Math.abs(mid))*1e5);
    if (!Number.isFinite(span+mid)) return;
    this.manual=[mid-span/2,mid+span/2];
    this.events.scale?.(true);
    this.paint();
  }
  window(count, end, emit=true) {
    this.count = clamp(Math.round(count), Math.min(emit?8:1, this.limit), this.limit);
    this.end = clamp(Math.round(end), this.count, this.limit);
    this.start = this.end - this.count;
    if (emit) this.events.range?.(this);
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
    c.fillText(text, x + width / 2, y + .5, width-6);
  }

  render() {
    const { canvas, ctx: c, rows, studies, start, end, count, coin } = this;
    const dpr = Math.min(devicePixelRatio || 1, 3);
    const paneCount = studies.panes.length;
    const compactPanes=this.stage.clientHeight<440;
    const height = Math.max(this.stage.clientHeight, compactPanes?216+105*paneCount:300+128*paneCount);
    canvas.style.height = height + 'px';
    const width = canvas.clientWidth;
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
    const paneHeight = paneCount ? Math.max(compactPanes?105:128, Math.min(190, Math.floor(bottom * Math.min(.2, .55 / paneCount)))) : 0;
    const divider = bottom - paneHeight*paneCount;
    const volume = studies.volumes.length ? Math.round(divider * .175) : 0;
    const labels = this.collapsed ? 0 : studies.overlays.length + studies.volumes.length;
    const top = Math.min(divider * .34, (mobile ? 54 : 36) + Math.min(labels,5)*22);
    const priceH = divider - top - volume - 6;
    const shift = Math.max(0, ...studies.overlays.map(s=>s.future));
    const plotW = Math.max(1, Math.floor(w * (end === this.limit ? Math.min(.958, Math.max(.60,count/(count+shift+1))) : 1)));
    const future = shift ? Math.min(shift,Math.floor((w-plotW)*count/plotW)) : 0;
    const ticks = Math.max(2, Math.floor(priceH / (mobile ? 42 : 48)));
    const a = start * 6, b = end * 6;
    const mode=this.scaleMode;
    const key = [start, end, this.limit, plotW, ticks, future,mode,this.style,this.boxes[this.style],this.reversal,this.manual,this.profile?.enabled].join('/');
    if (this.key !== key || this.previous !== studies) {
      this.projection = visibleFrame(this, plotW, ticks, future);
      this.key = key;
      this.previous = studies;
    }
    const f = this.projection.frame;
    const [low, high, step] = f;
    const {series}=this.projection;
    const {map,data}=series;
    const slots=data.length/6;
    const slot = pos => clamp(Math.floor(pos / plotW * slots),0,slots-1);
    const x = i => {
      if (!map || i<start || i>=end) return (i-start+.5)*plotW/count;
      return (Math.min(slots-1,lowerBound(data,rows[i*6]))+.5)*plotW/slots;
    };
    const py = value => top + priceH * value;
    const base=this.projection.base;
    const axisY = value => py((high-value)/(high-low));
    const y = price => axisY(forward(price,mode,base));
    const axisAt = pos => high - (high-low)*(pos-top)/priceH;
    const priceAt = pos => inverse(axisAt(pos),mode,base);
    const index = pos => map?map[slot(pos)]:start+slot(pos);
    this.view = { w, plotW, priceAt, x, y, index, bottom, divider,base,low,high,top,priceH };
    const p = this.cursor;
    const hover = p && !this.drag && p.x >= 0 && p.x < w && p.y >= 0 && p.y < bottom;
    const linked=this.linkedTime;
    const match=linked==null?-1:lowerBound(rows,linked+1,end)-1;
    const shared=!hover && match>=start && linked<rows[match*6]+(this.interval*60||this.frames?.step||1);
    const selected = hover ? index(p.x) : shared ? match : end - 1;
    const cursorX=map && hover ? (slot(p.x)+.5)*plotW/slots : x(selected);
    const cursorLeft = clamp(cursorX - 66, 0, Math.max(0, w - 132));
    const selectedSlot=hover?slot(p.x):shared?slot(cursorX):slots-1;
    this.readout=data.subarray(selectedSlot*6,selectedSlot*6+6);

    c.fillStyle = muted;
    c.textAlign = 'left';
    const last = data[data.length-2];
    if (this.manual || (p && p.x>=w)) {
      c.fillStyle=this.manual?'#151f30':'#141a24';
      c.fillRect(w,0,axis,divider);
      c.fillStyle=muted;
    }
    const digits = mode===1 ? coin.digits : Math.min(14,Math.max(mode>=2?2:coin.digits,Math.ceil(-Math.log10(step))+(step<1?1:0)));
    const display = (price,tick=false) => {
      const value = mode>=2 ? forward(price,mode,base) : price;
      return money(value,tick || mode>=2 ? digits : coin.digits)+(mode===2?'%':'');
    };
    const firstTick=Math.ceil(axisAt(divider-14)/step);
    for (let n=0; n<200 && firstTick+n<=Math.floor(axisAt(12)/step); n++) {
      const i=firstTick+n;
      const value = i * step, pos = crisp(axisY(value));
      this.stroke(0, pos, w, pos, grid);
      if (hover && Math.abs(p.y - pos) < 18) continue;
      if (end !== this.limit || Math.abs(y(last) - pos) > 17) c.fillText(display(inverse(value,mode,base),true), w+8,pos,axis-11);
    }
    const maxTicks = Math.max(1, Math.floor(plotW / (mobile ? 68 : 89)));
    const rough = slots / maxTicks;
    const stride = [1, 2, 3, 4, 6, 8, 12, 24, 48, 72, 96, 144, 288, 576, 1008, 2016, 4032, 8064, 16128, 32256, 64512]
      .find(n => n >= rough * .88) || Math.ceil(rough);
    const intraday = (rows[b - 6] - rows[a]) / maxTicks < 86400;
    let previousDay,previousPos=-100,previousIndex;
    c.textAlign = 'center';
    for (let n=map?0:Math.ceil(start/stride)*stride; n<(map?slots:end); n+=stride) {
      const i=map?map[n]:n;
      const pos=crisp(map?(n+.5)*plotW/slots:x(i));
      if (pos < 21 || pos > w - 20 || i===previousIndex || pos-previousPos<(mobile?58:68)) continue;
      previousIndex=i;
      previousPos=pos;
      this.stroke(pos, 0, pos, bottom, grid);
      if (hover && pos >= cursorLeft - 25 && pos < cursorLeft + 157) continue;
      const day = Math.floor(rows[i * 6] / 86400);
      const differentDay = day !== previousDay;
      c.fillStyle = differentDay ? '#c2cbd8' : muted;
      c.fillText(dateLabel(rows[i * 6], false, intraday && !differentDay,this.interval<1), pos, bottom + 15);
      previousDay = day;
    }
    this.stroke(w + .5, 0, w + .5, bottom, '#292f39');
    this.stroke(0, bottom + .5, width, bottom + .5, '#292f39');

    this.profileStats=paintProfile(this);
    c.save();
    c.beginPath();
    c.rect(0,0,w,divider);
    c.clip();
    const spacing = plotW / ((f.length - 4) / 12);
    const body = Math.max(1, Math.floor(spacing * .76));
    for (let i = 4; i < f.length; i += 12) {
      const pos = crisp(f[i] * plotW);
      const color = f[i + 4] <= f[i + 1] ? up : down;
      const left = Math.round(pos - body / 2);
      if (series.warning) break;
      if (this.style==='kagi' || this.style==='pnf') {
        drawSpecial(this,(i-4)/12,pos,body,color);
      } else if (this.style !== 'line' && this.style !== 'area') {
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
    if (this.style==='area' || this.style==='line') path(4, '#6b9fff', py, 2, this.style === 'area');
    c.restore();
    const panes = paintStudies(this, {axis, volume, paneHeight, hover, cursor:p});
    paintComparison(this);

    const positions=[];
    for (const level of this.events.alertLevels()) {
      const pos=crisp(y(level));
      if (!Number.isFinite(pos) || pos<12 || pos>divider-12) continue;
      this.stroke(0,pos,w,pos,'#edb455',1,[7,5]);
      if ((end===this.limit && Math.abs(y(last)-pos)<21) || (hover && Math.abs(p.y-pos)<21) ||
          positions.some(v=>Math.abs(v-pos)<21)) continue;
      this.tag(display(level),w,pos,axis,'#edb455','#14181f');
      positions.push(pos);
    }
    if (end === this.limit && !series.warning && y(last)>10 && y(last)<divider-10) {
      const color = last >= data[data.length-5] ? up : down;
      this.stroke(0, crisp(y(last)), w, crisp(y(last)), color, 1, [3, 4]);
      this.tag(display(last), w, y(last), axis, color, '#071415');
    }
    c.save();
    c.beginPath();
    c.rect(0, 0, w, divider);
    c.clip();
    if (!this.hidden) for (const mark of this.marks) this.drawMark(mark);
    if (this.anchor && this.cursor) this.drawMark({ tool: this.tool, a: this.anchor, b: this.point(this.cursor) });
    c.restore();

    if (shared) {
      this.stroke(crisp(cursorX),0,crisp(cursorX),bottom,'#84b2fb',1,[4,4]);
      this.tag(dateLabel(rows[selected*6],true,true,this.interval<1),cursorLeft,bottom+14,132,'#38537c');
    }
    if (hover) {
      const pos = crisp(cursorX);
      this.stroke(pos, 0, pos, bottom, '#9199aa', 1, [4, 4]);
      this.stroke(0, crisp(p.y), w, crisp(p.y), '#9199aa', 1, [4, 4]);
      const pane = panes.findLast(pane => p.y >= pane.top);
      const label = pane ? formatValue(pane.invert(p.y)) : display(priceAt(p.y));
      this.tag(label, w, p.y, axis, '#414a5a');
      this.tag(dateLabel(rows[selected * 6], true,true,this.interval<1), cursorLeft, bottom + 14, 132, '#414a5a');
    }
    this.events.legend(selected, panes);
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
    if (!Number.isFinite(u+v)) return;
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
    const ruler = e => this.view && e.offsetX>=this.view.w && e.offsetY<this.view.divider;
    const hint = e => {
      el.style.cursor=ruler(e)?'ns-resize':'';
      if (ruler(e)) el.title='Drag up to expand, down to compress. Double-click to fit prices.';
      else el.removeAttribute('title');
    };
    el.ondblclick=e=>{ if (ruler(e)) { e.preventDefault(); this.auto(); } };
    el.addEventListener('wheel', e => {
      if (ruler(e)) {
        e.preventDefault();
        this.adjust(e.deltaY>0?1.15:1/1.15);
        return;
      }
      if (!this.view || (this.stage.scrollHeight>this.stage.clientHeight && !e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      this.zoom(e.deltaY > 0 ? 1.15 : .86, clamp(e.offsetX / this.view.plotW, 0, 1));
    }, { passive: false });
    el.onpointerdown = e => {
      if (!this.view || e.button !== 0 || !e.isPrimary) return;
      const p = this.cursor = position(e);
      if (ruler(e)) {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        this.drag={ruler:true,y:p.y,bounds:this.manual || this.view};
        el.style.cursor='ns-resize';
        this.events.cursor?.(null);
        return;
      }
      if (p.x > this.view.w || p.y > this.view.bottom) return;
      el.setPointerCapture(e.pointerId);
      if (this.tool === 'cross') {
        this.drag = { x:p.x, y:p.y, end:this.end, bounds:this.manual,
          scroll:this.stage.scrollTop, touchY:e.pointerType==='touch'?e.clientY:null };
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
      if (this.drag?.ruler) {
        const dy=e.offsetY-this.drag.y;
        if (Math.abs(dy)>2 || this.drag.moved) {
          this.drag.moved=true;
          this.adjust(Math.exp(clamp(dy/Math.max(110,this.view.priceH*.42),-6,6)),this.drag.bounds);
        }
      } else if (this.drag) {
        const d=this.drag;
        if (d.touchY!=null && this.stage.scrollHeight>this.stage.clientHeight && (!d.bounds || d.y>=this.view.divider)) {
          const dy=d.touchY-e.clientY;
          if (d.scrolling==null && Math.hypot(e.offsetX-d.x,dy)>5) d.scrolling=Math.abs(dy)>Math.abs(e.offsetX-d.x);
          if (d.scrolling) {
            this.stage.scrollTop=d.scroll+dy;
            return;
          }
        }
        if (this.drag.bounds) {
          const [lo,hi]=this.drag.bounds;
          this.adjust(1,this.drag.bounds,(e.offsetY-this.drag.y)*(hi-lo)/this.view.priceH);
        }
        const delta = (this.drag.x - e.offsetX) * this.count / this.view.plotW;
        if (Math.round(this.drag.end+delta)!==this.end) this.window(this.count, this.drag.end + delta);
        else this.paint();
      } else {
        hint(e);
        this.events.cursor?.(e.offsetX<this.view.w && e.offsetY<this.view.bottom ?
          this.rows[this.view.index(e.offsetX)*6] : null);
        this.paint();
      }
    };
    el.onpointerup = e => {
      if (!e.isPrimary) return;
      const p = position(e);
      if (this.drag?.ruler) {
        if (e.pointerType==='touch' && !this.drag.moved) {
          if (performance.now()-(this.tap??-1000)<320) this.auto();
          this.tap=performance.now();
        }
      } else if (this.anchor && Math.hypot(this.origin.x - p.x, this.origin.y - p.y) > 5) this.finish(p);
      this.drag = null;
      this.cursor = p;
      hint(e);
      this.paint();
    };
    el.onpointercancel = () => {
      this.drag = this.anchor = this.cursor = null;
      el.style.cursor = '';
      this.paint();
    };
    el.onpointerleave = () => { this.cursor = null; this.events.cursor?.(null); this.paint(); };
  }
  finish(p) {
    const b = this.point(p);
    this.marks.push({ tool: this.tool, a: this.anchor || b, b });
    this.redo = [];
    this.anchor = null;
    this.events.drawn();
  }
}
