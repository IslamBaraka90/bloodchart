import { byCode, caption } from './library.js';
import { visibleAt, secondsFor } from './intervals.js';
import { compareWindow } from './scales.js';
import { priceSeries } from './prices.js';

// The plotted bar and the observation's timestamp can differ for Ichimoku.
// Bound the input index as well as the display index during replay.
export function valueAt(plot, index, limit) {
  if (index>=limit && plot.shift<=0) return NaN;
  if (plot.mapping) {
    const last = plot.mapping[limit-1];
    if (last == null || last < 0 || index < 0) return NaN;
    // Project from the actual native close, including the elapsed part of
    // the current bucket. Never use timestamps from a hidden replay bar.
    const native = index < limit ? plot.mapping[index] : last +
      Math.floor((plot.bars[(limit-1)*6] + (index-limit+2)*plot.seconds -
        plot.nativeBars[last*6])/plot.nativeSeconds)-1;
    const source = native-plot.shift;
    return native >= 0 && source >= 0 && source <= last ? plot.data[source] : NaN;
  }
  const i = index - plot.shift;
  return i >= 0 && i < limit ? plot.data[i] : NaN;
}

export const seriesKey = item => [item.code,item.timeframe || 0,JSON.stringify(item.params)].join(':');

export function compute(engine, rows, items, interval, previous, book) {
  const cache = new Map();
  const mappings = new Map();
  const active = [];
  const seconds = secondsFor(interval) || book?.step;
  book?.use(items.filter(i=>i.enabled && visibleAt(i,interval) &&
    i.timeframe && i.timeframe!==interval).map(i=>i.timeframe));
  items.forEach((item, index) => {
    if (!item.enabled || !visibleAt(item,interval)) return;
    const def = byCode.get(item.code);
    const key = seriesKey(item);
    const tf = item.timeframe;
    const native = tf && tf!==interval ? book?.get(tf) : {rows};
    const source = native?.rows;
    const values = !source ? def.plots.map(()=>new Float64Array(0)) :
      cache.get(key) ?? previous?.get(key) ?? engine.indicator(source,def,item.params);
    if (source) cache.set(key, values);
    if (source && source!==rows && !mappings.has(tf)) {
      mappings.set(tf,engine.align(rows,source,seconds,secondsFor(tf),native.confirmed));
    }
    const mapping = mappings.get(tf);
    const ratio = mapping ? seconds/(tf*60) : 1;
    const shift = item.params.d || 0;
    const plots = def.plots.map((plot,k) => ({
      ...plot, ...item.plots[k], data:values[k], mapping, bars:rows, nativeBars:source, seconds, nativeSeconds:tf*60,
      shift: def.code===19 ? [0,0,shift,shift,-shift][k] : 0
    }));
    const future = def.code===19 ? Math.ceil(shift/ratio) : 0;
    const state = native?.state || (!source?'Unavailable':'');
    active.push({ item, def, plots, index, key, future, state, label:caption(item)+(state?' · '+state:'') });
  });
  return {
    cache, active, panes: active.filter(s=>s.def.pane),
    overlays: active.filter(s=>!s.def.pane && s.def.code!==46),
    volumes: active.filter(s=>s.def.code===46)
  };
}

function visibleBounds(series, start, end, limit, future = 0, positive = false) {
  let min = Infinity, max = -Infinity;
  for (const { plots } of series) {
    for (const plot of plots) {
      if (!plot.enabled) continue;
      const left = plot.mapping ? start : Math.max(0,start - plot.shift);
      const right = plot.mapping ? end+future : Math.min(limit,end + future - plot.shift);
      for (let i = left; i < right; i++) {
        const value = plot.mapping ? valueAt(plot,i,limit) : plot.data[i];
        if (positive && value<=0) continue;
        if (value < min) min = value;
        if (value > max) max = value;
      }
      if (plot.shape==='histogram') {
        min = Math.min(0,min);
        max = Math.max(0,max);
      }
    }
  }
  return Float64Array.of(min, max);
}

