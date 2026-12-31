import { Chart, money, dateLabel } from './chart.js';
import { lowerBound, typeMenu, describeStyle, styles } from './prices.js';
import { icon } from './icons.js';
import { coins, periodFor, aggregatePeriod } from './data.js';
import { intervalName, restriction, demoBars, customPicker, standard } from './intervals.js';
import { FrameBook } from './frames.js';
import { StudyPanel } from './study-panel.js';
import { defaults } from './library.js';
import { snapshotFor, byId, catalog, provider } from './markets.js';
import { KrakenFeed, mergeBar } from './stream.js';

const $=id=>document.getElementById(id);
const press=(id,v)=>$(id).setAttribute('aria-pressed',String(v));
const seconds=c=>c.interval*60 || c.frames?.step || 1;

// Intersect time spans, not bar numbers. The right edge is exclusive.
// Include a longer bar that straddles the start of the selected window.
export function matchingWindow(from,to) {
  const start=from.rows[from.start*6], end=from.rows[(from.end-1)*6]+seconds(from);
  let a=lowerBound(to.rows,start,to.limit);
  if (a && to.rows[(a-1)*6]+seconds(to)>start) a--;
  const b=lowerBound(to.rows,end,to.limit);
  if (b<=a) return null;
  return {count:b-a,end:b,partial:start<to.rows[0] || end>to.rows[(to.limit-1)*6]+seconds(to)};
}

export class Split {
  constructor(main,context,helpers) {
    Object.assign(this,{main,context,...helpers});
    this.enabled=false;
    this.range=true;
    this.cursor=true;
    this.token=0;
    const other=this.other=new Chart($('peerPlot'),main.engine,{
      alertLevels:()=>[],legend:(i,panes)=>this.legend(i,panes),
      scale:manual=>press('peerAuto',!manual),
      range:()=>this.link(other,main),
      cursor:t=>this.track(main,t)
    });
    main.events.range=()=>this.sync();
    main.events.cursor=t=>this.track(other,t);
    this.studies=new StudyPanel((k,f)=>this.read('peer.'+k,k==='studies.v2'?[defaults(2),defaults(46)]:f),
      (k,v)=>this.save('peer.'+k,v),items=>other.study(items),()=>standard);
    this.studies.secondary=true;
    $('peerStudies').innerHTML=icon('studies',17);
    $('peerStudies').onclick=()=>this.studies.open();
    $('peerClose').innerHTML=icon('close',16);
    $('peerClose').onclick=()=>this.close();
    $('peerAuto').onclick=()=>other.auto();
    $('split').innerHTML=icon('split',17)+'<span class="footerText">Split</span>';
    $('split').onclick=()=>this.open();
    $('peerSymbol').onclick=()=>this.pick();
    $('peerType').onclick=()=>typeMenu(other,'peerType',this.menu,this.modal,()=>this.buttons());
    $('peerInterval').onclick=()=>{
      const load=m=>this.load(other.coin,this.source,m);
      const options=[...new Set([1,...standard,other.interval])].filter(m=>!restriction(m,this.source))
        .map(m=>[intervalName(m),null,()=>load(m),m===other.interval]);
      options.push(['Custom interval…','clock',()=>customPicker(this.modal,this.source,null,other.interval,[],load,()=>{})]);
      this.menu('peerInterval',options);
    };
    $('peerSource').onclick=()=>{
      const coin=other.coin?.market?coins[1]:other.coin;
      this.menu('peerSource',[
        ['Demo','candles',()=>this.load(coin,'demo',other.interval),this.source==='demo'],
        ['Kraken · Live stream','refresh',()=>this.load(coin,'kraken',other.interval),this.source==='kraken'],
        ['Global snapshots','search',()=>this.pick('Stocks'),this.source==='market'],
        ['Reload','refresh',()=>this.load(other.coin,this.source,other.interval)]
      ]);
    };
    window.addEventListener('pagehide',()=>this.stop());
    window.addEventListener('pageshow',e=>{ if (e.persisted) this.live(true); });
    setInterval(()=>{ if (this.enabled && !this.context().replay) this.frames?.refresh(); },1000);
  }

