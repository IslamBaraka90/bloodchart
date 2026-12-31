import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEngine } from '../web/engine.js';
import { catalog, byCode, defaults, validate } from '../web/library.js';
import { compute, valueAt, visibleFrame } from '../web/plots.js';
import { FrameBook } from '../web/frames.js';
import { candleFrom, mergeBar } from '../web/stream.js';
import { AlertBook, matches, sample, sources } from '../web/alerts.js';
import { forward, inverse, compareWindow } from '../web/scales.js';
import { demoBars, intervalName, restriction, krakenStep, visibleAt } from '../web/intervals.js';
import { aggregatePeriod } from '../web/data.js';
import { parseCSV, coins, demoQuotes, intervals } from '../web/data.js';
import { priceSeries } from '../web/prices.js';
import { matchingWindow } from '../web/split.js';
import { normalizeHistory } from '../scripts/markets.mjs';
import { snapshotRows } from '../web/markets.js';
import { decodeHistory, historyURL } from '../web/market-history.js';

const bytes = await readFile(new URL('../web/engine.wasm', import.meta.url));
const engine = await createEngine(bytes);
const header = 'time,open,high,low,close,volume\n';

test('the browser engine is a freestanding Blood WebAssembly module', () => {
  const module = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const names = WebAssembly.Module.exports(module).map(e => e.name);
  for (const name of ['candles', 'demo', 'frame', 'studies', 'indicator', 'summary']) assert.ok(names.includes('bc_' + name));
});

test('CSV validation and interval aggregation share the Blood boundary', () => {
  const { rows, shortest } = parseCSV(engine, header + '300,1,5,1,3,2\n600,3,6,2,5,8\n');
  assert.equal(shortest, 300);
  assert.deepEqual([...engine.candles(rows, 15)], [0,1,6,1,5,10]);
  assert.deepEqual([...engine.summary(rows)], [1,6,1,5,10,400]);
});

test('reject missing prices, non-numeric fields, duplicates and impossible OHLC', () => {
  for (const row of ['60,,4,2,2,0', '60,2,4,2,2,-1', '60,2,2,3,1,1',
    '60,2,4,1,NaN,0', '60,2,4,1,2,=1', '60,2,1e500,1,2,0', '0,2,4,1,2,0']) {
    assert.throws(() => parseCSV(engine, header + '0,2,4,2,2,0\n' + row), /row 2/);
  }
});

test('watchlist and last candle agree across all intervals and memory growth', () => {
  const book = demoQuotes(engine);
  const rows = engine.demo(coins[0]);
  for (const minutes of intervals.keys()) {
    const bars = engine.candles(rows, minutes);
    assert.equal(bars.at(-2), book.BTC.stats[3]);
    const lines = engine.studies(bars, { ema: 20, sma: 50, rsi: 14, bands: 20, vwap: true });
    assert.equal(lines.length, bars.length);
    assert.ok(Number.isNaN(lines[0]));
    assert.ok(lines.at(-4) >= 0 && lines.at(-4) <= 100);
    assert.ok(lines.at(-3) <= lines.at(-2));
    const frame = engine.frame(bars, lines, 37, 6);
    assert.equal(frame.length, 4 + 37 * 12);
    assert.ok(frame[1] > frame[0] && frame[2] > 0 && frame[3] > 0);
    for (let i = 4; i < frame.length; i += 12) {
      assert.ok(frame[i + 2] <= frame[i + 3]);
      assert.ok(frame[i + 5] > 0 && frame[i + 5] <= 1);
    }
  }
  assert.equal(book.BTC.stats[3], coins[0].price);
});

test('warming an indicator does not fill its past values', () => {
  const rows = engine.candles(engine.demo(coins[1], 12 * 60), 60);
  const lines = engine.studies(rows, { ema: 5, sma: 20, rsi: 14, bands: 0, vwap: false });
  for (let i = 0; i < 60; i++) {
    assert.equal(Number.isFinite(lines[6*i]), i >= 4);
    assert.equal(Number.isFinite(lines[6*i+1]), i >= 19);
    assert.equal(Number.isFinite(lines[6*i+2]), i >= 14);
    assert.ok(Number.isNaN(lines[6*i+3]) && Number.isNaN(lines[6*i+5]));
  }
});

