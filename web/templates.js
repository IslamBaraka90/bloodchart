import { defaults, validate, caption } from './library.js';
import { icon } from './icons.js';

const $=id=>document.getElementById(id);
const builtins=[
  {name:'Trend and momentum',items:[2,17,46,24].map(defaults)},
  {name:'Bands and relative strength',items:[13,21,40].map(defaults)},
  {name:'Moving averages with daily RSI',items:[2,1,46,21].map(defaults)}
];
builtins[2].items[3].timeframe=1440;

export class Templates {
  constructor(studies,read,save,notify,modal) {
    Object.assign(this,{studies,save,notify,modal});
    const saved=read('templates',[]);
    this.saved=Array.isArray(saved)?saved.filter(t=>typeof t?.name==='string' &&
      Array.isArray(t.items) && t.items.every(item=>!validate(item))):[];
  }
  store() { this.save('templates',this.saved); }
  open(rename=-1) {
    const current=this.studies.items;
    const editing=rename>=0;
    this.modal('Indicator templates',`<section class="manager">
      <form id="templateForm">
        <label>${editing?'Rename template':'Save current setup · '+current.length+' indicators'}
        <div class="flex"><input id="templateName" required maxlength="48" placeholder="Template name" autocomplete="off">
        <button class="apply" type="submit">${editing?'Rename':'Save'}</button></div></label>
      </form>
      <small id="templateMsg" role="status">Stores inputs, style, order, visibility and timeframes on this device.</small>
      <div id="templateList" class="savedList"></div>
      <div class="manageFoot"><button id="undoTemplate" ${this.before?'':'disabled'}>${icon('undo',16)} Undo last apply</button>
      <div class="space"></div><button id="manageStudies" class="apply">Indicators</button></div>
      </section>`);
    const input=$('templateName');
    if (editing) input.value=this.saved[rename].name;
    input.focus();
    $('templateForm').onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim();
      if (!name || this.saved.some((t,i)=>i!==rename && t.name.toLowerCase()===name.toLowerCase())) {
        $('templateMsg').textContent='Choose a unique, non-empty name. Use Update to replace a saved setup.'; return;
      }
      if (editing) this.saved[rename].name=name;
      else this.saved.unshift({name,items:structuredClone(current)});
      this.store(); this.open();
      $('templateMsg').textContent='Saved “'+name+'”.';
    };
    $('manageStudies').onclick=()=>{ $('modal').close(); this.studies.open(); };
    $('undoTemplate').onclick=()=>{
      this.studies.commit(this.before);
      this.before=null;
      $('modal').close(); this.notify('Previous indicators restored.');
    };
    const list=$('templateList');
    for (const [title,entries] of [['My templates',this.saved],['Ready to use',builtins]]) {
      const heading=document.createElement('h3');
      heading.textContent=title;
      list.append(heading);
      if (!entries.length) {
        const empty=document.createElement('p');
        empty.textContent='Save your first setup above.';
        list.append(empty);
      }
      entries.forEach((t,i)=>{
        const row=document.createElement('div');
        row.className='savedRow';
        row.innerHTML=`<button class="rowTitle" data-use="${i}"><strong></strong><small></small></button>`;
        row.querySelector('strong').textContent=t.name;
        row.querySelector('small').textContent=t.items.map(x=>caption(x)+(x.enabled?'':' (hidden)')).join(', ') || 'Clean chart';
        const apply=()=>{
          this.before=structuredClone(this.studies.items);
          this.studies.commit(structuredClone(t.items));
          $('modal').close();
          this.notify('Applied “'+t.name+'” · Undo in Templates');
        };
        row.querySelector('button').onclick=apply;
        const button=(text,glyph,fn,confirm=false)=>{
          const b=document.createElement('button');
          b.title=text;
          b.setAttribute('aria-label',text);
          b.innerHTML=glyph?icon(glyph,16):text;
          b.onclick=()=>{
            if (confirm && !b.dataset.confirm) {b.dataset.confirm='yes'; b.textContent='Confirm'; return;}
            fn();
          };
          row.append(b);
        };
        if (entries===this.saved) {
          button('Rename','edit',()=>this.open(i));
          button('Update from chart','refresh',()=>{t.items=structuredClone(this.studies.items);this.store();this.open();},true);
          button('Delete','trash',()=>{this.saved.splice(i,1);this.store();this.open();},true);
        }
        button('Apply',null,apply);
        list.append(row);
      });
    }
  }
}
