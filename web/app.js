import { createEngine } from './engine.js';
import { coins, intervals, demoQuotes, market, quotesFor, parseCSV, aggregatePeriod } from './data.js';
import { intervalName, demoBars, krakenStep, validInterval, restriction, customPicker } from './intervals.js';
import { KrakenFeed, mergeBar } from './stream.js';
import { FrameBook } from './frames.js';
import { Templates } from './templates.js';
import { AlertBook } from './alerts.js';
import { ComparePanel } from './compare.js';
import { LayoutManager } from './layouts.js';
import { scales } from './scales.js';
import { defaults, profileForm, validProfile } from './profile.js';
import { styles, describeStyle, typeMenu, isDerived } from './prices.js';
import { snapshotFor, marketPicker, byId, catalog as markets, provider } from './markets.js';
import { Split } from './split.js';
import { icon, coinIcon } from './icons.js';
import { StudyPanel } from './study-panel.js';
import { valueAt, formatValue } from './plots.js';
import { Chart, money, dateLabel, compact, clamp } from './chart.js';

const $ = id => document.getElementById(id);
const press = (el, value) => el.setAttribute('aria-pressed', String(value));
const sign = n => n > 0 ? '+' : '';
const tone = n => n >= 0 ? 'up' : 'down';
const pct = n => sign(n) + n.toFixed(2) + '%';
const divider = '<div class="divider"></div>';
const space = '<div class="space"></div>';
const small = matchMedia('(max-width: 860px)');
let engine, chart, demo, file, request = 0, refreshed, timer, toastTimer, loading = false;
let minutes = 60, source = 'demo', coin = coins[0], quotes = {}, range = '';
let replay = false, speed = 1, stale = false;
let studies, alerts, templates, stream, streamState='', frames, quotePaint, lastUpdate=0;
const tools = {
  cross: 'Crosshair & pan (Esc)', trend: 'Trend line (T)', horizontal: 'Horizontal line (H)',
  fib: 'Fibonacci retracement', box: 'Rectangle', measure: 'Measure change (M)'
};
const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem('bloodchart.' + key)) ?? fallback; }
  catch { return fallback; }
};
function save(key, value) {
  try { localStorage.setItem('bloodchart.' + key, JSON.stringify(value)); return true; }
  catch { notify('Storage unavailable. Changes will last until you close this tab.'); return false; }
}
const initial = coins.slice(0, 9).map(c => c.id);
const favorites = read('watchlist', initial);
let watch = coins.filter(c => Array.isArray(favorites) && favorites.includes(c.id));
if (!watch.length) watch = coins.slice(0, 9);
coin = watch[0];
let nativeRows, recent=[];
let compare, layouts, split, marketRequest;
const savedIntervals=read('recentIntervals',[]);
if (Array.isArray(savedIntervals)) recent=savedIntervals.filter(validInterval).slice(0,8);

function notify(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4300);
}
function control(id, content, action) {
  const el = $(id);
  el.innerHTML = content;
  el.title ||= el.getAttribute('aria-label') || '';
  el.onclick = action;
}
function menu(id, options) {
  const el = $('menu');
  if (!el.hidden && el.dataset.parent === id) { el.hidden = true; return; }
  el.dataset.parent = id;
  el.replaceChildren();
  for (const [name, glyph, action, selected] of options) {
    const button = document.createElement('button');
    button.innerHTML = (glyph ? icon(glyph, 17) : '') + name + space + (selected ? icon('check', 16) : '');
    if (selected) button.className = 'selected';
    button.onclick = () => { el.hidden = true; action(); };
    el.append(button);
  }
  el.hidden = false;
  const pos = $(id).getBoundingClientRect();
  el.style.left = clamp(pos.left, 6, innerWidth - el.offsetWidth - 6) + 'px';
  el.style.top = Math.min(pos.bottom + 7, innerHeight - el.offsetHeight - 6) + 'px';
}
function modal(title, content) {
  const el = $('modal');
  el.innerHTML = `<div class="flex head"><h2>${title}</h2>${space}<button id="dismiss" aria-label="Close">${icon('close')}</button></div>${content}`;
  $('dismiss').onclick = () => el.close();
  if (!el.open) el.showModal();
}
function sidebar(open) {
  document.body.classList.toggle('collapsed', !open);
  press($('sidebar'), open);
}
function symbolDialog(edit = false, selected=select, current=coin, initial='All', title='Find a symbol') {
  if (!edit) return marketPicker({coins,coin:current,modal,icon,coinIcon,selected,initial,title});
  modal(edit ? 'Edit watchlist' : 'Find a symbol',
    '<input type="search" id="query" placeholder="Search name or symbol" aria-label="Search name or symbol"><div id="results"></div>');
  const filter = () => {
    const list = $('results');
    list.replaceChildren();
    for (const asset of coins) {
      if (!(asset.pair + ' ' + asset.name).toLowerCase().includes($('query').value.toLowerCase().trim())) continue;
      const row = document.createElement('button');
      const added = watch.includes(asset);
      row.className = 'item';
      row.innerHTML = coinIcon(asset.id) + asset.pair + ' <small>' + asset.name + '</small>' + space +
        (edit ? icon(added ? 'check' : 'plus', 16) : (asset === coin ? icon('check', 16) : ''));
      if (edit) press(row, added);
      row.onclick = () => {
        if (edit) {
          if (added && watch.length === 1) return;
          watch = added ? watch.filter(a => a !== asset) : [...watch, asset];
          save('watchlist', watch.map(c => c.id));
          filter();
          listQuotes();
        } else {
          $('modal').close();
          selected(asset);
        }
      };
      list.append(row);
    }
    if (!list.children.length) list.innerHTML = '<p>No matching symbols</p>';
  };
  filter();
  $('query').oninput = filter;
  $('query').onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('results').querySelector('button')?.click();
    }
  };
  $('query').focus();
}
function indicatorActions(e) {
  const button = e.target.closest('[data-study]');
  if (!button) return;
  const index = Number(button.dataset.study);
  const item = studies.items[index];
  if (!item) return;
  if (button.dataset.action === 'edit') studies.settings(item.code, index);
  else if (button.dataset.action === 'alert') {
    const s=chart.studies.active.find(s=>s.index===index);
    const k=s?.plots.findIndex(p=>p.enabled && p.shift>=0);
    if (k>=0) alerts.form(null,s.key+'#'+k);
    else notify('Enable a current plot to create an alert.');
  }
  else studies.change(index, button.dataset.action);
}