test('every catalog entry has its own inputs and yields causal, correctly sized plots', () => {
  assert.equal(byCode.size,56);
  assert.equal(catalog.length,56);
  const rows = engine.demo(coins[0],512);
  let outputs = 0;
  for (const def of catalog) {
    const item = defaults(def.code);
    assert.equal(validate(item), '', def.name);
    assert.ok(def.fields.length,def.name);
    const all = engine.indicator(rows,def,item.params);
    const early = engine.indicator(rows.subarray(0,317*6),def,item.params);
    assert.equal(all.length,def.plots.length,def.name);
    for (const [k,series] of all.entries()) {
      const label = def.name+' '+def.plots[k].name;
      assert.equal(series.length,512,label);
      assert.ok(series.some(Number.isFinite),label);
      assert.deepEqual(early[k], series.subarray(0,317), label);
      outputs++;
    }
  }
  assert.equal(outputs,87);
});

test('all studies accept one candle, short histories and zero-volume flat markets', () => {
  const flat = Float64Array.from(Array.from({length:128}, (_,i)=>[300*i,10,10,10,10,0]).flat());
  for (const def of catalog) {
    const item = defaults(def.code);
    for (const size of [1,3,128]) {
      for (const plot of engine.indicator(flat.subarray(0,size*6),def,item.params)) {
        assert.equal(plot.length,size);
        assert.ok(plot.every(x=>Number.isFinite(x) || Number.isNaN(x)),def.name);
      }
    }
    const bad = structuredClone(item);
    bad.plots.forEach(plot=>{ plot.enabled = false; });
    assert.ok(validate(bad),def.name);
    for (const field of def.fields) {
      const changed = structuredClone(item);
      changed.params[field.key] = field.options ? field.first-1 : field.min-1;
      assert.ok(validate(changed),def.name+' '+field.label);
    }
  }
});

test('study caching respects independent settings, source and visibility', () => {
  const rows = engine.demo(coins[2],120);
  const items = [2,2,2,24,21].map(defaults);
  items[2].params.source=1;
  items[3].intervals=[240];
  items[4].enabled=false;
  const studies=compute(engine,rows,items,60);
  assert.equal(studies.cache.size,2);
  assert.equal(studies.active.length,3);
  assert.equal(studies.panes.length,0);
  const [a,b,c] = studies.active.map(s=>s.plots[0].data);
  assert.equal(a,b);
  assert.notDeepEqual(a,c);
  const next=compute(engine,rows,items,240,studies.cache);
  assert.equal(next.panes.length,1);
  assert.equal(next.active[0].plots[0].data,a);
});

test('Ichimoku displacement never reads later observations in replay', () => {
  const rows = engine.demo(coins[0],200);
  const studies = compute(engine,rows,[defaults(19)],60);
  const [,,lead,span,lag]=studies.active[0].plots;
  assert.equal(valueAt(lead,125,100),lead.data[99]);
  assert.ok(Number.isNaN(valueAt(span,126,100)));
  assert.equal(valueAt(lag,73,100),rows[99*6+4]);
  assert.ok(Number.isNaN(valueAt(lag,74,100)));
  const view = {rows,engine,start:25,end:100,limit:100,count:75,studies};
  const before = visibleFrame(view,600,6,26).frame;
  const prefix = rows.slice(0,600);
  const trimmed = {...view, rows:prefix, studies:compute(engine,prefix,[defaults(19)],60)};
  assert.deepEqual(before,visibleFrame(trimmed,600,6,26).frame);
});

test('zoomed out volume scale uses total trades per pixel', () => {
  const rows = Float64Array.from(Array.from({length:20},(_,i)=>[300*i,10,10,10,10,3]).flat());
  const studies = compute(engine,rows,[defaults(46)],5);
  const view = {rows,engine,start:0,end:20,limit:20,count:20,studies};
  assert.equal(visibleFrame(view,5,4,0).volMax,12);
});