function paneScale(study, start, end, limit) {
  if (study.def.domain) return study.def.domain;
  let [low, high] = visibleBounds([study],start,end,limit);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return [0,1];
  for (const level of study.item.levels) {
    low = Math.min(level, low);
    high = Math.max(level, high);
  }
  const pad = (high-low)*.09 || Math.abs(high)*.1 || 1;
  return [low-pad, high+pad];
}

// A column corresponds to the same source bar as the reduced OHLC frame.
export function visibleFrame(chart, plotW, ticks, future) {
  const {rows,start,end,count,limit,studies} = chart;
  const mode = chart.scaleMode || 0;
  const bounds = visibleBounds(studies.overlays,start,end,limit,future,mode===1);
  const series=priceSeries(chart);
  if (series.synthetic && chart.profile?.enabled) {
    for (let j=start*6;j<end*6;j+=6) {
      bounds[0]=Math.min(bounds[0],rows[j+3]);
      bounds[1]=Math.max(bounds[1],rows[j+2]);
    }
  }
  const comparison=compareWindow(chart,bounds);
  const frame = chart.engine.frame(series.data,Float64Array.of(...bounds,mode,comparison.base,
    ...(chart.manual ? [...chart.manual,1] : [])),plotW,ticks);
  const columns = (frame.length-4)/12;
  const indices = new Int32Array(columns+future);
  const centers = new Float64Array(columns+future);
  for (let j=0; j<columns; j++) {
    indices[j] = series.map ? series.map[Math.floor((j+1)*series.map.length/columns)-1] :
      start + Math.floor((j+1)*count/columns) - 1;
    centers[j] = frame[4+j*12]*plotW;
  }
  for (let j=0; j<future; j++) {
    indices[columns+j] = end+j;
    centers[columns+j] = plotW + (j+.5)*plotW/count;
  }
  const scales = studies.panes.map(s=>paneScale(s,start,end,limit));
  const hasBars = studies.volumes.some(s => s.plots[0].enabled && !s.plots[0].mapping && !s.state);
  const volMax = Math.max(hasBars ? frame[3] : 0, visibleBounds(studies.volumes,start,end,limit)[1]);
  return { frame, series, centers, indices, columns, scales, volMax, ...comparison };
}

export function formatValue(value, digits = null) {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value)>=1e6) return value.toLocaleString('en-US', {notation:'compact', maximumFractionDigits:2});
  if (digits != null) return value.toLocaleString('en-US', {minimumFractionDigits:digits, maximumFractionDigits:digits});
  if (value !== 0 && Math.abs(value)<.1) return Number(value.toPrecision(4)).toString();
  return value.toLocaleString('en-US',{minimumFractionDigits:2, maximumFractionDigits:2});
}