function studyLabel(s) {
  const plots = s.plots.map((plot,k) => plot.enabled ?
    `<b title="${plot.name}" data-plot="${k}" style="color:${plot.color}"></b>` : '').join('');
  return `<div class="studyLegend" data-label="${s.index}">
    <button data-study="${s.index}" data-action="edit" title="${s.def.name} settings">
      <i class="swatch" style="background:${s.plots.find(p=>p.enabled).color}"></i>${s.label}</button>
    <span class="readouts">${plots}</span>
    <span class="legendTools">
      <button data-study="${s.index}" data-action="alert" title="Alert on ${s.def.short}">${icon('bell',15)}</button>
      <button data-study="${s.index}" data-action="hide" title="Hide ${s.def.short}">${icon('eye',15)}</button>
      <button data-study="${s.index}" data-action="edit" title="Edit ${s.def.short}">${icon('config',15)}</button>
      <button data-study="${s.index}" data-action="remove" title="Remove ${s.def.short}">${icon('close',15)}</button>
    </span></div>`;
}

let lastLegend;
function showStudies(i, panes) {
  const key=chart.studies.active.map(s=>s.index+':'+s.label).join('|');
  if (lastLegend !== key) {
    lastLegend = key;
    $('values').innerHTML = chart.studies.active.filter(s=>!s.def.pane).map(studyLabel).join('');
    $('toggleValues').hidden = !$('values').childElementCount;
    $('paneLabels').innerHTML = panes.map(p=>studyLabel(p.s)).join('');
    $('studyBadge').textContent = chart.studies.active.length || '';
    $('studies').title = 'Indicators (I) · ' + chart.studies.active.length + ' visible';
  }
  const top = $('legend').offsetTop + $('legend').offsetHeight + 6;
  $('values').style.top = top + 'px';
  $('values').style.maxHeight = Math.max(42, (chart.view.divider-top)*.48) + 'px';
  panes.forEach((p,k) => { $('paneLabels').children[k].style.top = p.top+4+'px'; });
  for (const s of chart.studies.active) {
    const el = document.querySelector('[data-label="'+s.index+'"]');
    let displayed = 0;
    for (const field of el.querySelectorAll('[data-plot]')) {
      const plot = s.plots[field.dataset.plot];
      const v = valueAt(plot, i, chart.limit);
      field.hidden = !Number.isFinite(v);
      if (field.hidden) continue;
      displayed++;
      field.textContent = s.def.code===46 ? compact(v) : formatValue(v,s.def.pane?null:coin.digits);
      if (plot.shape==='histogram') {
        const positive = s.def.code===46 ? chart.rows[i*6+4]>=chart.rows[i*6+1] :
          s.def.slope ? v>=valueAt(plot,i-1,chart.limit) : v>=0;
        field.style.color = positive ? plot.color : s.item.negative;
      }
    }
    el.querySelector('.readouts').classList.toggle('empty', !displayed);
  }
}

function help() {
  modal('Using BloodChart', `<p>Press <kbd>I</kbd> to search the indicator library. Click a study name to add it, or its sliders to configure it first. Click a chart legend to edit a study. Use On chart to unhide or reorder studies.</p><p>Scroll to zoom around the cursor. Drag to pan. Select a drawing tool and drag or choose two points. The magnet snaps drawings to OHLC prices.</p>
    <p>Drag the right-hand price ruler up to expand candles or down to compress them. In manual mode you can drag the chart vertically. Double-click the ruler or use Auto to fit prices. Shift + ↑ / ↓ also scales the candles.</p>
    <p>Press <kbd>S</kbd> for synchronized charts or <kbd>V</kbd> for the volume profile. Click a synthetic chart label to inspect its settings. Indicators, alerts and CSV exports always use source candles.</p>
    <p>If panes extend below the chart, scroll to see them. Hold Ctrl or Command while scrolling to zoom. Use the chevron next to the ticker to collapse indicator labels.</p>
    <p>Replay hides the latest bars. Step through one bar at a time or press play. Drawings are saved per market, data source and interval in this browser.</p>
    <p><kbd>/</kbd> Search &nbsp; <kbd>Home</kbd> Reset &nbsp; <kbd>Esc</kbd> Cancel</p>
    <p><kbd>T</kbd> Trend &nbsp; <kbd>H</kbd> Horizontal &nbsp; <kbd>M</kbd> Measure</p>
    <p><kbd>Ctrl Z</kbd> Undo &nbsp; <kbd>Ctrl Y</kbd> Redo &nbsp; <kbd>+ / −</kbd> Zoom</p>
    <p>Press <kbd>A</kbd> for alerts or <kbd>L</kbd> for templates. Alerts monitor this open chart. Test Demo and CSV rules by stepping forward in Replay. Choose a study’s Timeframe in Inputs to sample closed candles from another interval.</p>
    <p>Press <kbd>C</kbd> for custom intervals or <kbd>B</kbd> to compare up to four other symbols. Percentages start at the first visible candle shared by all symbols. Use the scale menu below the chart for linear, logarithmic, percentage or indexed values.</p>
    <p>Press <kbd>W</kbd> to save or open a chart layout on this device. A layout includes the view, watchlist, drawings, studies and comparisons. Use Previous layout to return to the view you just left.</p>
    <p>Demo prices are synthetic. Select Kraken for live updates. A green dot means the stream is connected. During reconnection the app tries to refresh snapshots every minute. The latest candle may be unfinished.</p>
    <p>Import a CSV with the header <code>time,open,high,low,close,volume</code> and numeric rows in increasing Unix seconds. Files stay on this device.</p>`);
}