test('custom averages change the intended series, with independent signal smoothing', () => {
  const rows = engine.demo(coins[0], 256);
  const run = (code,options) => engine.indicator(rows,byCode.get(code),{...defaults(code).params,...options});
  for (const [i,code] of [1,2,4,3,6].entries()) {
    assert.deepEqual(run(13,{b:i+1})[0],run(code,{n:20})[0]);
  }
  const [line,signal,hist] = run(24,{n:7,b:20,c:4,d:2,extra:2});
  const expected = run(1,{n:7})[0].at(-1)-run(1,{n:20})[0].at(-1);
  const smoothed = line.slice(-4).reduce((v,x)=>v+x,0)/4;
  assert.equal(line.at(-1),expected);
  assert.ok(Math.abs(signal.at(-1)-smoothed)<1e-8);
  assert.ok(Math.abs(hist.at(-1)-(expected-smoothed))<1e-8);
  const lastRanges = Array.from({length:14},(_,i)=>{
    const k=rows.length-6*(i+1);
    return Math.max(rows[k+2],rows[k-2])-Math.min(rows[k+3],rows[k-2]);
  });
  const atr = lastRanges.reduce((v,x)=>v+x,0)/14;
  assert.ok(Math.abs(run(40,{b:2})[0].at(-1)-atr)<1e-8);
  assert.ok(Math.abs(run(41,{b:2})[0].at(-1)-100*atr/rows.at(-2))<1e-8);
});

test('multi-timeframe studies agree with native calculations without revealing unfinished bars', () => {
  const raw=engine.demo(coins[0],288*120);
  const hourly=engine.candles(raw,60);
  const book=new FrameBook(engine,coins[0],raw,300,()=>{});
  const daily=engine.candles(raw,1440);
  const item=defaults(21);
  item.timeframe=1440;
  const items=[item,defaults(21)];
  const result=compute(engine,hourly,items,60,null,book);
  assert.equal(result.cache.size,2);
  const plot=result.active[0].plots[0];
  const expected=engine.indicator(daily,byCode.get(21),item.params)[0];
  for (let i=0;i<hourly.length/6;i++) {
    const closed=Math.floor((i+1)/24)-1;
    assert.equal(valueAt(plot,i,i+1),closed<0?NaN:expected[closed]);
  }
  const cut=50*24+13;
  const prefix=raw.slice(0,cut*12*6);
  const early=compute(engine,engine.candles(prefix,60),items,60,null,
    new FrameBook(engine,coins[0],prefix,300,()=>{}));
  assert.equal(valueAt(early.active[0].plots[0],cut-1,cut),valueAt(plot,cut-1,cut));
  item.timeframe=15;
  const lower=compute(engine,hourly,[item],60,null,book).active[0].plots[0];
  const lowRSI=engine.indicator(engine.candles(raw,15),byCode.get(21),item.params)[0];
  assert.equal(valueAt(lower,85,86),lowRSI[86*4-1]);
  const csvBook=new FrameBook(engine,coins[0],hourly,3600,()=>{});
  assert.match(compute(engine,hourly,[item],0,null,csvBook).active[0].state,/Unavailable/);
});

test('all multi-timeframe studies including displaced plots obey the replay cutoff', () => {
  const raw=engine.demo(coins[0],288*8), base=engine.candles(raw,5);
  const cut=1447, prefix=raw.slice(0,cut*6);
  const items=catalog.map(d=>({...defaults(d.code),timeframe:60}));
  const calc=rows=>compute(engine,rows,items,5,null,new FrameBook(engine,coins[0],rows,300,()=>{}));
  const all=calc(base), early=calc(prefix);
  for (const [k,study] of all.active.entries()) {
    for (const [p,plot] of study.plots.entries()) {
      for (const i of [14,762,cut-365,cut-130,cut-2,cut-1]) {
        assert.equal(valueAt(plot,i,cut),valueAt(early.active[k].plots[p],i,cut),study.label);
      }
    }
  }
  assert.ok(Number.isNaN(valueAt(all.active[18].plots[4],cut-3,cut)));
  assert.ok(Number.isNaN(valueAt(all.active[18].plots[0],cut,cut)));
  assert.ok(Number.isFinite(valueAt(all.active[18].plots[2],cut,cut)));
});

