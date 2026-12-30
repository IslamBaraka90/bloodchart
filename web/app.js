import { createEngine } from './engine.js';
import { coins, intervals, demoQuotes, market, parseCSV } from './data.js';
import { icon, coinIcon } from './icons.js';
import { Chart, colors, money, dateLabel, compact, clamp } from './chart.js';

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
const periods = { ema: 20, sma: 50, rsi: 14, bands: 0, vwap: false, volume: true };
const definitions = {
  ema: ['Exponential moving average', 20], sma: ['Simple moving average', 50],
  bands: ['Bollinger bands (2σ)', 20], rsi: ['Relative strength index', 14],
  vwap: ['VWAP · UTC session'], volume: ['Volume']
};
const styles = { candles: 'Candlesticks', line: 'Line', area: 'Area' };
const tools = {
  cross: 'Crosshair & pan (Esc)', trend: 'Trend line (T)', horizontal: 'Horizontal line (H)',
  fib: 'Fibonacci retracement', box: 'Rectangle', measure: 'Measure change (M)'
};
const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem('bloodchart.' + key)) ?? fallback; }
  catch { return fallback; }
};
function save(key, value) {
  try { localStorage.setItem('bloodchart.' + key, JSON.stringify(value)); }
  catch { notify('Storage unavailable. Changes will last until you close this tab.'); }
}
const initial = coins.slice(0, 9).map(c => c.id);
const favorites = read('watchlist', initial);
let watch = coins.filter(c => Array.isArray(favorites) && favorites.includes(c.id));
if (!watch.length) watch = coins.slice(0, 9);
coin = watch[0];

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
  el.showModal();
}
function sidebar(open) {
  document.body.classList.toggle('collapsed', !open);
  press($('sidebar'), open);
}
function symbolDialog(edit = false) {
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
          select(asset);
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
function indicators() {
  let content = '';
  for (const [id, [title, fallback]] of Object.entries(definitions)) {
    const field = fallback ? `<input id="${id}Period" type="number" min="2" max="500" aria-label="${title} period" value="${periods[id] || fallback}" required>` : '';
    content += `<div class="flex formrow"><label><input id="${id}" type="checkbox" ${periods[id] ? 'checked' : ''}>${title}</label>${space}${field}</div>`;
  }
  modal('Indicators', `<form id="indicators">${content}<button class="primary" type="submit">Apply changes</button></form>`);
  $('indicators').onsubmit = e => {
    e.preventDefault();
    for (const id of Object.keys(definitions)) {
      periods[id] = definitions[id][1] ? ($(id).checked ? Number($(id + 'Period').value) : 0) : $(id).checked;
    }
    chart.study(periods);
    $('modal').close();
  };
}
function help() {
  modal('Using BloodChart', `<p>Scroll to zoom around the cursor. Drag to pan. Select a drawing tool and drag or choose two points. The magnet snaps drawings to OHLC prices.</p>
    <p>Replay hides the latest bars. Step through one bar at a time or press play. Drawings are saved per market, data source and interval in this browser.</p>
    <p><kbd>/</kbd> Search &nbsp; <kbd>Home</kbd> Reset &nbsp; <kbd>Esc</kbd> Cancel</p>
    <p><kbd>T</kbd> Trend &nbsp; <kbd>H</kbd> Horizontal &nbsp; <kbd>M</kbd> Measure</p>
    <p><kbd>Ctrl Z</kbd> Undo &nbsp; <kbd>Ctrl Y</kbd> Redo &nbsp; <kbd>+ / −</kbd> Zoom</p>
    <p>Demo prices are synthetic. Kraken quotes use the UTC day open and refresh about once a minute. The latest candle may be unfinished.</p>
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
  const history = source === 'csv' || replay;
  document.querySelector('.sidehead h2').textContent = history ? 'Recent candles' : 'Watchlist';
  $('add').hidden = history;
  $('columns').hidden = history;
  if (source === 'csv' || replay) {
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
  const local = replay || source === 'csv';
  const stats = local ? engine.summary(chart.rows.subarray(0, chart.limit * 6)) : quotes[coin.id].stats;
  const [open, high, low, last, volume, change] = stats;
  const position = high === low ? 50 : clamp((last - low) * 100 / (high - low), 0, 100);
  const currency = source === 'csv' ? '' : 'USD';
  const label = local ? 'Series' : 'Day';
  const value = v => money(v, coin.digits);
  const state = replay ? 'Replay' : source === 'demo' ? 'Demo data' : source === 'csv' ? 'Local file' :
    (stale ? 'Stale · ' : 'Kraken · ') + refreshed.toISOString().slice(11, 16) + ' UTC';
  $('detail').innerHTML = `<div class="flex">${coinIcon(coin.id, 25)}<h2>${coin.pair}</h2>${space}<small class="muted">${state}</small></div>
    <div class="quote">${value(last)} <small>${currency}</small></div>
    <div class="change ${tone(change)}">${sign(last-open)}${value(last-open)} &nbsp; (${pct(change)})</div>
    <div class="spread"><div class="between"><span>${value(low)}</span><span class="muted">${label} range</span><span>${value(high)}</span></div>
    <div class="gauge"><i style="left:${position}%"></i></div></div>
    <div class="between"><span class="muted">${label} volume</span><span>${compact(volume)} ${currency ? coin.id : ''}</span></div>`;
}
function legend(i, dividerY) {
  const o = i * 6, r = chart.rows, lines = chart.lines;
  const format = v => money(v, coin.digits);
  const delta = (r[o + 4] / r[o + 1] - 1) * 100;
  const style = tone(delta);
  $('ohlc').innerHTML = ['O','H','L','C'].map((name, k) =>
    `<span>${name} <b class="${style}">${format(r[o + 1 + k])}</b></span>`).join('') +
    `<b class="${style} wide">${pct(delta)}</b>`;
  let values = '';
  for (const [name, index] of [['ema',0],['sma',1],['bands',3],['vwap',5]]) {
    if (!periods[name]) continue;
    const value = name === 'bands' ? format(lines[o+3]) + ' – ' + format(lines[o+4]) : format(lines[o + index]);
    const label = name === 'vwap' ? 'VWAP' : (name === 'bands' ? 'BB' : name.toUpperCase()) + ' ' + periods[name];
    values += `<div><i class="swatch" style="background:${colors[name]}"></i>${label}<b style="color:${colors[name]}">${value}</b></div>`;
  }
  if (periods.volume) values += `<div>Vol <b class="${style}">${compact(r[o + 5])}</b></div>`;
  $('values').innerHTML = values;
  $('values').style.top = ($('legend').offsetTop + $('legend').offsetHeight + 7) + 'px';
  $('rsiLabel').hidden = !dividerY;
  if (dividerY) {
    $('rsiLabel').style.top = (dividerY + 8) + 'px';
    $('rsiLabel').innerHTML = `RSI ${periods.rsi} <b style="color:${colors.rsi}">${money(lines[o + 2], 2)}</b>`;
  }
  if (range && (chart.end !== chart.limit || chart.count !== rangeCount(range))) setRange('');
}

function sourceMenu() {
  const choices = [
    ['Demo data', 'candles', () => load('demo', coin === file?.coin ? watch[0] : coin, minutes || 60), source === 'demo'],
    ['Kraken · refresh 60s', 'refresh', () => load('kraken', coin === file?.coin ? watch[0] : coin, minutes || 60), source === 'kraken'],
    ['Import CSV', 'upload', () => $('csv').click()],
    ['Export CSV', 'export', exportCSV]
  ];
  if (source === 'kraken') choices.push(['Refresh now', 'clock', () => load(source, coin, minutes, true)]);
  menu('source', choices);
}
function select(asset) {
  if (small.matches) sidebar(false);
  load(source === 'csv' ? 'demo' : source, asset, minutes || 60);
}
function available() {
  if (source !== 'csv') return [...intervals];
  return [[0, 'Raw'], ...[...intervals].filter(([m]) => m * 60 >= file.shortest && m * 60 % file.shortest === 0)];
}
function controls() {
  const label = intervals.get(minutes) || 'Raw';
  document.title = coin.pair + ' · ' + label + ' — BloodChart';
  $('ticker').innerHTML = coinIcon(coin.id, 24) + coin.name + (source === 'csv' ? '' : ' / U.S. Dollar') + `<small>·&nbsp; ${label}</small>`;
  control('symbol', icon('search', 17) + coin.pair, () => symbolDialog());
  const status = source === 'demo' ? 'Demo' : source === 'csv' ? 'CSV' : stale ? 'Stale' : 'Kraken';
  control('source', `<i class="dot ${stale ? '' : source}"></i>${status}${icon('down', 13)}`, sourceMenu);
  $('source').title = 'Data sources and CSV files';
  $('intervals').replaceChildren();
  const options = available().map(([n, text]) => {
    const button = document.createElement('button');
    button.textContent = text;
    press(button, n === minutes);
    button.onclick = () => load(source, coin, n);
    $('intervals').append(button);
    return [text, null, button.onclick, n === minutes];
  });
  control('intervalMenu', label + icon('down', 13), () => menu('intervalMenu', options));
  control('type', icon(chart.style) + icon('down', 13), () => menu('type',
    Object.entries(styles).map(([key, value]) => [value, key, () => {
      chart.style = key;
      controls();
      chart.paint();
    }, chart.style === key])));
  listQuotes();
  detail();
  updateTools();
}
function key() { return 'draw.' + source + '.' + coin.id + '.' + minutes; }

async function load(mode, asset, interval, refresh = false, targetRange = '') {
  if (refresh && (loading || replay)) return;
  const token = ++request;
  loading = true;
  if (!refresh) {
    endReplay();
    $('loading').textContent = mode === 'kraken' ? 'Fetching Kraken candles…' : 'Loading chart…';
    $('loading').hidden = false;
  }
  try {
    let rows, book;
    if (mode === 'kraken') {
      const response = await market(engine, asset, interval);
      if (token !== request) return;
      rows = response.rows;
      book = response.quotes;
      refreshed = new Date();
    } else {
      rows = engine.candles(mode === 'csv' ? file.rows : engine.demo(asset), interval);
      book = mode === 'csv' ? {} : demo;
    }
    coin = asset;
    minutes = interval;
    source = mode;
    quotes = book;
    stale = false;
    const marks = refresh ? chart.marks : source === 'csv' ? [] : read(key(), []);
    chart.load(rows, coin, periods, marks, refresh);
    if (!refresh) {
      chooseTool('cross');
      setRange('');
    }
    controls();
    if (targetRange) showRange(targetRange);
  } catch (error) {
    if (token !== request) return;
    if (!chart.rows) throw error;
    if (refresh) { stale = true; controls(); }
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
  if (!replay && source !== 'csv' && interval !== minutes) return load(source, coin, interval, false, value);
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
function endReplay() {
  if (!replay) return;
  stop();
  replay = false;
  $('replayBar').hidden = true;
  chart.limit = chart.total;
  chart.reset();
  controls();
}
function replayStep(change) {
  const minimum = Math.min(8, chart.total - 1);
  chart.limit = clamp(chart.limit + change, minimum, chart.total);
  chart.window(chart.count, chart.limit);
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
function snapshot() {
  chart.cursor = null;
  chart.render();
  const canvas = document.createElement('canvas');
  const factor = chart.canvas.width / chart.canvas.clientWidth;
  canvas.width = chart.canvas.width;
  canvas.height = chart.canvas.height + Math.ceil(40 * factor);
  const c = canvas.getContext('2d');
  c.fillStyle = '#14181f';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(chart.canvas, 0, canvas.height - chart.canvas.height);
  c.scale(factor, factor);
  c.fillStyle = '#e7ebf2';
  c.font = 'bold 14px sans-serif';
  c.fillText([coin.pair, intervals.get(minutes) || 'Raw', source, replay ? 'replay' : '', 'BloodChart'].filter(Boolean).join('   ·   '), 14, 25);
  canvas.toBlob(blob => download(blob, coin.pair + '.png'));
}

function setup() {
  setupTools();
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
  control('studies', icon('studies') + '<span class="wide">Indicators</span>', indicators);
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
      await load('csv', file.coin, 0);
    } catch (error) { notify(error.message); }
  };
  document.addEventListener('pointerdown', e => {
    if (!$('menu').contains(e.target) && !document.getElementById($('menu').dataset.parent)?.contains(e.target)) $('menu').hidden = true;
    if (small.matches && !$('side').contains(e.target) && !$('sidebar').contains(e.target) && !$('modal').open) sidebar(false);
  });
  $('modal').onclick = e => { if (e.target === $('modal') && !e.target.matches(':hover')) $('modal').close(); };
  document.addEventListener('keydown', e => {
    if ($('modal').open || !chart.rows) return;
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
    const action = { '/': 'symbol', home: 'fit', t: 'trend', h: 'horizontal', m: 'measure',
      '+': 'plus', '=': 'plus', '-': 'minus', '?': 'help' }[key];
    if (action) { e.preventDefault(); $(action).click(); }
    if (replay && (key === 'arrowright' || key === 'arrowleft')) {
      e.preventDefault();
      $(key === 'arrowright' ? 'next' : 'prev').click();
    }
  });
  setInterval(() => {
    if (source === 'kraken' && !document.hidden && !chart.anchor && !chart.drag) load(source, coin, minutes, true);
  }, 60000);
}

try {
  const wasm = typeof bundledWasm === 'undefined' ? './engine.wasm' : bundledWasm;
  engine = await createEngine(await (await fetch(wasm)).arrayBuffer());
  demo = demoQuotes(engine);
  chart = new Chart($('plot'), engine, { drawn, legend });
  setup();
  await load('demo', coin, minutes);
} catch (error) {
  $('loading').hidden = false;
  $('loading').textContent = 'Could not start BloodChart. Run npm run build and open dist/BloodChart.html. ' + error.message;
  console.error(error);
}