function spark(line, change) {
  if (!line) return '<span></span>';
  const lo = Math.min(...line), hi = Math.max(...line);
  const points = Array.from(line, (price, i) =>
    (i * 63 / (line.length - 1)).toFixed(1) + ',' + (20 - (price - lo) * 18 / (hi - lo || 1)).toFixed(1)).join(' ');
  return `<svg class="spark ${tone(change)}" aria-hidden="true" viewBox="0 0 64 23"><polyline points="${points}" stroke-width="1.4" stroke-linejoin="round" stroke="currentColor" fill="none"/></svg>`;
}
function listQuotes() {
  const list = $('pairs');
  list.replaceChildren();
  const history = source === 'csv' || source==='market' || replay;
  document.querySelector('.sidehead h2').textContent = history ? 'Recent candles' : 'Watchlist';
  $('add').hidden = history;
  $('columns').hidden = history;
  if (history) {
    const rows = chart.rows;
    list.innerHTML = '<div class="history muted"><span>Open time · UTC</span><span>Close</span><span>Change</span></div>';
    for (let index = chart.limit - 1; index >= Math.max(0, chart.limit - 20); index--) {
      const pos = index * 6;
      const close = rows[pos + 4], change = (close / rows[pos + 1] - 1) * 100;
      const time = dateLabel(rows[pos], true);
      list.insertAdjacentHTML('beforeend', `<div class="history"><span>${time}</span><span>${money(close, coin.digits)}</span><span class="${tone(change)}">${pct(change)}</span></div>`);
    }
    return;
  }
  for (const asset of watch) {
    const row = document.createElement('button');
    row.className = 'row' + (asset === coin ? ' current' : '');
    row.dataset.asset = asset.id;
    const q = quotes[asset.id];
    const last = q?.stats[3], change = q?.stats[5];
    row.innerHTML = `<span class="flex">${coinIcon(asset.id)}<strong>${asset.pair}</strong></span>
      ${spark(q?.line, change)}<span>${money(last, asset.digits)}</span>
      <span class="${tone(change)}">${q ? pct(change) : '—'}</span>`;
    row.onclick = () => select(asset);
    list.append(row);
  }
}
function detail() {
  const local = replay || source === 'csv' || source==='market';
  const stats = local ? engine.summary(chart.rows.subarray(0, chart.limit * 6)) : quotes[coin.id].stats;
  const [open, high, low, last, volume, change] = stats;
  const position = high === low ? 50 : clamp((last - low) * 100 / (high - low), 0, 100);
  const currency = source === 'csv' ? '' : source==='market'?coin.currency.replace(/[^a-z0-9]/gi,''):'USD';
  const label = local ? 'Series' : 'Day';
  const value = v => money(v, coin.digits);
  const state = replay ? 'Replay' : source === 'demo' ? 'Demo data' : source === 'csv' ? 'Local file' : source==='market' ? provider+' · Snapshot' :
    (stale ? 'Stale' : streamState) + ' · ' + refreshed.toISOString().slice(11, 19) + ' UTC';
  $('detail').innerHTML = `<div class="flex">${coinIcon(coin.id, 25)}<h2>${coin.pair}</h2>${space}<small class="muted">${state}</small></div>
    <div class="quote">${value(last)} <small>${currency}</small></div>
    <div class="change ${tone(change)}">${sign(last-open)}${value(last-open)} &nbsp; (${pct(change)})</div>
    <div class="spread"><div class="between"><span>${value(low)}</span><span class="muted">${label} range</span><span>${value(high)}</span></div>
    <div class="gauge"><i style="left:${position}%"></i></div></div>
    <div class="between"><span class="muted">${label} volume</span><span>${volume || !coin.market ? compact(volume) : 'Unavailable'} ${currency && !coin.market ? coin.id : ''}</span></div>`;
}
function legend(i, panes) {
  compare.legend(i);
  const o = 0, r = chart.readout;
  const format = v => money(v, coin.digits);
  describeStyle(chart,$('derived'),modal);
  $('ohlc').hidden=!!chart.projection.series.warning;
  const stats=chart.profileStats;
  $('profileStats').hidden=!stats;
  $('viewInfo').hidden=!stats && $('derived').hidden;
  if (stats) {
    const text=stats.total?`VRVP · Est.   POC ${format(stats.poc)}   VAH ${format(stats.vah)}   VAL ${format(stats.val)}`:'VRVP · No volume reported';
    if ($('profileStats').textContent!==text) $('profileStats').textContent=text;
  }
  const delta = (r[o + 4] / r[o + 1] - 1) * 100;
  const style = tone(delta);
  $('ohlc').innerHTML = ['O','H','L','C'].map((name, k) =>
    `<span>${name} <b class="${style}">${format(r[o + 1 + k])}</b></span>`).join('') +
    `<b class="${style} wide">${pct(delta)}</b>`;
  showStudies(i, panes);
  if (range && (chart.end !== chart.limit || chart.count !== rangeCount(range))) setRange('');
}