test('remote native histories deduplicate, protect the open candle and drop obsolete responses',async()=>{
  let complete,calls=0,updates=0;
  const fetcher=()=>new Promise(resolve=>{ calls++; complete=resolve; });
  const raw=engine.demo(coins[0],288*40);
  const higher=engine.candles(raw,1440);
  const book=new FrameBook(engine,coins[0],null,300,()=>updates++,fetcher);
  book.use([1440]);
  assert.equal(book.get(1440).state,'Loading…');
  book.get(1440); book.refresh(true);
  assert.equal(calls,1);
  complete(higher);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(updates,1);
  assert.equal(book.get(1440).confirmed,higher.at(-6));
  const item={...defaults(21),timeframe:1440};
  const plot=compute(engine,raw,[item],5,null,book).active[0].plots[0];
  assert.equal(plot.mapping.at(-1),higher.length/6-2);
  book.refresh(true);
  book.close(); complete(higher);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(updates,1);
});

test('Kraken cumulative updates replace in place, append once, reject older or malformed bars and detect gaps',()=>{
  const tick={symbol:'BTC/USD',interval:5,interval_begin:'2026-01-01T00:00:00Z',
    open:10,high:15,low:9,close:12,volume:3};
  const parse=packet=>candleFrom(packet,'BTC/USD',5);
  const before=parse(tick);
  for (const change of [{symbol:'ETH/USD'},{interval:15},{volume:-1},{high:4},{interval_begin:'bad'},{close:NaN}]) {
    assert.equal(parse({...tick,...change}),null);
  }
  const updated=mergeBar(before,parse({...tick,volume:5,close:14}),5);
  assert.equal(updated.length,6);
  assert.equal(updated[5],5);
  assert.equal(updated[4],14);
  assert.equal(mergeBar(updated,before,5),updated);
  const next=parse({...tick,interval_begin:'2026-01-01T00:05:00Z'});
  const combined=mergeBar(updated,next,5);
  assert.equal(combined.length,12);
  assert.equal(mergeBar(combined,next,5),combined);
  assert.equal(mergeBar(combined,before,5),combined);
  assert.equal(mergeBar(combined,parse({...tick,interval_begin:'2026-01-01T00:15:00Z'}),5),null);
});

test('alert crossing and threshold rules handle equality, missing values and indicator pairs',()=>{
  assert.ok(matches('up',0,1));
  assert.ok(matches('down',1,-1));
  assert.ok(matches('cross',-1,1));
  assert.ok(matches('above',NaN,1));
  assert.ok(matches('below',0,-1));
  for (const op of ['cross','up','down','above','below']) {
    assert.ok(!matches(op,-1,0));
    assert.ok(!matches(op,1,NaN));
  }
  assert.ok(!matches('cross',NaN,1));
  assert.ok(!matches('up',1,2));
  const rows=engine.demo(coins[0],250);
  const studies=compute(engine,rows,[defaults(2),defaults(1)],60);
  const fields=sources({rows,studies});
  const [price,left,right]=fields.keys();
  assert.equal(price,'price');
  assert.ok(Number.isNaN(sample({left,right},fields,12)));
  assert.equal(sample({left,right},fields,240),studies.active[0].plots[0].data[240]-studies.active[1].plots[0].data[240]);
});