function drawStudy(chart, study, y, bottom, fillBand = true) {
  const {ctx, limit, projection: {centers, indices, columns, frame}, view} = chart;
  const {item,def,plots} = study;
  const length = def.code===19 ? indices.length : columns;
  const width = Math.max(1,Math.floor(view.plotW / columns * .76));
  if (fillBand && def.fill && item.fill) {
    const [a,b] = def.fill.map(k=>plots[k]);
    if (a.enabled && b.enabled) {
      for (let j=1;j<length;j++) {
        const i = indices[j], prev = indices[j-1];
        const a0 = valueAt(a,prev,limit), a1 = valueAt(a,i,limit);
        const b0 = valueAt(b,prev,limit), b1 = valueAt(b,i,limit);
        if (!Number.isFinite(a0+a1+b0+b1) || (chart.scaleMode===1 && Math.min(a0,a1,b0,b1)<=0)) continue;
        ctx.fillStyle = (a1>=b1 ? a.color : b.color) + (def.code===19?'37':'15');
        ctx.beginPath();
        ctx.moveTo(centers[j-1],y(a0));
        ctx.lineTo(centers[j],y(a1));
        ctx.lineTo(centers[j],y(b1));
        ctx.lineTo(centers[j-1],y(b0));
        ctx.fill();
      }
    }
  }
  // Draw columns first, so signal lines stay visible on top.
  for (const plot of plots) {
    if (!plot.enabled || plot.shape!=='histogram') continue;
    for (let j=0;j<columns;j++) {
      // At low zoom a column may combine many candles. Match the combined
      // candle's volume and direction, accounting for inverted screen Y.
      const i=indices[j], k=4+j*12;
      const value=def.code===46 && !plot.mapping && !study.state ? frame[k+5]*frame[3] : valueAt(plot,i,limit);
      if (!Number.isFinite(value)) continue;
      const rising = def.code===46 ? frame[k+4]<=frame[k+1] :
        def.slope ? value>=valueAt(plot,i-1,limit) : value>=0;
      ctx.fillStyle = (rising?plot.color:item.negative) + (def.code===46?'82':'bf');
      const base = bottom ?? y(0);
      ctx.fillRect(Math.round(centers[j]-width/2),base,width,y(value)-base);
    }
  }
  for (const plot of plots) {
    if (!plot.enabled || plot.shape==='histogram') continue;
    ctx.beginPath();
    let began = false;
    ctx.fillStyle = ctx.strokeStyle = plot.color;
    ctx.lineWidth = plot.thickness;
    for (let j=0;j<length;j++) {
      const value = valueAt(plot, indices[j], limit);
      if (!Number.isFinite(value)) { began=false; continue; }
      const pos = y(value);
      if (!Number.isFinite(pos)) { began=false; continue; }
      if (plot.shape==='dots') {
        ctx.moveTo(centers[j]+plot.thickness,pos);
        ctx.arc(centers[j],pos,plot.thickness,0,Math.PI*2);
      } else if (began) ctx.lineTo(centers[j],pos);
      else { ctx.moveTo(centers[j],pos); began=true; }
    }
    if (plot.shape==='dots') ctx.fill();
    else ctx.stroke();
  }
}

export function paintStudies(chart, {axis, volume, paneHeight, hover, cursor}) {
  const {ctx, view:{w,divider,y}, studies, projection, end, limit} = chart;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0,0,w,divider);
  ctx.clip();
  for (const s of studies.overlays) drawStudy(chart,s,y);
  if (volume) {
    const bottom = divider-4;
    const vy = value=>bottom-value*(volume-2)/(projection.volMax||1);
    for (const s of studies.volumes) drawStudy(chart,s,vy,bottom);
  }
  ctx.restore();
  return studies.panes.map((s,index)=>{
    const top = divider+index*paneHeight;
    const [min,max] = projection.scales[index];
    const h = paneHeight - 33;
    const base = top + paneHeight - 8;
    const scale = value => base-(value-min)/(max-min)*h;
    const invert = point => min+(base-point)/h*(max-min);
    chart.stroke(0,top+.5,w+axis,top+.5,'#343a46');
    const primary = s.plots.find(plot=>plot.enabled);
    const last = valueAt(primary,end-1,limit);
    const marker = scale(last);
    const levels = s.item.levels;
    if (levels.length===2 && levels[0]>=min && levels[1]<=max) {
      ctx.fillStyle = primary.color+'11';
      ctx.fillRect(0,scale(levels[1]),w,scale(levels[0])-scale(levels[1]));
    }
    const labelY = [];
    for (const n of [...levels,max,min]) {
      const pos = Math.round(scale(n))+.5;
      if (pos < top+19 || pos > base+1) continue;
      if (levels.includes(n)) chart.stroke(0,pos,w,pos,'#465064',1,[4,5]);
      if (Math.abs(marker-pos)<17 || (hover && Math.abs(cursor.y-pos)<17) ||
          labelY.some(v=>Math.abs(v-pos)<17)) continue;
      ctx.fillStyle='#94a0b3';
      ctx.textAlign='left';
      ctx.fillText(formatValue(n),w+8,pos,axis-12);
      labelY.push(pos);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0,top,w,paneHeight);
    ctx.clip();
    drawStudy(chart,s,scale);
    ctx.restore();
    if (Number.isFinite(last) && !(hover && Math.abs(cursor.y-marker)<20)) {
      chart.tag(formatValue(last),w,Math.min(base-2,marker),axis,primary.color,'#0a101b');
    }
    return { s, top, invert };
  });
}