function sourceMenu() {
  const target=minutes>=1?minutes:60;
  const crypto=coin===file?.coin || coin.market ? watch[0] : coin;
  const choices = [
    ['Demo data', 'candles', () => load('demo', crypto, target), source === 'demo'],
    ['Kraken · Live stream', 'refresh', () => load('kraken', crypto, restriction(target,'kraken')?60:target), source === 'kraken'],
    ['Global markets · Snapshot','search',()=>symbolDialog(false,select,coin,'Stocks'),source==='market'],
    ['Import CSV', 'upload', () => $('csv').click()],
    ['Export CSV', 'export', exportCSV]
  ];
  if (source === 'kraken' && !replay) choices.push(['Reconnect and refresh', 'clock', () => stream?.start(true)]);
  if (source==='market' && !replay) choices.push(['Reload snapshot','refresh',()=>load(source,coin,minutes)]);
  menu('source', choices);
}
function select(asset) {
  if (small.matches) sidebar(false);
  const mode=asset.market?'market':source==='kraken'?'kraken':'demo';
  load(mode,asset,minutes>=1?minutes:60);
}
function available() {
  return [...new Set([0,...intervals.keys(),minutes,...recent])].filter(m=>!restriction(m,source,file))
    .map(m=>[m,intervalName(m)]);
}
function customInterval() {
  customPicker(modal,source,file,minutes,recent,m=>load(source,coin,m),m=>{
    recent=recent.filter(i=>i!==m);
    save('recentIntervals',recent);
    controls();
  });
}
function changeScale(mode) {
  if (!Number.isInteger(mode) || !scales[mode]) mode=0;
  if (chart.scaleMode!==mode) chart.auto();
  chart.scaleMode=mode;
  save('scale',mode);
  const caption=['Linear','Log','%','100'][mode];
  control('scaleMode',caption+icon('down',12),()=>menu('scaleMode',scales.map((name,i)=>
    [name,null,()=>changeScale(i),i===chart.scaleMode])));
  $('scaleMode').title='Price scale · '+scales[mode]+(mode>=2?' from the first shared visible close':'');
  $('scaleMode').setAttribute('aria-pressed',String(mode!==0));
  chart.paint();
}
function controls() {
  const label = intervalName(minutes);
  document.title = coin.pair + ' · ' + label + ' — BloodChart';
  $('ticker').innerHTML=coinIcon(coin.id,24)+'<span></span><small></small>';
  const name=coin.name+(source==='csv' || coin.market?'':' / U.S. Dollar');
  $('ticker').querySelector('span').textContent=name;
  $('ticker').title=name;
  $('ticker').querySelector('small').textContent='· '+[label,coin.venue,coin.currency].filter(Boolean).join(' · ');
  $('asOf').hidden=!coin.market || replay;
  $('asOf').textContent=coin.market && !replay?provider+' · Last bar '+coin.asOf+' UTC':'';
  control('symbol', icon('search', 17) + coin.pair, () => symbolDialog());
  sourceButton();
  $('intervals').replaceChildren();
  const options = available().map(([n, text]) => {
    const button = document.createElement('button');
    button.textContent = text;
    press(button, n === minutes);
    button.onclick = () => load(source, coin, n);
    if (intervals.has(n) || n===0) $('intervals').append(button);
    return [text, null, button.onclick, n === minutes];
  });
  options.push(['Custom interval…','clock',customInterval]);
  const custom=minutes!==0 && !intervals.has(minutes);
  control('intervalMenu','<span class="'+(custom?'customLabel':'intervalLabel')+'">'+label+'</span>'+icon('down',13),()=>menu('intervalMenu',options));
  press($('intervalMenu'),custom);
  control('type', icon(chart.style) + icon('down', 13), () => typeMenu(chart,'type',menu,modal,controls));
  $('type').title=styles[chart.style]+' · Chart style';
  listQuotes();
  detail();
  updateTools();
}
function key() { return 'draw.' + source + '.' + coin.id + '.' + minutes; }

function sourceButton() {
  const realtime = source==='kraken' && !replay;
  const status = stale ? 'Stale' : streamState;
  const label = source==='demo' ? 'Demo' : source==='csv' ? 'CSV' : source==='market'?'Snapshot':'Kraken';
  const dot = realtime && status==='Live' ? 'kraken' : source==='csv' ? 'csv' : '';
  const suffix = realtime ? '<span class="feedState">'+status+'</span>' : '';
  control('source','<i class="dot '+dot+'"></i>'+label+suffix+icon('down',13),sourceMenu);
  $('source').dataset.stream=realtime?status:'';
  $('source').title=realtime ? 'Kraken · '+status+' · Data sources' : source==='market'?provider+' snapshot · May be delayed · Reload from this menu':'Data sources and CSV files';
}

function alertContext() {
  const simulation = replay || source!=='kraken';
  const channel=simulation?'Replay':'Live';
  const label=intervalName(minutes);
  const market=[source==='kraken'?'Kraken':source==='csv'?'CSV':source==='market'?'Snapshot':'Demo',coin.pair,label,channel].join(' · ');
  return {chart,simulation,market,playing:replay,status:streamState,
    scope:[source,source==='csv'?file.id:coin.id,minutes,channel].join('/')};
}

function setQuote(asset,last) {
  const stats=quotes[asset.id]?.stats;
  if (!stats || replay || source!=='kraken') return;
  stats[1]=Math.max(stats[1],last);
  stats[2]=Math.min(stats[2],last);
  stats[3]=last;
  stats[5]=(last/stats[0]-1)*100;
  if (quotePaint) return;
  quotePaint=requestAnimationFrame(()=>{
    quotePaint=0;
    if (replay || source!=='kraken') return;
    for (const asset of watch) {
      const row=$('pairs').querySelector('[data-asset="'+asset.id+'"]');
      const q=quotes[asset.id]?.stats;
      if (!row || !q) continue;
      row.children[2].textContent=money(q[3],asset.digits);
      row.children[3].className=tone(q[5]);
      row.children[3].textContent=pct(q[5]);
    }
    detail();
  });
}

function stopStream() {
  stream?.stop();
  stream=null;
  streamState='';
}
function replaceHistory(result) {
  nativeRows=result.base;
  quotes=result.quotes;
  refreshed=new Date();
  stale=false;
  chart.tick(result.rows,studies.items);
  compare.refresh();
  frames.refresh(true);
  alerts.reset();
  listQuotes();
  detail();
}

