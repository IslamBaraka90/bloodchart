import { coins, periodFor, aggregatePeriod } from './data.js';
import { mergeBar } from './stream.js';
import { demoBars } from './intervals.js';
import { coinIcon, icon } from './icons.js';

const $=id=>document.getElementById(id);
const palette=['#f4a94a','#cf89ff','#47dce0','#f575a0'];
export class ComparePanel {
  constructor(chart,context,modal,notify,changeScale) {
    Object.assign(this,{chart,context,modal,notify,changeScale});
    $('compareStrip').onclick=e=>{
      const b=e.target.closest('[data-remove-pair]');
      if (b) this.apply(this.selection().filter(s=>s.id!==b.dataset.removePair));
    };
  }
  selection() { return this.chart.comparisons.map(s=>({id:s.asset.id,color:s.color})); }
  symbols() { return this.chart.comparisons.map(s=>s.asset.id+'/USD'); }
  changed() {
    this.chart.key=null;
    this.chart.paint();
  }
  apply(next,reload=false) {
    const {source,coin,stream}=this.context();
    const old=this.chart.comparisons;
    if (source==='csv' || source==='market') next=[];
    this.chart.comparisons=next.filter(s=>s.id!==coin.id).map(({id,color})=>{
      const existing=!reload && old.find(s=>s.asset.id===id);
      if (existing) { existing.color=color; return existing; }
      return {asset:coins.find(c=>c.id===id),color,status:'Loading'};
    });
    if (next.length && !old.length && !reload && this.chart.scaleMode<2) {
      this.previousScale=this.chart.scaleMode;
      this.changeScale(2);
    } else if (!next.length && old.length && !reload && this.previousScale!=null && this.chart.scaleMode===2) {
      this.changeScale(this.previousScale);
    }
    if (reload || !next.length) this.previousScale=null;
    const strip=$('compareStrip');
    const list=this.chart.comparisons;
    $('compare').setAttribute('aria-pressed',String(!!list.length));
    strip.hidden=!list.length;
    strip.innerHTML=list.length ? `<strong>${coin.pair} <b id="primaryReturn"></b></strong>`+
      list.map(s=>`<div><i style="background:${s.color}"></i>${s.asset.pair}
        <b id="compare-${s.asset.id}" style="color:${s.color}"></b><button data-remove-pair="${s.asset.id}" title="Remove ${s.asset.pair}">${icon('close',13)}</button></div>`).join('')+
        '<small id="compareStart"></small>' : '';
    for (const s of list) if (!s.rows && !s.busy) this.load(s);
    stream?.compare(this.symbols());
    this.changed();
  }
  async load(s) {
    if (s.busy) return;
    const {source,minutes}=this.context();
    s.busy=true;
    try {
      if (source==='demo') {
        s.rows=demoBars(this.chart.engine,this.chart.engine.demo(s.asset),minutes);
      } else {
        const result=await periodFor(this.chart.engine,s.asset,minutes);
        if (!this.chart.comparisons.includes(s)) return;
        Object.assign(s,result);
        if (s.buffer) {
          const base=mergeBar(s.base,s.buffer,s.step);
          if (base) {
            s.base=base;
            s.rows=aggregatePeriod(this.chart.engine,base,s.step,minutes);
          }
          s.buffer=null;
        }
      }
      s.status='';
    } catch {
      s.status=s.rows?'Stale':'Unavailable';
      if (this.chart.comparisons.includes(s)) this.notify(s.asset.pair+' comparison unavailable. Select Compare to retry.');
    } finally {
      s.busy=false;
      if (this.chart.comparisons.includes(s)) this.changed();
    }
  }
  refresh() { for (const s of this.chart.comparisons) this.load(s); }
  update(asset,bar) {
    const item=this.chart.comparisons.find(s=>s.asset===asset);
    if (!item) return;
    if (item.busy) { item.buffer=bar; return; }
    if (!item.base) return;
    const base=mergeBar(item.base,bar,item.step);
    if (!base) { this.load(item); return; }
    if (base===item.base) return;
    item.base=base;
    item.rows=aggregatePeriod(this.chart.engine,base,item.step,this.chart.interval);
    item.status='';
    this.changed();
  }
  legend(i) {
    if (!this.chart.comparisons.length) return;
    const {first,base}=this.chart.projection;
    const change=(last,start)=>!Number.isFinite(last/start) || i<first ? '—' :
      (last>=start?'+':'')+((last/start-1)*100).toFixed(2)+'%';
    const rows=this.chart.rows;
    $('primaryReturn').textContent=change(rows[i*6+4],base);
    for (const s of this.chart.comparisons) {
      const b=$('compare-'+s.asset.id);
      b.textContent=s.status || change(s.closes?.[i],s.closes?.[first]);
      b.title=Number.isFinite(s.closes?.[i]) && i>=first ? s.asset.pair+' · '+s.closes[i].toFixed(s.asset.digits) : 'No aligned price';
    }
    $('compareStart').textContent=first<this.chart.end ? 'From '+new Date(rows[first*6]*1000).toISOString().slice(0,16).replace('T',' ')+' UTC' : 'No common bars in view';
  }
  open() {
    const {source,coin}=this.context();
    if (source==='market') return this.notify('Use Split to compare global markets. Overlays support Demo and Kraken.');
    if (source==='csv') return this.notify('Select Demo or Kraken to compare market symbols.');
    let next=this.selection();
    this.modal('Compare symbols',`<section class="manager">
      <input id="compareQuery" type="search" placeholder="Find a symbol or currency" aria-label="Find comparison symbol">
      <small>Compare up to four symbols with ${coin.pair}. Lines start at the same value on the first shared visible candle. Gaps stay blank.</small>
      <div id="compareList" class="savedList"></div>
      <div class="manageFoot"><button id="clearCompare">Clear all</button><div class="space"></div>
        <button class="apply" id="applyCompare">Apply</button></div></section>`);
    const draw=()=>{
      const query=$('compareQuery').value.trim().toLowerCase();
      const list=$('compareList');
      list.innerHTML=coins.filter(a=>a!==coin && (a.pair+' '+a.name).toLowerCase().includes(query)).map(a=>{
        const chosen=next.find(s=>s.id===a.id);
        return `<div class="pairChoice"><button data-compare="${a.id}" aria-pressed="${!!chosen}" ${!chosen && next.length>=4?'disabled':''}>
          ${coinIcon(a.id)}<strong>${a.pair}</strong><small>${a.name}</small><div class="space"></div>${icon(chosen?'check':'plus',16)}</button>
          ${chosen?`<input type="color" aria-label="${a.pair} color" data-color="${a.id}" value="${chosen.color}">`:''}</div>`;
      }).join('') || '<p>No matches</p>';
      $('applyCompare').textContent='Apply · '+next.length;
    };
    $('compareQuery').oninput=draw;
    $('compareQuery').focus();
    $('compareList').onclick=e=>{
      const id=e.target.closest('[data-compare]')?.dataset.compare;
      if (!id) return;
      if (next.some(s=>s.id===id)) next=next.filter(s=>s.id!==id);
      else if (next.length<4) next.push({id,color:palette.find(c=>!next.some(s=>s.color===c))});
      draw();
    };
    $('compareList').oninput=e=>{
      const item=next.find(s=>s.id===e.target.dataset.color);
      if (item) item.color=e.target.value;
    };
    $('clearCompare').onclick=()=>{next=[]; draw();};
    $('applyCompare').onclick=()=>{ $('modal').close(); this.apply(next); };
    draw();
  }
}
