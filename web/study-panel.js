import { catalog, byCode, defaults, validate, caption } from './library.js';
import { icon } from './icons.js';
import { intervalName } from './intervals.js';

const $ = id => document.getElementById(id);
const labels = { 0: 'Raw', 5: '5m', 15: '15m', 60: '1h', 240: '4h', 1440: '1D', 10080: '1W' };
const groups = ['All', 'Favorites', 'On chart', 'Trend', 'Moving averages', 'Momentum', 'Volatility', 'Volume'];
const initial = () => [2,1,46,21].map(defaults);
const normalize = text => text.toLowerCase().replace(/[^a-z0-9%]/g, '');
const glyph = (action, image, title, extra = '') =>
  `<button type="button" class="glyph" data-action="${action}" title="${title}" aria-label="${title}" ${extra}>${icon(image,17)}</button>`;
const check = flag => flag ? 'checked' : '';

export class StudyPanel {
  constructor(read, save, update, timeframes = () => Object.keys(labels).map(Number)) {
    this.el = $('library');
    this.save = save;
    this.update = update;
    this.timeframes = timeframes;
    const stored = read('studies.v2', null);
    this.items = Array.isArray(stored) && stored.every(item => !validate(item)) ? stored : initial();
    const stars = read('starred', []);
    this.starred = new Set(Array.isArray(stars) ? stars.filter(code => byCode.has(code)) : []);
    this.el.addEventListener('click', e => {
      if (e.target !== this.el) return;
      const rect = this.el.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) this.el.close();
    });
  }

  commit(next) {
    this.update(next);
    this.items = next;
    this.save('studies.v2', next);
  }

  change(index, action) {
    const items = this.items.slice();
    const item = items[index];
    if (!item) return;
    if (action === 'remove') items.splice(index, 1);
    if (action === 'hide') items[index] = { ...item, enabled: !item.enabled };
    if (action === 'duplicate') items.splice(index + 1, 0, structuredClone(item));
    if (action === 'up' && index > 0) [items[index],items[index-1]] = [items[index-1],items[index]];
    this.commit(items);
  }

  open(group = 'All', query = '', scroll = 0) {
    const el = this.el;
    el.className = 'browser';
    el.innerHTML = `<div class="libHead"><h2 id="libraryTitle">Indicators</h2><span class="counter">${catalog.length} built-in</span>
      <div class="space"></div>${glyph('templates','layers','Indicator templates')}${glyph('close','close','Close')}</div>
      <label class="find">${icon('search',19)}<input id="studySearch" type="search" placeholder="Search by name or abbreviation" autocomplete="off" aria-label="Search indicators"></label>
      <div class="libBody"><div id="categories"></div>
      <div class="libMain"><div class="libSub" id="studyCount"></div><div id="studyList"></div></div></div>
      <div class="libFoot"><span id="feedback" role="status"></span><div class="space"></div><button id="done" class="apply">Done</button></div>`;
    if (!el.open) el.showModal();
    this.group = group;
    const search = $('studySearch');
    search.value = query;
    search.focus();
    const list = $('studyList');
    el.querySelector('[data-action=close]').onclick = $('done').onclick = () => el.close();
    el.querySelector('[data-action=templates]').hidden=!!this.secondary;
    el.querySelector('[data-action=templates]').onclick = () => { el.close(); $('templates').click(); };
    this.listMessage = '';
    this.list();
    list.scrollTop = scroll;
    $('categories').onclick = e => {
      const target = e.target.closest('[data-group]');
      if (!target) return;
      this.group = target.dataset.group;
      search.value = '';
      this.listMessage = '';
      this.list();
      list.scrollTop = 0;
      if (innerWidth > 650) search.focus();
    };
    search.oninput = () => { this.listMessage = ''; this.list(); list.scrollTop = 0; };
    search.onkeydown = e => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        const first = list.querySelector('.studyName');
        if (e.key === 'Enter') first?.click();
        else first?.focus();
      }
    };
    list.onkeydown = e => {
      if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      const row = e.target.closest('.studyRow');
      const next = e.key === 'ArrowDown' ? row?.nextElementSibling : row?.previousElementSibling;
      if (next) next.querySelector('.studyName')?.focus();
      else if (e.key === 'ArrowUp') search.focus();
    };
    list.onclick = e => {
      const button = e.target.closest('[data-action]');
      if (!button) return;
      const { action } = button.dataset;
      const row = button.closest('.studyRow');
      if (!row) return;
      const code = Number(row.dataset.code);
      const index = Number(row.dataset.index);
      const def = byCode.get(code);
      this.listMessage = '';
      if (action === 'star') {
        if (this.starred.has(code)) this.starred.delete(code);
        else this.starred.add(code);
        this.save('starred', [...this.starred]);
      } else if (action === 'configure' || action === 'edit') {
        const back = [this.group,search.value,list.scrollTop];
        this.settings(code, action === 'edit' ? index : -1, back);
        return;
      } else if (action === 'add') {
        this.commit([...this.items,defaults(code)]);
        this.listMessage = def.short + ' added';
      } else {
        this.change(index, action);
        if (action === 'remove') this.listMessage = def.short + ' removed';
      }
      const top = list.scrollTop;
      this.list();
      list.scrollTop = top;
    };
  }

  list() {
    const current = this.group === 'On chart';
    const query = normalize($('studySearch').value);
    const groupsCount = { All: catalog.length, 'On chart': this.items.length, Favorites: this.starred.size };
    $('categories').innerHTML = groups.map((g, i) =>
      `${i===3?'<div class="libGroup">Categories</div>':''}<button data-group="${g}" aria-pressed="${this.group===g}">
      ${i < 3 ? icon(['studies','star','candles'][i],16) : ''}${g}
      ${i<3 ? '<small>'+groupsCount[g]+'</small>' : ''}</button>`).join('');
    const results = current ? this.items.map((item,index) => ({ def:byCode.get(item.code), index, item }))
      : catalog.filter(d => this.group==='All' || this.group===d.group || (this.group==='Favorites' && this.starred.has(d.code)))
        .map(def => ({ def }));
    const matches = results.filter(({def}) => normalize([def.short,def.name,def.aliases||''].join(' ')).includes(query));
    if (!current) matches.sort((a,b) => {
      const rank = d => normalize(d.short) === query ? 0 : normalize(d.name).startsWith(query) ? 1 : 2;
      return rank(a.def) - rank(b.def) || a.def.name.localeCompare(b.def.name);
    });
    $('studyCount').textContent = `${this.group} · ${matches.length}`;
    $('studyList').innerHTML = matches.map(({def, item, index}) => {
      const copies = this.items.filter(s => s.code === def.code).length;
      const star = this.starred.has(def.code);
      const action = current ? 'edit' : 'add';
      const active = copies ? `<span class="inUse">${icon('check',13)}${copies>1 ? ' ×'+copies : ''}</span>` : '';
      const status = current ? caption(item) : def.short;
      const tools = current
        ? glyph('up','up','Move up',index === 0 ? 'disabled':'') +
          glyph('hide',item.enabled ? 'eye':'hidden',item.enabled?'Hide':'Show') +
          glyph('duplicate','copy','Duplicate') + glyph('edit','config','Settings') + glyph('remove','close','Remove')
        : glyph('configure','config','Configure before adding') + glyph('add','plus','Add ' + def.short);
      return `<div class="studyRow ${item && !item.enabled ? 'dimmed' : ''}" data-code="${def.code}" data-index="${index ?? ''}">
        ${current ? '' : glyph('star','star',star?'Unfavorite':'Favorite','aria-pressed="'+star+'"')}
        <button class="studyName" data-action="${action}"><span>${def.name} ${current?'':active}</span>
        <small>${status} <i>·</i> ${def.pane ? 'Separate pane' : 'On price chart'}</small></button>${tools}</div>`;
    }).join('') || `<div class="none">${current && !query?'Add an indicator from All to see it here.':this.group==='Favorites' && !query?'Use the star next to a study to save it here.':'No matches in this category.'}</div>`;
    $('feedback').textContent = this.listMessage || (current ? 'Select a study to edit its settings' : 'Select a name to add it to the chart');
  }

  settings(code, index = -1, back, reset = false) {
    const def = byCode.get(code);
    const item = index < 0 || reset ? defaults(code) : structuredClone(this.items[index]);
    const el = this.el;
    el.className = 'editor';
    const field = f => {
      const value = item.params[f.key];
      const input = f.options ? `<select name="${f.key}">${f.options.map((o,i) =>
        `<option value="${f.first+i}" ${value === f.first+i ? 'selected':''}>${o}</option>`).join('')}</select>` :
        `<input name="${f.key}" type="number" min="${f.min}" max="${f.max}" step="${f.step}" value="${value}" required>`;
      return `<label class="param">${f.label}${input}</label>`;
    };
    const style = def.plots.map((p,k) => {
      const plot = item.plots[k];
      return `<div class="param"><label><input type="checkbox" name="show${k}" ${check(plot.enabled)}>${p.name}</label>
        <input type="color" aria-label="${p.name} color" name="color${k}" value="${plot.color}">
        ${p.shape==='histogram' ? `<input type="color" aria-label="Down color" name="negative" value="${item.negative}">` :
        `<select name="width${k}" aria-label="${p.name} width">${[1,1.6,2,3,4].map(n =>
          `<option value="${n}" ${n===plot.thickness?'selected':''}>${n} px</option>`).join('')}</select>`}</div>`;
    }).join('');
    const levels = item.levels.map((value,k) => {
      const label = item.levels.length===1?'Reference level':k===0?'Lower level':'Upper level';
      return `<label class="param">${label}<input type="number" name="level${k}" step="any" value="${value}" required></label>`;
    }).join('');
    const choices = new Set([...this.timeframes(), item.timeframe || 0]);
    const visibility = Object.entries(labels).map(([key,label]) =>
      `<label><input type="checkbox" name="interval" value="${key}" ${check(item.intervals.includes(Number(key)))}>${label}</label>`).join('');
    el.innerHTML = `<div class="libHead">${back ? glyph('back','back','Back') : ''}<h2 id="libraryTitle">${def.name}</h2>
      <div class="space"></div>${glyph('close','close','Close')}</div>
      <div class="tabs">${['Inputs','Style','Visibility'].map(tab =>
        `<button data-tab="${tab}" aria-pressed="${tab==='Inputs'}">${tab}</button>`).join('')}</div>
      <form id="studyForm" novalidate>
      <div class="options" id="Inputs"><label class="param">Timeframe<select name="timeframe">
        <option value="0">Chart</option>${[...choices].filter(Boolean).sort((a,b)=>a-b).map(v=>
          `<option value="${v}" ${item.timeframe===v?'selected':''}>${intervalName(v)}</option>`).join('')}
        </select></label>
        <small id="frameInfo"></small>${def.fields.map(field).join('')}
        <p>${def.pane ? 'Drawn in its own pane.' : 'Drawn on the price chart.'} ${def.code===12?'Anchors use UTC.':def.code===19?'Displacement uses the selected timeframe.':''}</p></div>
      <div class="options" id="Style" hidden>${style}
        ${def.fill ? `<div class="param"><label><input type="checkbox" name="fill" ${check(item.fill)}>Shade between lines</label></div>` : ''}${levels}</div>
      <div class="options" id="Visibility" hidden><p>Show this study on the selected chart intervals.</p><div class="visGrid">${visibility}
      <label><input type="checkbox" name="custom" ${check(item.custom!==false)}>Custom</label></div></div>
      <p id="invalid" role="alert" hidden></p>
      <div class="libFoot"><button type="button" id="restore">Reset defaults</button>${index>=0?glyph('remove','trash','Remove'):''}
        <div class="space"></div><button type="button" id="cancel">Cancel</button>
        <button class="apply" type="submit">${index<0?'Add to chart':'Apply'}</button></div></form>`;
    if (!el.open) el.showModal();
    const done = () => back ? this.open(...back) : el.close();
    el.querySelector('[data-action=close]').onclick = () => el.close();
    if (back) el.querySelector('[data-action=back]').onclick = done;
    $('cancel').onclick = done;
    $('restore').onclick = () => this.settings(code,index,back,true);
    if (index >= 0) el.querySelector('[data-action=remove]').onclick = () => { this.change(index,'remove'); done(); };
    const tabs = el.querySelectorAll('[data-tab]');
    for (const tab of tabs) tab.onclick = () => {
      for (const button of tabs) {
        button.setAttribute('aria-pressed', String(tab===button));
        $(button.dataset.tab).hidden = tab!==button;
      }
    };
    const form = $('studyForm');
    const timeframe = form.elements.timeframe;
    timeframe.onchange = () => {
      $('frameInfo').textContent = timeframe.value==='0' ? 'Follows the chart interval.' :
        'Uses closed '+intervalName(Number(timeframe.value))+' bars on other chart intervals. Visibility is set separately.';
    };
    timeframe.onchange();
    form.onsubmit = event => {
      event.preventDefault();
      const fail = message => {
        $('invalid').hidden = false;
        $('invalid').textContent = message;
      };
      if (!form.checkValidity()) {
        const field = form.querySelector(':invalid');
        el.querySelector('[data-tab="'+field.closest('.options').id+'"]').click();
        field.focus();
        return fail(field.validationMessage);
      }
      const data = new FormData(form);
      item.timeframe = Number(timeframe.value);
      item.custom=data.has('custom');
      for (const f of def.fields) item.params[f.key] = Number(data.get(f.key));
      item.plots.forEach((plot,k) => {
        plot.enabled = data.has('show'+k);
        plot.color = data.get('color'+k);
        if (data.has('width'+k)) plot.thickness = Number(data.get('width'+k));
      });
      if (data.has('negative')) item.negative = data.get('negative');
      item.fill = data.has('fill');
      item.levels = item.levels.map((_,k) => Number(data.get('level'+k)));
      item.intervals = data.getAll('interval').map(Number);
      const message = validate(item);
      if (message) return fail(message);
      const next = this.items.slice();
      if (index < 0) next.push(item);
      else next[index] = item;
      this.commit(next);
      done();
    };
  }
}