function startStream(recover=false) {
  stopStream();
  if (source!=='kraken' || replay) return;
  const step=krakenStep(minutes);
  const feed = stream = new KrakenFeed(coin,step,{
    symbols:()=>compare.symbols(),
    extra:(asset,bar)=>compare.update(asset,bar),
    status(state) {
      streamState=state;
      if (state==='Live') { stale=false; alerts.reset(); }
      sourceButton(); detail();
    },
    quote:setQuote,
    async recover() {
      const result=await market(engine,coin,minutes);
      return ()=>replaceHistory(result);
    },
    bar(bar,baseline) {
      const before=chart.rows;
      const base=mergeBar(nativeRows,bar,step);
      if (!base) return false;
      if (base===nativeRows) return true;
      nativeRows=base;
      const rows=aggregatePeriod(engine,base,step,minutes);
      const rollover=rows.at(-6)!==before.at(-6);
      refreshed=new Date();
      lastUpdate=Date.now();
      chart.tick(rows,studies.items);
      if (!baseline) alerts.observe(rollover);
      setQuote(coin,rows.at(-2));
      return true;
    }
  });
  feed.start(recover);
}

// Keep Kraken's UTC-day statistics separate from the rolling 24h ticker.
// A full REST refresh is also a fallback when WebSocket access is blocked.
async function snapshotRefresh() {
  const feed=stream;
  if (!feed || replay || loading) return;
  const live=streamState==='Live';
  const started=Date.now();
  try {
    const result=live ? await quotesFor(engine) : await market(engine,coin,minutes);
    if (feed!==stream || replay || live!==(streamState==='Live')) return;
    if (live) {
      if (!result[coin.id]) return;
      const last=quotes[coin.id].stats[3];
      quotes=result;
      if (lastUpdate>=started) setQuote(coin,last);
      listQuotes(); detail();
    } else { replaceHistory(result); sourceButton(); }
  } catch {
    if (feed===stream && streamState!=='Live') { stale=true; sourceButton(); detail(); }
  }
}

async function load(mode, asset, interval, targetRange = '', layout=null) {
  const reason=restriction(interval,mode,file);
  if (reason) { notify(reason); return false; }
  const token = ++request;
  marketRequest?.abort();
  marketRequest=mode==='market'?new AbortController():null;
  loading = true;
  endReplay(false);
  stopStream();
  $('loading').textContent = mode === 'kraken' ? 'Fetching Kraken candles…' : mode==='market'?'Loading '+asset.pair+' snapshot…':'Loading chart…';
  $('loading').hidden = false;
  try {
    let rows, book, raw=null, step=300;
    if (mode==='market') {
      const result=await snapshotFor(engine,asset,interval,marketRequest.signal);
      if (token!==request) return;
      ({rows,raw,step,coin:asset}=result);
      book={};
    } else if (mode === 'kraken') {
      const response = await market(engine, asset, interval);
      if (token !== request) return;
      rows = response.rows;
      nativeRows=response.base;
      book = response.quotes;
      refreshed = new Date();
    } else {
      raw = mode==='csv' ? file.rows : engine.demo(asset);
      rows = mode==='csv' ? engine.candles(raw,interval) : demoBars(engine,raw,interval);
      book = mode === 'csv' ? {} : demo;
    }
    frames?.close();
    frames=new FrameBook(engine,asset,raw,mode==='csv'?file.shortest:step,(book,tf)=>{
      if (book!==frames) return;
      chart.study(studies.items,true);
      if (!replay && source==='kraken' && streamState==='Live') alerts.observe(false,tf);
      else alerts.reset();
    });
    coin = asset;
    minutes = interval;
    if (minutes && !intervals.has(minutes)) {
      recent=[minutes,...recent.filter(m=>m!==minutes)].slice(0,8);
      save('recentIntervals',recent);
    }
    source = mode;
    quotes = book;
    stale = false;
    if (layout) {
      watch=layout.watch.map(id=>coins.find(c=>c.id===id));
      save('watchlist',layout.watch);
      chart.style=layout.style;
      chart.hidden=Boolean(layout.hidden);
      chart.snap=Boolean(layout.snap);
      studies.items=layout.items;
      save('studies.v2',layout.items);
      lastLegend=null;
      changeScale(layout.mode);
      if (chart.collapsed!==layout.collapsed) $('toggleValues').click();
    }
    const marks = layout ? layout.marks : source === 'csv' ? [] : read(key(), []);
    chart.load(rows,coin,studies.items,marks,false,minutes,frames);
    if (layout) {
      chart.boxes=layout.boxes || {};
      chart.reversal=layout.reversal || 3;
      chart.manual=layout.manual || null;
      chart.events.scale(Boolean(chart.manual));
      setProfile(layout.profile || defaults);
      let end=chart.total;
      if (!layout.follow) while (end>1 && rows[(end-1)*6]>layout.endTime) end--;
      chart.window(layout.count,end);
    }
    compare.apply(layout?.compare ?? compare.selection(),true);
    alerts.reset();
    chooseTool('cross');
    setRange('');
    controls();
    startStream();
    if (layout) {
      split.close();
      if (layout.peer) await split.show(layout.peer.stacked,layout.peer);
    }
    if (targetRange) showRange(targetRange);
    return true;
  } catch (error) {
    if (token !== request) return;
    if (!chart.rows) throw error;
    if (source==='kraken') startStream(true);
    notify(mode === 'kraken' ? 'Kraken unavailable. Kept the previous chart. ' + error.message : error.message);
  } finally {
    if (request === token) {
      loading = false;
      $('loading').hidden = true;
    }
  }
}