test('a bar-close crossing waits for a delayed native confirmation and fires exactly once',()=>{
  const raw=engine.demo(coins[0],288*8), rows=engine.candles(raw,60);
  const book=new FrameBook(engine,coins[0],null,300,()=>{});
  const daily=engine.candles(raw,1440);
  const item={...defaults(1),timeframe:1440,params:{n:2,source:0}};
  const entry={rows:daily,confirmed:daily[4*6]};
  book.series.set(1440,entry);
  const chart={rows,coin:coins[0],limit:5*24+1,interval:60,frames:book};
  chart.studies=compute(engine,rows,[item],60,null,book);
  const plot=chart.studies.active[0].plots[0].data;
  const level=(plot[3]+plot[4])/2;
  const left=chart.studies.active[0].key+'#0';
  const events=[];
  const rule={id:'daily',enabled:true,scope:'test',mode:'close',left,op:'cross',right:'number',level};
  const alerts=Object.assign(Object.create(AlertBook.prototype),{
    rules:[rule],pendingClose:new Set(),last:new Map(),saveRules:()=>{},
    context:()=>({chart,scope:'test',simulation:false}),fire:(text,bar)=>events.push(bar)
  });
  alerts.observe(true);
  assert.deepEqual(events,[]);
  assert.ok(alerts.pendingClose.has('daily'));
  entry.confirmed=daily[5*6];
  chart.studies=compute(engine,rows,[item],60,null,book);
  alerts.observe(false,1440);
  alerts.observe(false,1440);
  assert.deepEqual(events,[rows[(5*24-1)*6]]);
});

test('custom intervals respect the source and never double-count streamed volume',()=>{
  assert.equal(krakenStep(7),1);
  assert.equal(krakenStep(45),15);
  assert.equal(krakenStep(120),60);
  assert.equal(krakenStep(20160),1440);
  assert.equal(intervalName(120),'2h');
  assert.equal(intervalName(0.5),'30s');
  assert.equal(intervalName(20160),'2W');
  assert.equal(restriction(45,'kraken'),'');
  assert.ok(restriction(0.5,'demo'));
  assert.ok(restriction(7,'csv',{shortest:300}));
  assert.equal(restriction(0.5,'csv',{shortest:10}),'');
  assert.ok(restriction(0,'demo'));
  assert.ok(restriction(60000,'demo'));
  assert.ok(visibleAt(defaults(2),7));
  assert.ok(!visibleAt({...defaults(2),custom:false},7));
  const base=Float64Array.of(0,5,8,5,7,3,900,7,9,6,8,4,1800,8,10,6,6,5);
  assert.deepEqual([...aggregatePeriod(engine,base,15,45)],[0,5,10,5,6,12]);
  const replaced=mergeBar(base,Float64Array.of(1800,8,11,6,10,7),15);
  assert.deepEqual([...aggregatePeriod(engine,replaced,15,45)],[0,5,11,5,10,14]);
  const rolled=mergeBar(replaced,Float64Array.of(2700,10,12,7,11,6),15);
  assert.equal(aggregatePeriod(engine,rolled,15,45).length,12);
});

test('synthetic minute paths reproduce demo OHLCV before regrouping to seven minutes',()=>{
  const raw=engine.demo(coins[0],500);
  const fine=demoBars(engine,raw,1);
  const back=engine.candles(fine,5);
  assert.equal(back.length,raw.length);
  for (let i=0;i<back.length;i++) assert.ok(Math.abs(back[i]-raw[i])<=Math.abs(raw[i])*1e-12);
  assert.deepEqual(demoBars(engine,raw,7),engine.candles(fine,7));
});

test('all scale projections invert accurately and agree with the Blood candle geometry',()=>{
  const rows=engine.demo(coins[0],32);
  for (const mode of [0,1,2,3]) {
    const base=rows[4];
    const f=engine.frame(rows,Float64Array.of(Infinity,-Infinity,mode,base),40,6);
    assert.ok(f[1]>f[0] && f[2]>0);
    for (let i=0;i<32;i++) for (let k=1;k<=4;k++) {
      const price=rows[i*6+k];
      const at=forward(price,mode,base);
      const project=(f[1]-at)/(f[1]-f[0]);
      assert.ok(Math.abs(project-f[4+i*12+k])<1e-10);
      assert.ok(Math.abs(inverse(at,mode,base)-price)<1e-8);
    }
  }
  for (const mode of [1,2,3]) {
    assert.ok(engine.frame(rows.subarray(0,6),Float64Array.of(Infinity,-Infinity,mode,rows[4]),1,3)[2]>0);
  }
});