  open() {
    this.menu('split',[
      ['Single chart','candles',()=>this.close(),!this.enabled],
      ['Side by side','split',()=>this.show(false),this.enabled && !this.stacked],
      ['Stacked','layers',()=>this.show(true),this.enabled && this.stacked],
      ['Link time ranges','clock',()=>{ this.range=!this.range; this.sync(); },this.range],
      ['Link crosshairs','cross',()=>{ this.cursor=!this.cursor; this.clearCursor(); },this.cursor]
    ]);
  }
  show(stacked,view=null) {
    this.stacked=stacked;
    $('chartsGrid').classList.toggle('stacked',stacked);
    $('chartsGrid').classList.add('paired');
    $('peer').hidden=false;
    press('split',true);
    if (this.enabled && !view) return;
    this.enabled=true;
    const {coin,minutes,source}=this.context();
    if (view) {
      this.range=view.range;
      this.cursor=view.cursor;
      const asset=byId(view.symbol) || coins.find(a=>a.id===view.symbol);
      return this.load(asset,view.source,view.minutes,view);
    }
    const asset=source==='market' ? catalog.find(a=>a.id!==coin.id && a.group===coin.group) || catalog[0] :
      coins.find(a=>a.id!==coin.id && a.id==='ETH') || coins[0];
    return this.load(asset,source==='csv'?'demo':source,minutes>=1?minutes:60);
  }
  close() {
    this.token++;
    this.marketRequest?.abort();
    this.enabled=false;
    this.stop();
    this.frames?.close();
    this.ready=false;
    this.clearCursor();
    $('peer').hidden=true;
    press('split',false);
    $('chartsGrid').classList.remove('stacked','paired');
  }
  clearCursor() {
    for (const c of [this.main,this.other]) {
      c.linkedTime=c.cursor=null;
      c.paint();
    }
  }
  track(target,t) {
    if (!this.enabled || !this.ready || !this.cursor) return;
    target.linkedTime=t;
    target.paint();
  }
  notice(message='') {
    $('peerNotice').hidden=!message;
    $('peerNotice').textContent=message;
  }
  link(from,to) {
    if (!this.enabled || !this.ready || this.busy || this.empty) return;
    if (!this.range) return this.notice();
    const match=matchingWindow(from,to);
    this.notice(!match?'No overlapping dates. Pan or unlink the time ranges.':match.partial?'Partial overlap · Limited history':'');
    if (match) to.window(match.count,match.end,false);
  }
  sync() {
    if (!this.enabled || !this.ready || this.busy) return;
    const {replay}=this.context();
    const {main,other}=this;
    if (replay) this.stop();
    const until=main.rows[(main.limit-1)*6]+seconds(main);
    // Only completed peer bars can be shown while replaying.
    const limit=replay?lowerBound(other.rows,until-seconds(other)+1):other.total;
    this.empty=limit===0;
    $('peerStage').classList.toggle('empty',this.empty);
    if (this.empty) return this.notice('No completed bars before this replay time.');
    const following=other.end===other.limit;
    const changed=other.limit!==limit;
    other.limit=limit;
    if (changed) other.window(Math.min(other.count,limit),following?limit:other.end,false);
    this.link(main,other);
    if (!replay && !this.feed && this.source==='kraken') this.live(true);
    this.buttons();
  }
  pick(initial='All') {
    this.symbolDialog(false,a=>this.load(a,a.market?'market':this.source==='kraken'?'kraken':'demo',this.other.interval || 60),
      this.other.coin||this.main.coin,initial,'Second chart symbol');
  }
  buttons() {
    const c=this.other;
    if (!c.coin) return;
    $('peerSymbol').textContent=c.coin.pair;
    $('peerSymbol').title=[c.coin.name,c.coin.venue,c.coin.currency].filter(Boolean).join(' · ');
    $('peerInterval').textContent=intervalName(c.interval);
    $('peerType').innerHTML=icon(c.style,17);
    $('peerType').title=styles[c.style]+' · Second chart style';
    $('peerSource').textContent=this.context().replay?'Replay':this.source==='market'?'Snapshot':
      this.source==='kraken'?'Kraken · '+(this.status||'Connecting'):'Demo';
    $('peerSource').title=c.coin.market && !this.context().replay?provider+' · Last bar '+c.coin.asOf+' UTC':'Second data source';
  }
  legend(i,panes) {
    const c=this.other;
    describeStyle(c,$('peerDerived'),this.modal);
    $('peerInfo').hidden=$('peerDerived').hidden;
    const bar=c.readout;
    const label=['O','H','L','C'].map((s,k)=>s+' '+money(bar[k+1],c.coin.digits)).join('   ');
    const names=c.studies.active.filter(s=>!s.def.pane).map(s=>s.label).join('  ·  ');
    $('peerLegend').textContent=(c.projection.series.warning?'':label)+(names?'\n'+names:'');
    $('peerLegend').title=dateLabel(c.rows[i*6],true);
    $('peerLegend').className=bar[4]>=bar[1]?'up':'down';
    const labels=$('peerPanes');
    if (labels.childElementCount!==panes.length) labels.replaceChildren(...panes.map(()=>document.createElement('span')));
    panes.forEach(({s,top},k)=>{
      labels.children[k].style.top=top+5+'px';
      labels.children[k].textContent=s.label;
    });
  }
  async load(asset,source,minutes,view=null) {
    const error=restriction(minutes,source);
    if (error) return this.notify(error);
    const token=++this.token;
    this.marketRequest?.abort();
    this.marketRequest=source==='market'?new AbortController():null;
    const c=this.other,engine=c.engine;
    this.busy=true;
    this.stop();
    this.notice('Loading '+asset.pair+'…');
    $('peerStage').classList.add('pending');
    for (const b of $('peerTools').children) if (b.id!=='peerClose') b.disabled=true;
    try {
      let rows,raw=null,step=300,result;
      if (source==='market') {
        result=await snapshotFor(engine,asset,minutes,this.marketRequest.signal);
        ({coin:asset,rows,raw,step}=result);
      } else if (source==='kraken') {
        result=await periodFor(engine,asset,minutes);
        rows=result.rows;
      } else {
        raw=engine.demo(asset);
        rows=demoBars(engine,raw,minutes);
      }
      if (token!==this.token) return;
      this.frames?.close();
      this.frames=new FrameBook(engine,asset,raw,step,book=>{
        if (book===this.frames && this.ready) c.study(this.studies.items,true);
      });
      this.source=source;
      this.period=result;
      this.status='';
      if (view) {
        c.style=view.style;
        this.studies.items=view.items;
      }
      c.load(rows,asset,this.studies.items,[],false,minutes,this.frames);
      if (view) {
        c.boxes=view.boxes || {};
        c.reversal=view.reversal || 3;
        c.manual=view.manual || null;
        c.events.scale(Boolean(c.manual));
        c.window(view.count,view.follow?c.total:lowerBound(rows,view.endTime+1),false);
      }
      this.ready=true;
      this.busy=false;
      this.live();
      this.sync();
    } catch (error) {
      if (token!==this.token) return;
      this.busy=false;
      this.notify('Second chart · '+error.message);
      if (!this.ready) this.close();
      else this.sync();
    } finally {
      if (token===this.token) {
        $('peerStage').classList.remove('pending');
        for (const b of $('peerTools').children) b.disabled=false;
      }
    }
  }
  stop() {
    this.feed?.stop();
    this.feed=null;
  }
  live(recover=false) {
    if (this.source!=='kraken' || !this.ready || this.context().replay || !this.enabled) return;
    const c=this.other, {coin,interval,engine}=c;
    this.stop();
    const use=period=>{
      this.period=period;
      this.busy=true;
      try { c.tick(period.rows,this.studies.items); }
      finally { this.busy=false; }
      this.sync();
    };
    this.feed=new KrakenFeed(coin,this.period.step,{
      symbols:()=>[], quote:()=>{}, status:s=>{ this.status=s; this.buttons(); },
      recover:async()=>{
        const result=await periodFor(engine,coin,interval);
        return ()=>use(result);
      },
      bar:bar=>{
        const {base,step}=this.period;
        const next=mergeBar(base,bar,step);
        if (!next) return false;
        if (base!==next) use({base:next,step,rows:aggregatePeriod(engine,next,step,interval)});
        return true;
      }
    });
    this.feed.start(recover);
  }
  capture() {
    if (!this.enabled || !this.ready) return null;
    const c=this.other;
    return {symbol:c.coin.id,source:this.source,minutes:c.interval,stacked:this.stacked,
      style:c.style,boxes:c.boxes,reversal:c.reversal,manual:c.manual,items:this.studies.items,
      count:c.count,endTime:c.rows[(c.end-1)*6],follow:c.end===c.total,range:this.range,cursor:this.cursor};
  }
}