const ranges = { '1D': 1, '5D': 5, '1M': 30, '3M': 90, '6M': 180, '1Y': 365, All: Infinity };
function setRange(value) {
  range = value;
  for (const el of $('ranges').children) press(el, el.textContent === value);
}
function rangeCount(value) {
  const limit = chart.limit;
  if (value === 'All') return limit;
  const threshold = chart.rows[(limit - 1) * 6] - ranges[value] * 86400;
  let n = limit;
  while (n > 0 && chart.rows[(n - 1) * 6] > threshold) n--;
  return limit - n;
}
function showRange(value) {
  const days = ranges[value];
  const interval = days <= 1 ? 15 : days <= 5 ? 60 : days <= 90 ? 240 : 1440;
  if (!replay && source !== 'csv' && interval !== minutes) return load(source, coin, interval, value);
  const count = rangeCount(value);
  if (count < Math.min(chart.limit, 8)) return notify('Choose a shorter interval for this range.');
  chart.window(count, chart.limit);
  setRange(value);
}

function updateTools() {
  for (const id of Object.keys(tools)) press($(id), id === chart.tool);
  press($('magnet'), chart.snap);
  press($('eye'), chart.hidden);
  $('eye').innerHTML = icon(chart.hidden ? 'hidden' : 'eye', 20);
  $('undo').disabled = $('trash').disabled = !chart.marks.length;
  $('redo').disabled = !chart.redo.length;
  press($('replay'), replay);
}
function chooseTool(id) {
  chart.anchor = null;
  chart.tool = id;
  if (id !== 'cross') chart.hidden = false;
  $('hint').hidden = id === 'cross';
  $('hint').textContent = tools[id] + (id === 'horizontal' ? ' · pick a price' : ' · drag or pick two points');
  updateTools();
  chart.paint();
}
function drawn() {
  if (source !== 'csv') save(key(), chart.marks);
  chooseTool('cross');
}
function setupTools() {
  const actions = [
    ...Object.entries(tools).map(([id, title]) => [id, title, () => chooseTool(id)]),
    ['magnet', 'Snap to OHLC', () => { chart.snap = !chart.snap; updateTools(); }],
    ['eye', 'Show or hide drawings', () => { chart.hidden = !chart.hidden; chooseTool('cross'); }],
    ['undo', 'Undo drawing (Ctrl Z)', () => { chart.redo.push(chart.marks.pop()); drawn(); }],
    ['redo', 'Redo drawing (Ctrl Y)', () => { chart.marks.push(chart.redo.pop()); drawn(); }],
    ['trash', 'Clear drawings', () => {
      modal('Remove all drawings?', '<p>This clears drawings for this symbol and interval.</p><button class="primary" id="clear">Remove drawings</button>');
      $('clear').onclick = () => {
        chart.redo = chart.marks.reverse();
        chart.marks = [];
        drawn();
        $('modal').close();
      };
    }],
    ['plus', 'Zoom in (+)', () => chart.zoom(.8)],
    ['minus', 'Zoom out (−)', () => chart.zoom(1.25)],
    ['help', 'Help and keyboard shortcuts', help]
  ];
  for (const [id, title, action] of actions) {
    if (['trend', 'magnet', 'undo', 'plus'].includes(id)) $('tools').insertAdjacentHTML('beforeend', divider);
    if (id === 'help') $('tools').insertAdjacentHTML('beforeend', space);
    const button = document.createElement('button');
    button.title = title;
    button.setAttribute('aria-label', title);
    button.id = id;
    button.innerHTML = icon(id, 20);
    button.onclick = action;
    $('tools').append(button);
  }
}

