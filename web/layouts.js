import { coins } from './data.js';
import { validInterval, intervalName } from './intervals.js';
import { scales } from './scales.js';
import { validProfile } from './profile.js';
import { styles, validView } from './prices.js';
import { isMarket } from './markets.js';
import { validate } from './library.js';
import { icon } from './icons.js';

const $=id=>document.getElementById(id);
const isAsset=id=>coins.some(c=>c.id===id);
const point=p=>Number.isFinite(p?.time) && Number.isFinite(p?.price);
const validPeer=p=>!p || ((p.source==='market'?isMarket(p.symbol):['demo','kraken'].includes(p.source) && isAsset(p.symbol)) &&
  validInterval(p.minutes) && Object.hasOwn(styles,p.style) && validView(p) &&
  [p.stacked,p.range,p.cursor].every(x=>typeof x==='boolean') &&
  Number.isSafeInteger(p.count) && p.count>0 && Number.isFinite(p.endTime) &&
  Array.isArray(p.items) && p.items.every(i=>!validate(i)));

export function validLayout(v) {
  return v && typeof v.name==='string' && !!v.name.trim() && v.name.length<=48 &&
    (v.source==='csv' ? v.symbol==='CSV' && typeof v.fileId==='string' :
      v.source==='market'?isMarket(v.symbol):['demo','kraken'].includes(v.source) && isAsset(v.symbol)) &&
    (validInterval(v.minutes) || (v.source==='csv' && v.minutes===0)) &&
    Object.hasOwn(styles,v.style) && validView(v) && validPeer(v.peer) && (!v.profile || validProfile(v.profile)) &&
    Number.isInteger(v.mode) && !!scales[v.mode] &&
    Array.isArray(v.watch) && v.watch.length>0 && v.watch.every(isAsset) &&
    Array.isArray(v.items) && v.items.every(i=>!validate(i)) &&
    Array.isArray(v.compare) && v.compare.length<=4 &&
    v.compare.every(c=>isAsset(c?.id) && /^#[0-9a-f]{6}$/i.test(c.color)) &&
    Array.isArray(v.marks) && v.marks.every(m=>['trend','horizontal','box','measure','fib'].includes(m?.tool) && point(m.a) && point(m.b)) &&
    Number.isSafeInteger(v.count) && v.count>0 && Number.isFinite(v.endTime);
}

export class LayoutManager {
  constructor(read,save,modal,notify,capture,restore) {
    Object.assign(this,{save,modal,notify,capture,restore});
    const stored=read('layouts',[]);
    this.saved=Array.isArray(stored)?stored.filter(validLayout):[];
  }
  async use(snapshot) {
    if (this.busy) return;
    this.busy=true;
    const before=structuredClone(this.capture());
    $('modal').close();
    try {
      if (await this.restore(structuredClone(snapshot))) {
        this.previous=before;
        this.notify('Opened '+(snapshot.name || 'previous layout'));
      }
    } finally { this.busy=false; }
  }
  open(rename=-1) {
    const editing=rename>=0;
    const current=this.capture();
    this.modal('Chart layouts',`<section class="manager">
      <form id="layoutForm"><label>${editing?'Rename layout':'Save '+current.symbol+' · '+intervalName(current.minutes)+' · '+scales[current.mode]}
        <div class="flex"><input id="layoutName" placeholder="Layout name" maxlength="48" autocomplete="off" required>
        <button class="apply" type="submit">${editing?'Rename':'Save'}</button></div></label></form>
      <small id="layoutStatus" role="status">Save this view, comparisons, watchlist, studies and drawings in this browser. Alerts stay separate.${current.source==='csv'?' Reopen the same CSV before loading this layout.':''}</small>
      <div id="layoutList" class="savedList"></div>
      <div class="manageFoot"><button id="backLayout" ${this.previous?'':'disabled'}>${icon('undo',16)} Previous layout</button>
      <div class="space"></div><button id="layoutDone" class="apply">Done</button></div></section>`);
    const input=$('layoutName'), list=$('layoutList'), info=$('layoutStatus');
    if (editing) input.value=this.saved[rename].name;
    input.focus();
    const store=(next,message)=>{
      if (!this.save('layouts',next)) { info.textContent='Storage unavailable. Free browser storage and try again.'; return; }
      this.saved=next;
      this.open();
      $('layoutStatus').textContent=message;
    };
    $('layoutForm').onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim();
      if (!name || this.saved.some((v,i)=>i!==rename && v.name.toLowerCase()===name.toLowerCase())) {
        info.textContent='Use a new name, or use Update to replace the existing view.'; return;
      }
      const next=this.saved.slice();
      if (editing) next[rename]={...next[rename],name};
      else next.unshift({...structuredClone(this.capture()),name});
      store(next,'Saved “'+name+'”.');
    };
    $('layoutDone').onclick=()=>$('modal').close();
    $('backLayout').onclick=()=>this.use(this.previous);
    list.innerHTML='<h3>Saved on this device</h3>';
    if (!this.saved.length) list.insertAdjacentHTML('beforeend','<p>Give this chart a name to save your first layout.</p>');
    this.saved.forEach((v,i)=>{
      const row=document.createElement('div');
      row.className='savedRow';
      row.innerHTML='<button class="rowTitle"><strong></strong><small></small><small></small></button>';
      row.querySelector('strong').textContent=v.name;
      const details=row.querySelectorAll('small');
      details[0].textContent=[v.source==='kraken'?'Kraken':v.source==='csv'?'File':v.source==='market'?'Snapshot':'Demo',v.symbol,intervalName(v.minutes),scales[v.mode]].join(' · ');
      details[1].textContent=v.items.length+' studies · '+v.marks.length+' drawings'+(v.compare.length?' · '+v.compare.length+' comparisons':'');
      row.firstChild.onclick=()=>this.use(v);
      const button=(title,glyph,action,confirm=false)=>{
        const b=document.createElement('button');
        b.title=title;
        b.setAttribute('aria-label',title);
        b.innerHTML=glyph?icon(glyph,16):title;
        b.onclick=()=>{
          if (confirm && !b.dataset.confirm) { b.dataset.confirm='yes'; b.textContent='Confirm'; return; }
          action();
        };
        row.append(b);
      };
      button('Rename','edit',()=>this.open(i));
      button('Update','refresh',()=>store(this.saved.map((s,k)=>k===i?{...structuredClone(this.capture()),name:v.name}:s),'Updated “'+v.name+'”.'),true);
      button('Delete','trash',()=>store(this.saved.filter((_,k)=>k!==i),'Layout deleted.'),true);
      button('Open',null,()=>this.use(v));
      list.append(row);
    });
  }
}