test('comparison bases follow the first shared bar and respect missing or replay-hidden data',()=>{
  const bars=(...pairs)=>Float64Array.from(pairs.flatMap(([t,x])=>[t,x,x,x,x,0]));
  const primary=bars([60,120],[120,100],[180,110],[240,105]);
  const other=bars([120,2],[240,4]);
  const chart={rows:primary,start:0,end:4,comparisons:[{rows:other}],engine};
  const bounds=Float64Array.of(Infinity,-Infinity);
  const a=compareWindow(chart,bounds);
  assert.equal(a.first,1);
  assert.equal(a.base,100);
  assert.equal(a.overlays[0].multiplier,50);
  assert.deepEqual([...a.overlays[0].closes],[NaN,2,NaN,4]);
  assert.deepEqual([...bounds],[100,200]);
  chart.end=1;
  assert.equal(compareWindow(chart,bounds).overlays.length,0);
  chart.start=2;chart.end=4;
  assert.equal(compareWindow(chart,bounds).base,105);
});

test('manual scales preserve the horizontal geometry in all four coordinate systems',()=>{
  const rows=engine.candles(engine.demo(coins[0],200),15);
  for (let mode=0;mode<4;mode++) {
    const info=[NaN,NaN,mode,rows[4]];
    const auto=engine.frame(rows,Float64Array.from(info),100,6);
    const mid=(auto[0]+auto[1])/2;
    const fixed=engine.frame(rows,Float64Array.of(...info,(mid+auto[0])/2,(mid+auto[1])/2,1),100,6);
    for (let i=4;i<auto.length;i+=12) {
      assert.equal(auto[i],fixed[i]);
      assert.ok(Math.abs((fixed[i+3]-fixed[i+2])-2*(auto[i+3]-auto[i+2]))<1e-9);
      assert.equal(auto[i+5],fixed[i+5]);
    }
  }
});

test('visible volume sums to the source volume and the point of control is inside the value area',()=>{
  const rows=engine.demo(coins[1],600);
  for (const n of [8,36,120]) for (const pct of [1,70,100]) {
    const a=engine.profile(rows,n,pct);
    const total=engine.summary(rows)[4];
    assert.ok(Math.abs(a.slice(7).reduce((x,y)=>x+y,0)-total)<total*1e-10);
    assert.ok(a[4]<=a[3] && a[3]<=a[5]);
    const covered=a.slice(7+2*a[4],9+2*a[5]).reduce((x,y)=>x+y,0);
    assert.ok(covered/total>=pct/100-1e-9);
  }
  const flat=engine.profile(Float64Array.of(1,7,7,7,7,0),16,70);
  assert.equal(flat[6],0);
  assert.ok(flat.every(Number.isFinite));
});

test('synthetic prices honor replay cutoffs, preserve source rows and bound pathological gap sizes',()=>{
  const rows=engine.demo(coins[0],250), original=rows.slice();
  for (const style of ['heikin','renko','pnf','kagi','range']) {
    const chart={engine,rows,coin:coins[0],style,interval:5,start:5,end:140,limit:140};
    const prior=priceSeries(chart);
    assert.ok(prior.synthetic);
    assert.ok(prior.data[0]>=rows[30] && prior.data.at(-6)<=rows[139*6]);
    const cut=priceSeries({...chart,rows:rows.slice(0,140*6)});
    assert.deepEqual(prior.data,cut.data);
    if (prior.map) prior.map.forEach((i,j)=>assert.equal(rows[i*6],prior.data[j*6]));
  }
  assert.deepEqual(rows,original);
  assert.equal(engine.columns(rows,1,1e-12),null);
  const minute=demoBars(engine,engine.demo(coins[0]),1);
  const end=minute.length/6;
  for (const style of ['renko','range']) {
    const s=priceSeries({engine,rows:minute,coin:coins[0],interval:1,style,start:end-130,end,limit:end});
    assert.ok(s.synthetic && s.data.length>0,style);
  }
});

