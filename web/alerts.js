import { valueAt, formatValue } from './plots.js';
import { icon } from './icons.js';
import { caption } from './library.js';

const $ = id=>document.getElementById(id);
export const operators = {cross:'Crossing', up:'Crossing up', down:'Crossing down', above:'Above', below:'Below'};
const modes = {bar:'Once per bar',close:'On bar close',once:'Only once'};
const esc = s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const atTime = t=>new Date(t*1000).toISOString().slice(0,19).replace('T',' ')+' UTC';

export function sources(chart) {
  const map=new Map([['price',{name:'Price',value:i=>chart.rows[i*6+4]}]]);
  for (const study of chart.studies.active) {
    for (const [k,plot] of study.plots.entries()) {
      if (!plot.enabled || plot.shift<0) continue;
      const key=study.key+'#'+k;
      const name=caption(study.item)+(study.plots.length>1?' · '+plot.name:'');
      const tf=study.item.timeframe;
      map.set(key,{name,tf:tf!==chart.interval ? tf : 0,value:i=>study.state ? NaN : valueAt(plot,i,i+1)});
    }
  }
  return map;
}

export function matches(op,prev,now) {
  if (!Number.isFinite(now)) return false;
  if (op==='above') return now>0;
  if (op==='below') return now<0;
  if (!Number.isFinite(prev)) return false;
  const up=prev<=0 && now>0, down=prev>=0 && now<0;
  return op==='up'?up:op==='down'?down:op==='cross' && (up || down);
}

export function sample(rule,fields,index) {
  if (index<0) return NaN;
  const left=fields.get(rule.left)?.value(index);
  const right=rule.right==='number'?rule.level:fields.get(rule.right)?.value(index);
  return left-right;
}