function stop() {
  clearInterval(timer);
  timer = null;
}
function endReplay(resume=true) {
  if (!replay) return;
  stop();
  replay = false;
  $('replayBar').hidden = true;
  chart.limit = chart.total;
  chart.reset();
  alerts.reset();
  controls();
  if (resume) startStream(true);
}
function replayStep(change) {
  const minimum = Math.min(8, chart.total - 1);
  chart.limit = clamp(chart.limit + change, minimum, chart.total);
  chart.window(chart.count, chart.limit);
  if (change>0) alerts.observe(true);
  else if (change<0) alerts.reset();
  if (chart.limit === chart.total) stop();
  $('prev').disabled = chart.limit <= minimum;
  $('next').disabled = $('play').disabled = chart.limit === chart.total;
  $('play').innerHTML = icon(timer ? 'pause' : 'play');
  $('play').title = timer ? 'Pause' : 'Play';
  $('at').textContent = dateLabel(chart.rows[(chart.limit - 1) * 6], true) + ' UTC';
  listQuotes();
  detail();
}
function toggleReplay() {
  if (replay) return endReplay();
  if (loading || chart.total < 10) return notify('Replay needs at least 10 loaded bars.');
  stopStream();
  replay = true;
  chooseTool('cross');
  setRange('');
  $('replayBar').hidden = false;
  $('replayBar').innerHTML = `<span id="at"></span><button id="prev" aria-label="Previous bar"></button>
    <button id="play" aria-label="Play or pause"></button><button id="next" aria-label="Next bar"></button>
    <button id="speed" title="Playback speed"></button><button id="exit" aria-label="Exit replay"></button>`;
  control('prev', icon('prev'), () => { stop(); replayStep(-1); });
  control('next', icon('next'), () => { stop(); replayStep(1); });
  control('play', icon('play'), () => {
    if (timer) stop();
    else timer = setInterval(() => replayStep(1), 1000 / speed);
    replayStep(0);
  });
  control('speed', speed + '×', () => {
    speed = speed === 4 ? 1 : speed * 2;
    $('speed').textContent = speed + '×';
    if (timer) { stop(); $('play').click(); }
  });
  control('exit', icon('close'), endReplay);
  chart.limit = Math.min(chart.end, chart.total - Math.min(60, Math.ceil(chart.total / 3)));
  replayStep(0);
  alerts.reset();
  controls();
}

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
function exportCSV() {
  const rows = ['time,open,high,low,close,volume'];
  for (let i = 0; i < chart.limit * 6; i += 6) rows.push(chart.rows.subarray(i, i + 6).join(','));
  download(new Blob([rows.join('\n')], { type: 'text/csv' }), coin.pair + '.csv');
}
function capturePanel(chart,source,labels) {
  chart.linkedTime=chart.cursor=null;
  chart.render();
  const canvas = document.createElement('canvas');
  const factor = chart.canvas.width / chart.canvas.clientWidth;
  const width = chart.canvas.clientWidth;
  const c = canvas.getContext('2d');
  const legend = [];
  let x = 14, header = 40;
  c.font = '12px sans-serif';
  const extras=chart.comparisons.map(s=>({label:s.asset.pair+' '+$('compare-'+s.asset.id).textContent,
    plots:[{enabled:true,color:s.color}]}));
  if (chart.profileStats) extras.push({label:$('profileStats').textContent,plots:[{enabled:true,color:'#ffc05b'}]});
  for (const study of [...extras,...chart.studies.active.filter(s=>!s.def.pane)]) {
    const size = c.measureText(study.label).width + 32;
    if (x > 14 && x + size > width) { x=14; header+=20; }
    legend.push({study,x,y:header+6});
    x += size;
  }
  if (legend.length) header += 20;
  canvas.width = chart.canvas.width;
  canvas.height = chart.canvas.height + Math.ceil(header * factor);
  c.fillStyle = '#14181f';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(chart.canvas, 0, canvas.height - chart.canvas.height);
  c.scale(factor, factor);
  c.fillStyle = '#e7ebf2';
  c.font = 'bold 14px sans-serif';
  const style=styles[chart.style]+(isDerived(chart.style)?' (synthetic)':'');
  c.fillText([chart.coin.pair,intervalName(chart.interval),source==='market'?provider+' snapshot':source,style,
    scales[chart.scaleMode],replay?'replay':'','BloodChart'].filter(Boolean).join('   ·   '),14,25,width-28);
  c.font = '12px sans-serif';
  const label = (study,x,y) => {
    c.fillStyle = study.plots.find(p=>p.enabled).color;
    c.fillRect(x,y-5,12,2);
    c.fillStyle = '#d5ddea';
    c.fillText(study.label,x+17,y,width-40);
  };
  legend.forEach(({study,x,y})=>label(study,x,y));
  chart.studies.panes.forEach((study,k)=>label(study,14,header+labels.children[k].offsetTop+14));
  return canvas;
}
function snapshot() {
  let canvas=capturePanel(chart,source,$('paneLabels'));
  let name=coin.pair;
  if (split.enabled && split.ready && !split.empty && !split.busy) {
    const first=canvas, second=capturePanel(split.other,split.source,$('peerPanes'));
    const stack=getComputedStyle($('chartsGrid')).flexDirection==='column';
    canvas=document.createElement('canvas');
    canvas.width=stack?Math.max(first.width,second.width):first.width+second.width+2;
    canvas.height=stack?first.height+second.height+2:Math.max(first.height,second.height);
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#14181f';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(first,0,0);
    ctx.drawImage(second,stack?0:first.width+2,stack?first.height+2:0);
    name+='-'+split.other.coin.pair;
  }
  canvas.toBlob(blob=>blob?download(blob,name+'.png'):notify('Image too large. Try fewer panes.'));
}

function captureLayout() {
  return {source,symbol:coin.id,minutes,style:chart.style,mode:chart.scaleMode,
    profile:chart.profile,boxes:chart.boxes,reversal:chart.reversal,manual:chart.manual,peer:split.capture(),
    fileId:source==='csv'?file.id:null, watch:watch.map(c=>c.id), items:studies.items,
    compare:compare.selection(),marks:chart.marks,snap:chart.snap,hidden:chart.hidden,collapsed:chart.collapsed,
    count:chart.count, endTime:chart.rows[(chart.end-1)*6], follow:chart.end===chart.total};
}
async function openLayout(v) {
  if (v.source==='csv' && file?.id!==v.fileId) {
    notify('Import the same CSV before opening this layout.'); return false;
  }
  const asset=v.source==='csv'?file.coin:v.source==='market'?byId(v.symbol):coins.find(c=>c.id===v.symbol);
  return load(v.source,asset,v.minutes,'',v);
}

function setProfile(p) {
  chart.profile=validProfile(p)?p:defaults;
  press($('profile'),chart.profile.enabled);
  chart.paint();
}