test('linked windows match different intervals, holes, history bounds and disjoint dates',()=>{
  const chart=(times,interval)=>({rows:Float64Array.from(times.flatMap(t=>[t,1,1,1,1,1])),
    limit:times.length,interval,start:0,end:times.length});
  const a=chart([60,120,180,240],1), b=chart([0,180,360],3);
  assert.deepEqual(matchingWindow(a,b),{count:2,end:2,partial:false});
  assert.deepEqual(matchingWindow(b,a),{count:4,end:4,partial:true});
  assert.equal(matchingWindow(chart([720],1),b),null);
  assert.equal(matchingWindow(chart([120],1),chart([0,240],1)),null);
  b.limit=1;
  assert.equal(matchingWindow(a,b).end,1);
});

test('market snapshots normalize venue dates, omit invalid quotes and preserve missing volume as zero',()=>{
  const result={meta:{exchangeTimezoneName:'Asia/Tokyo',currency:'JPY',instrumentType:'EQUITY'},
    timestamp:[Date.UTC(2026,4,2,23)/1000,Date.UTC(2026,4,3,23)/1000,Date.UTC(2026,4,4,23)/1000],
    indicators:{quote:[{open:[2,null,4],low:[1,2,3],high:[4,5,6],close:[3,4,5],volume:[100,50,null]}]}};
  const data=normalizeHistory(result,1440);
  assert.deepEqual(data.rows,[Date.UTC(2026,4,3)/1000,2,4,1,3,100,Date.UTC(2026,4,5)/1000,4,6,3,5,0]);
  assert.equal(data.group,'Stocks');
  assert.throws(()=>normalizeHistory(null,60),/No data/);
  const stub=[0,2,4,1,3,100,1800,3,3,3,3,0];
  assert.equal(snapshotRows(engine,stub,60).length,6);
  assert.equal(snapshotRows(engine,stub,30).length,12);
});

test('public archive uses the correct dataset, interval, venue and ticker',()=>{
  for (const [pair,step,suffix,file] of [
    ['AAPL',60,'-intraday','stocks_us/60m/AAPL.csv'],
    ['EURUSD=X',5,'-intraday-fx','currencies/5m/EURUSD_X.csv'],
    ['^GSPC',1440,'-indices','indices/1d/GSPC.csv'],
    ['GC=F',15,'-intraday-futures','futures/15m/GC_F.csv'],
    ['ES=F',60,'-intraday-futures','futures/60m/ES_F.csv'],
    ['7203.T',60,'-intraday-jp','stocks_jp/60m/7203.T.csv'],
    ['QQQ',1440,'','stocks_us/1d/QQQ.csv']
  ]) assert.equal(historyURL(pair,step),
    'https://api.kaggle.com/v1/datasets/download/benjaminpo/finance-dataset'+suffix+'/'+encodeURIComponent(file));
  assert.throws(()=>historyURL('bad/input',60));
  assert.throws(()=>historyURL('AAPL',32));
});

test('archive import uses raw OHLCV, UTC times and exchange dates and rejects non-data',()=>{
  const sample=[
    'Datetime,Open,High,Low,Close,Adj Close,Volume',
    '2026-08-04T10:30:00+0100,30,34,29,31,15,20',
    '2026-08-04T11:30:00+0100,30,29,28,31,16,12',
    '2026-08-05T11:30:00+0100,31,36,30,35,17,12',
    '2026-08-05T11:30:00+0100,31,36,30,34,17,'
  ].join('\r\n');
  const data=decodeHistory(sample,60);
  assert.deepEqual(data,[Date.UTC(2026,7,4,9,30)/1000,30,34,29,31,20,Date.UTC(2026,7,5,10,30)/1000,31,36,30,34,0]);
  assert.equal(decodeHistory(sample,1440)[0],Date.UTC(2026,7,4)/1000);
  assert.throws(()=>decodeHistory('<html>Offline</html>',60));
});