// Live alerts see each observed candle update. Close-only alerts see the
// previous bar at rollover. Replay advances one completed bar at a time.
export class AlertBook {
  constructor(read,save,context,notify,modal) {
    Object.assign(this,{save,context,notify,modal});
    const saved=read('rules',[]);
    this.rules=Array.isArray(saved)?saved.filter(r=>r && Object.hasOwn(operators,r.op) && Object.hasOwn(modes,r.mode) &&
      typeof r.scope==='string' && typeof r.name==='string' && typeof r.description==='string' &&
      (r.right!=='number' || Number.isFinite(r.level))):[];
    const history=read('events',[]);
    this.events=Array.isArray(history)?history.filter(e=>typeof e?.text==='string' &&
      [e.time,e.bar].every(t=>Number.isFinite(t) && Math.abs(t)<=253402300799)).slice(0,100):[];
    this.last=new Map();
    this.pendingClose=new Set();
    this.desktop=read('desktop',false)===true;
    this.badge();
  }
  badge() {
    const n=this.rules.filter(r=>r.enabled).length;
    $('alertCount').textContent=n || '';
    $('alerts').title='Alerts (A) · '+n+' enabled';
  }
  saveRules() {
    this.save('rules',this.rules);
    this.badge();
    this.context().chart.paint();
  }
  levels() {
    const {scope}=this.context();
    return new Set(this.rules.filter(r=>r.scope===scope && r.enabled && r.left==='price' &&
      r.right==='number').map(r=>r.level));
  }
  reset() {
    const {chart,scope}=this.context();
    this.last.clear();
    this.pendingClose.clear();
    if (!chart.rows) return;
    const fields=sources(chart);
    for (const r of this.rules) if (r.scope===scope && r.enabled) {
      this.last.set(r.id,sample(r,fields,chart.limit-1));
    }
  }
  observe(rollover=false, refreshedTF=0) {
    const {chart,scope,simulation}=this.context();
    if (!this.rules.some(r=>r.scope===scope && r.enabled)) return;
    const fields=sources(chart);
    for (const r of this.rules) {
      if (!r.enabled || r.scope!==scope) continue;
      const closeOnly=r.mode==='close' && !simulation;
      if (closeOnly && !rollover && !this.pendingClose.has(r.id)) continue;
      const index=chart.limit-1-(closeOnly?1:0);
      if (index<0) continue;
      const native=[fields.get(r.left)?.tf,fields.get(r.right)?.tf].filter(Boolean);
      if (refreshedTF && !native.includes(refreshedTF)) continue;
      const until=Math.min(Date.now()/1000,chart.rows[index*6]+chart.interval*60);
      if (!simulation && native.some(tf=>!chart.frames.confirmedAt(tf,until))) {
        if (closeOnly) this.pendingClose.add(r.id);
        continue;
      }
      this.pendingClose.delete(r.id);
      const now=sample(r,fields,index);
      const prev=closeOnly ? sample(r,fields,index-1) : this.last.get(r.id);
      this.last.set(r.id,now);
      const bar=chart.rows[index*6];
      if (bar===r.lastBar || !matches(r.op,prev,now)) continue;
      r.lastBar=bar;
      if (r.mode==='once') r.enabled=false;
      this.saveRules();
      const value=fields.get(r.left).value(index);
      this.fire(r.name+' · '+r.market+' · '+r.description+' · '+formatValue(value, r.left==='price'?chart.coin.digits:null),bar,simulation);
    }
  }
  fire(text,bar,simulation) {
    const event={text,time:Date.now()/1000,bar,simulation};
    this.events=[event,...this.events].slice(0,100);
    this.save('events',this.events);
    this.notify(text);
    $('alerts').classList.add('fired');
    if ($('modal').open && $('eventsTab')) {
      $('eventsTab').textContent='History · '+this.events.length;
      if ($('eventsTab').getAttribute('aria-pressed')==='true') this.open(true);
    }
    if (this.desktop && globalThis.Notification?.permission==='granted') {
      try { new Notification(simulation?'BloodChart replay':'BloodChart alert',{body:text}); } catch { /* In-app history is always available. */ }
    }
  }
  open(log=false) {
    $('alerts').classList.remove('fired');
    const {chart,scope,simulation,market,playing,status}=this.context();
    const fields=sources(chart);
    const state = r=>{
      if (!r.enabled) return 'Paused';
      if (r.scope!==scope) return 'Waiting for '+r.market;
      if (!fields.has(r.left) || (r.right!=='number' && !fields.has(r.right))) return 'Restore original indicator settings';
      if (!Number.isFinite(sample(r,fields,chart.limit-1))) return 'Waiting for data';
      if (simulation) return playing?'Replay':'Start replay to test';
      return status==='Live'?'Monitoring':'Waiting for stream';
    };
    const rules=this.rules.map((r,i)=>`<div class="savedRow">
      <button data-edit="${i}" class="rowTitle"><strong>${esc(r.name)}</strong><small>${esc(r.market)} · ${esc(r.description)}</small>
      <small>${modes[r.mode]} · ${esc(state(r))}</small></button>
      <button data-pause="${i}" title="${r.enabled?'Pause':'Resume'}">${icon(r.enabled?'pause':'play',16)}</button>
      <button data-remove="${i}" title="Delete alert">${icon('trash',16)}</button></div>`).join('');
    const events=this.events.map(e=>`<div class="logEvent"><strong>${esc(e.text)}</strong>
        <small>${e.simulation?'Replay':'Live'} · ${atTime(e.time)}</small>
        <small>Candle opened ${atTime(e.bar)}</small></div>`).join('');
    const enabled=this.desktop && globalThis.Notification?.permission==='granted';
    this.modal('Alerts',`<div class="manager">
      <div class="managementTabs"><button id="rulesTab" aria-pressed="${!log}">Rules · ${this.rules.length}</button>
      <button id="eventsTab" aria-pressed="${log}">History · ${this.events.length}</button>
      <div class="space"></div><button id="newAlert" class="apply">${icon('plus',16)} Create</button></div>
      <p>${esc(market)} · ${simulation?'Step forward in Replay to test these rules.':'Monitoring requires this chart and a live connection.'}</p>
      <div class="savedList">${log?(events || '<p>No alerts have fired yet.</p>'):(rules || '<p>Create your first alert on price or an indicator.</p>')}</div>
      <div class="manageFoot"><button id="desktopAlerts">${icon('bell',16)} Browser alerts ${enabled?'on':'off'}</button>
      <div class="space"></div><button id="testAlert">Test notification</button></div>
      <small id="alertHelp" role="status">Rules run only in this open tab for the selected source, symbol and interval.</small>
    </div>`);
    $('rulesTab').onclick=()=>this.open();
    $('eventsTab').onclick=()=>this.open(true);
    $('newAlert').onclick=()=>this.form();
    $('testAlert').onclick=()=>{
      $('alertHelp').textContent='Test received. Real triggers also appear in History.';
      this.notify('BloodChart · Test notification');
      if (enabled) try { new Notification('BloodChart',{body:'Test notification'}); } catch { $('alertHelp').textContent='This browser supports in-app alerts only.'; }
    };
    $('desktopAlerts').onclick=async()=>{
      try {
        this.desktop=!enabled && globalThis.Notification && await Notification.requestPermission()==='granted';
      } catch { this.desktop=false; }
      this.save('desktop',!!this.desktop);
      if (!$('alertHelp')) return;
      if (!enabled && !this.desktop) $('alertHelp').textContent='Browser notifications unavailable. In-app alerts remain active.';
      else this.open(log);
    };
    for (const b of $('modal').querySelectorAll('[data-pause]')) b.onclick=()=>{
      const r=this.rules[+b.dataset.pause];
      r.enabled=!r.enabled;
      this.saveRules(); this.reset(); this.open();
    };
    for (const b of $('modal').querySelectorAll('[data-remove]')) b.onclick=()=>{
      if (!b.dataset.confirm) { b.dataset.confirm='yes'; b.textContent='Delete?'; return; }
      this.rules.splice(+b.dataset.remove,1);
      this.saveRules(); this.open();
    };
    for (const b of $('modal').querySelectorAll('[data-edit]')) b.onclick=()=>{
      const r=this.rules[+b.dataset.edit];
      if (r.scope!==scope) { $('alertHelp').textContent='Open '+r.market+' to edit this rule.'; return; }
      this.form(r);
    };
  }
  form(rule,initial='price',level) {
    const {chart,scope,market,simulation}=this.context();
    const fields=sources(chart);
    const options = entries=>Array.from(entries,([key,name])=>`<option value="${esc(key)}">${esc(name)}</option>`).join('');
    const signals=options(Array.from(fields,([key,s])=>[key,s.name]));
    this.modal(rule?'Edit alert':'Create alert',`<form id="alertForm" class="manager">
      <small>${esc(market)} · ${simulation?'Step forward to test':'Updates in this tab'}</small>
      <label>Condition<select name="left">${signals}</select></label>
      <div class="twoCols"><label>Operator<select name="op">${options(Object.entries(operators))}</select></label>
      <label>Compare with<select name="right"><option value="number">Value</option>${signals}</select></label></div>
      <label id="threshold">Value<input type="number" step="any" name="level" required></label>
      <small id="latestValue"></small>
      <label>Frequency<select name="mode">${options(Object.entries(modes))}</select></label>
      <label>Alert name<input name="name" placeholder="Optional" maxlength="64" autocomplete="off"></label>
      <small id="ruleError" role="alert"></small>
      <div class="manageFoot"><button type="button" id="cancelAlert">Cancel</button><div class="space"></div>
      <button type="submit" class="apply">${rule?'Save changes':'Create alert'}</button></div></form>`);
    const f=$('alertForm'), controls=f.elements;
    if (!rule && fields.has(initial)) controls.left.value=initial;
    if (rule) for (const key of ['left','op','right','mode','name','level']) controls[key].value=rule[key]??'';
    const update=(fill=false)=>{
      const selected=fields.get(controls.left.value);
      const last=selected?.value(chart.limit-1);
      if (fill) controls.level.value=Number.isFinite(last) ?
        Number(controls.left.value==='price'?last.toFixed(chart.coin.digits):last.toPrecision(8)):'';
      const numeric=controls.right.value==='number';
      $('threshold').hidden=controls.level.disabled=!numeric;
      $('latestValue').textContent=selected?'Current value · '+formatValue(last,controls.left.value==='price'?chart.coin.digits:null):'Select a current study.';
    };
    controls.left.onchange=()=>update(true);
    controls.right.onchange=()=>update();
    update(!rule);
    if (Number.isFinite(level)) controls.level.value=Number(level.toFixed(chart.coin.digits));
    $('cancelAlert').onclick=()=>this.open();
    f.onsubmit=e=>{
      e.preventDefault();
      const {left,op,right,mode,name}=Object.fromEntries(new FormData(f));
      const level=controls.level.valueAsNumber;
      if (!left || !right || left===right || (right==='number' && !Number.isFinite(level))) {
        $('ruleError').textContent='Select two different series or enter a valid threshold.'; return;
      }
      const rhs=right==='number'?String(level):fields.get(right).name;
      const description=fields.get(left).name+' '+operators[op].toLowerCase()+' '+rhs;
      const next={id:rule?.id??crypto.randomUUID(),scope,market,left,op,right,mode,level:right==='number'?level:null,
        name:name.trim() || 'Alert',description,enabled:true};
      if (rule) this.rules[this.rules.indexOf(rule)]=next;
      else this.rules.unshift(next);
      this.saveRules(); this.reset();
      $('modal').close();
      this.notify('Alert saved · '+description);
    };
  }
}