function setup() {
  setupTools();
  setProfile(defaults);
  control('profile',icon('profile',18)+'<span class="footerText">Profile</span>',()=>profileForm(chart,modal,setProfile));
  $('profileStats').onclick=()=>$('profile').click();
  $('profileStats').title='Estimated volume profile · Edit or remove';
  $('autoScale').onclick=()=>chart.auto();
  control('sidebar', icon('sidebar'), () => sidebar(document.body.classList.contains('collapsed')));
  control('sideClose', icon('close', 16), () => sidebar(false));
  control('add', icon('plus'), () => symbolDialog(true));
  control('camera', icon('camera'), snapshot);
  control('expand', icon('expand'), async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { notify('Fullscreen is unavailable here.'); }
  });
  studies = new StudyPanel(read,save,items=>{
    lastLegend=null;
    chart.study(items);
    alerts.reset();
  },()=>available().map(([n])=>n));
  templates = new Templates(studies,read,save,notify,modal);
  split = new Split(chart,()=>({coin,source,minutes,replay}),{read,save,symbolDialog,modal,menu,notify});
  compare = new ComparePanel(chart,()=>({coin,source,minutes,stream}),modal,notify,changeScale);
  layouts = new LayoutManager(read,save,modal,notify,captureLayout,openLayout);
  control('layouts',icon('layouts',16)+'<span class="layoutLabel">Layouts</span>',()=>layouts.open());
  control('compare',icon('compare',18),()=>compare.open());
  changeScale(read('scale',0));
  control('templates',icon('layers')+'<span class="toolLabel">Templates</span>',()=>templates.open());
  $('templates').title='Indicator templates (L)';
  control('alerts',icon('bell')+'<span class="wide">Alerts</span><span id="alertCount"></span>',()=>alerts.open());
  alerts = new AlertBook(read,save,alertContext,notify,modal);
  $('plot').oncontextmenu=e=>{
    const view=chart.view;
    if (!view || e.offsetX>=view.w || e.offsetY>=view.divider) return;
    e.preventDefault();
    alerts.form(null,'price',view.priceAt(e.offsetY));
  };
  const toggleValues = collapsed => {
    $('values').hidden = chart.collapsed = collapsed;
    $('toggleValues').setAttribute('aria-expanded', String(!collapsed));
    $('toggleValues').title = (collapsed ? 'Show' : 'Collapse') + ' indicator labels';
    $('toggleValues').setAttribute('aria-label', $('toggleValues').title);
    $('toggleValues').innerHTML = icon(collapsed ? 'down' : 'up',16);
  };
  toggleValues(read('collapsed',false) === true);
  $('toggleValues').onclick = () => {
    toggleValues(!chart.collapsed);
    save('collapsed',chart.collapsed);
    chart.paint();
  };
  control('studies', icon('studies') + '<span class="wide">Indicators</span><span id="studyBadge"></span>', () => studies.open());
  $('paneLabels').onclick = $('values').onclick = indicatorActions;
  control('replay', icon('replay') + '<span class="wide">Replay</span>', toggleReplay);
  control('fit', 'Reset', () => { setRange(''); chart.reset(); });
  const credit = document.querySelector('.credit');
  credit.innerHTML = icon('code', 16) + 'Built with Blood' + icon('line', 13);
  credit.title = 'View BloodChart on GitHub';
  sidebar(!small.matches);
  small.onchange = () => sidebar(!small.matches);
  for (const value of Object.keys(ranges)) {
    const button = document.createElement('button');
    button.textContent = value;
    button.onclick = () => showRange(value);
    $('ranges').append(button);
  }
  const clock = () => { $('clock').textContent = new Date().toISOString().slice(11,19) + ' UTC'; };
  clock();
  setInterval(clock, 1000);
  $('csv').onchange = async e => {
    const upload = e.target.files[0];
    if (!upload) return;
    e.target.value = '';
    try {
      if (upload.size > 24 * 1024 * 1024) throw new Error('Maximum CSV size is 24 MB.');
      file = parseCSV(engine, await upload.text());
      file.id=[upload.name,upload.size,upload.lastModified].join('-');
      await load('csv', file.coin, 0);
    } catch (error) { notify(error.message); }
  };
  document.addEventListener('pointerdown', e => {
    if (!$('menu').contains(e.target) && !document.getElementById($('menu').dataset.parent)?.contains(e.target)) $('menu').hidden = true;
    if (small.matches && !$('side').contains(e.target) && !$('sidebar').contains(e.target) && !$('modal').open) sidebar(false);
  });
  $('modal').onclick = e => { if (e.target === $('modal') && !e.target.matches(':hover')) $('modal').close(); };
  document.addEventListener('keydown', e => {
    if ($('modal').open || $('library').open || !chart.rows) return;
    const key = e.key.toLowerCase();
    if (key === 'escape') {
      $('menu').hidden = true;
      if (chart.tool === 'cross') endReplay();
      chooseTool('cross');
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z' || key === 'y') {
        e.preventDefault();
        $(key === 'y' || e.shiftKey ? 'redo' : 'undo').click();
      }
      return;
    }
    if (key==='c') { e.preventDefault(); customInterval(); return; }
    if (e.shiftKey && (key==='arrowup' || key==='arrowdown')) {
      e.preventDefault();
      chart.adjust(key==='arrowup'?1/1.15:1.15);
      return;
    }
    const action = { v:'profile', s:'split', i: 'studies', a:'alerts', l:'templates', b:'compare', w:'layouts', '/': 'symbol', home: 'fit', t: 'trend', h: 'horizontal', m: 'measure',
      '+': 'plus', '=': 'plus', '-': 'minus', '?': 'help' }[key];
    if (action) { e.preventDefault(); $(action).click(); }
    if (replay && (key === 'arrowright' || key === 'arrowleft')) {
      e.preventDefault();
      $(key === 'arrowright' ? 'next' : 'prev').click();
    }
  });
  setInterval(snapshotRefresh,60000);
  setInterval(()=>{ if (!replay) frames?.refresh(); },1000);
  window.addEventListener('online',()=>{ if (stream && streamState!=='Live') stream.start(true); });
  window.addEventListener('pagehide',stopStream);
  window.addEventListener('pageshow',e=>{ if (e.persisted) startStream(true); });
}

try {
  const wasm = typeof bundledWasm === 'undefined' ? './engine.wasm' : bundledWasm;
  engine = await createEngine(await (await fetch(wasm)).arrayBuffer());
  demo = demoQuotes(engine);
  chart = new Chart($('plot'), engine, { drawn, legend, alertLevels:()=>alerts.levels(),
    scale:manual=>press($('autoScale'),!manual) });
  setup();
  await load('demo', coin, minutes);
  const preview=new URLSearchParams(location.search);
  if (preview.get('profile')==='1') setProfile({...defaults,enabled:true});
  const requested=markets.find(asset=>asset.pair===preview.get('symbol')?.toUpperCase());
  if (requested) await load('market',requested,60);
  if (preview.get('view')==='split') await split.show(false);
  if (preview.get('view')==='markets') symbolDialog(false,select,coin,'Stocks');
} catch (error) {
  $('loading').hidden = false;
  $('loading').textContent = 'Could not start BloodChart. Run npm run build and open dist/BloodChart.html. ' + error.message;
  console.error(error);
}
