import { publicHistory, searchListings } from './market-history.js';

export const localMarkets=typeof location!=='undefined' && ['/','/index.html'].includes(location.pathname) &&
  ['localhost','127.0.0.1'].includes(location.hostname) && location.protocol==='http:';
export const provider=localMarkets?'Yahoo':'Kaggle';
const categories={
  Stocks:[
    ['AAPL','Apple','NASDAQ'],['MSFT','Microsoft','NASDAQ'],['NVDA','NVIDIA','NASDAQ'],
    ['TSLA','Tesla','NASDAQ'],['AMZN','Amazon','NASDAQ'],['GOOGL','Alphabet','NASDAQ'],
    ['META','Meta Platforms','NASDAQ'],['JPM','JPMorgan Chase','NYSE'],['BRK-B','Berkshire Hathaway','NYSE'],
    ['7203.T','Toyota Motor','Tokyo','JPY'],['SAP.DE','SAP','Xetra','EUR'],['RELIANCE.NS','Reliance Industries','NSE','INR']],
  Forex:[
    ['EURUSD=X','EUR / USD','FX'],['GBPUSD=X','GBP / USD','FX'],['JPY=X','USD / JPY','FX','JPY'],
    ['AUDUSD=X','AUD / USD','FX'],['EURGBP=X','EUR / GBP','FX','GBP'],['CHF=X','USD / CHF','FX','CHF']],
  Indices:[
    ['^GSPC','S&P 500','SNP'],['^IXIC','Nasdaq Composite','NASDAQ'],['^DJI','Dow Jones Industrial','DJI'],
    ['^FTSE','FTSE 100','FTSE','GBP'],['^N225','Nikkei 225','Tokyo','JPY'],['^GDAXI','DAX','Xetra','EUR']],
  Commodities:[
    ['GC=F','Gold futures','COMEX'],['SI=F','Silver futures','COMEX'],['CL=F','WTI crude oil futures','NYMEX'],
    ['BZ=F','Brent crude futures','NYMEX'],['NG=F','Natural gas futures','NYMEX'],['HG=F','Copper futures','COMEX']],
  Futures:[
    ['ZN=F','10-year Treasury note futures','CBOT'],
    ['ES=F','E-mini S&P 500','CME'],['NQ=F','E-mini Nasdaq-100','CME'],['YM=F','E-mini Dow','CBOT'],
    ['ZB=F','Treasury bond','CBOT'],['RTY=F','E-mini Russell 2000','CME']],
  ETFs:[['SPY','SPDR S&P 500','NYSE Arca'],['QQQ','Invesco QQQ','NASDAQ'],
    ['GLD','SPDR Gold Shares','NYSE Arca'],['IWM','iShares Russell 2000','NYSE Arca'],
    ['TLT','iShares 20+ Year Treasury Bond','NASDAQ'],['SOXX','iShares Semiconductor','NASDAQ'],
    ['IBIT','iShares Bitcoin Trust','NASDAQ']]
};
// Keep unsupported listings out of the public picker. Do not substitute
// a different contract, exchange or fund behind an existing ticker.
if (!localMarkets) {
  const missing=new Set(['SAP.DE','BZ=F','YM=F','ZB=F','RTY=F','SPY','GLD','IWM']);
  for (const key of Object.keys(categories)) categories[key]=categories[key].filter(([pair])=>!missing.has(pair));
  categories.Stocks.push(['SAP.F','SAP','Frankfurt','EUR']);
  categories.Indices.push(['^VIX','CBOE Volatility Index','CBOE'],['^RUT','Russell 2000','FTSE Russell'],
    ['^HSI','Hang Seng','Hong Kong','HKD'],['^NSEI','Nifty 50','NSE','INR']);
  categories.Forex.push(['EURJPY=X','EUR / JPY','FX','JPY'],['CAD=X','USD / CAD','FX','CAD'],
    ['NZDUSD=X','NZD / USD','FX'],['INR=X','USD / INR','FX','INR']);
}
const safe=s=>typeof s==='string' && /^[A-Z0-9^][A-Z0-9._=^-]{0,26}$/i.test(s);
export const isMarket=id=>typeof id==='string' && id.startsWith('Y:') && safe(id.slice(2));
export function marketAsset(asset) {
  if (!safe(asset.pair)) throw new Error('Invalid market symbol.');
  const {pair,group,venue='',currency='',name=pair}=asset;
  return {market:true,id:'Y:'+pair,pair,group,venue,currency,name,digits:group==='Forex'?5:2};
}
export const catalog=Object.entries(categories).flatMap(([group,items])=>
  items.map(([pair,name,venue,currency='USD'])=>marketAsset({pair,name,venue,currency,group})));
export const byId=id=>catalog.find(c=>c.id===id) || (isMarket(id)?marketAsset({pair:id.slice(2)}):null);

async function remote(path) {
  if (!localMarkets) throw new Error('Global snapshots require the local BloodChart server.');
  const res=await fetch('/api/'+path,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(13000)});
  if (!res.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Market adapter unavailable. Start the latest local server.');
  }
  const body=await res.json();
  if (!res.ok) throw new Error(body.error||'Market data unavailable.');
  return body;
}

export function snapshotRows(engine,values,step) {
  let raw=engine.candles(Float64Array.from(values),0);
  // Some exchanges append an instantaneous last quote inside the final bar.
  // It has no trading range, volume or independent interval of its own.
  if (step<1440 && raw.length>=12 && raw.at(-6)-raw.at(-12)<step*60 &&
      raw.at(-1)===0 && raw.at(-4)===raw.at(-3)) raw=raw.subarray(0,-6);
  return raw;
}

export async function snapshotFor(engine,asset,minutes,signal) {
  const step=[1440,60,30,15,5,1].find(n=>minutes%n===0);
  const data=localMarkets?await remote('history?symbol='+encodeURIComponent(asset.pair)+'&step='+step):
    await publicHistory(asset,step,signal);
  const raw=snapshotRows(engine,data.rows,step);
  const rows=step===minutes ? raw : engine.candles(raw,minutes);
  const group=asset.group||data.group;
  const coin=marketAsset({...asset,group,name:asset.name===asset.pair?data.name||asset.name:asset.name,
    venue:data.venue||asset.venue,currency:data.currency||asset.currency});
  coin.digits=group==='Forex'?(coin.currency==='JPY'?3:5):Math.min(9,Math.max(2,3-Math.floor(Math.log10(raw.at(-2)))));
  coin.asOf=new Date(raw.at(-6)*1000).toISOString().slice(0,step===1440?10:16).replace('T',' ');
  return {coin,raw,rows,step:step*60};
}

// The public version downloads listings on demand and searches them locally.
export function marketPicker({coins,coin,modal,icon,coinIcon,selected,initial='All',title='Find a symbol'}) {
  const $=id=>document.getElementById(id);
  const groups=['All','Crypto',...Object.keys(categories)];
  modal(title,`<div id="directory" class="manager">
    <div class="flex"><input type="search" id="query" maxlength="75" placeholder="Search name or symbol" aria-label="Search name or symbol">
    <button id="discover" type="button" class="apply">${localMarkets?'Search Yahoo':'Search US listings'}</button></div>
    <div id="assetGroups">${groups.map(x=>`<button>${x}</button>`).join('')}</div>
    <small id="marketNote" role="status"></small><div id="results"></div></div>`);
  const query=$('query'),results=$('results'),note=$('marketNote'),more=$('discover');
  let group=initial,extra=[],version=0;
  const filter=()=>{
    const term=query.value.toLowerCase().trim();
    const clean=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
    version++;
    more.disabled=!term;
    note.textContent=localMarkets?'Crypto uses Demo or Kraken. Yahoo Finance provides snapshots that may be delayed.':
      'Crypto uses Demo or Kraken. Other charts load historical snapshots from Kaggle. Search US listings for more stocks and ETFs.';
    results.replaceChildren();
    for (const b of $('assetGroups').children) b.setAttribute('aria-pressed',String(group===b.textContent));
    const seen=new Set();
    for (const asset of [...extra,...coins,...catalog]) {
      const category=asset.group || 'Crypto';
      if ((group!=='All' && category!==group) || seen.has(asset.id)) continue;
      const text=[asset.pair,asset.name,asset.venue,asset.currency,category].join(' ').toLowerCase();
      if (!extra.includes(asset) && !text.includes(term) && !(clean(term) && clean(text).includes(clean(term)))) continue;
      seen.add(asset.id);
      const row=document.createElement('button');
      row.className='item';
      row.dataset.pair=asset.pair;
      row.innerHTML=coinIcon(asset.id)+'<span><strong></strong><small></small></span><small></small>'+(coin.id===asset.id?icon('check',16):'');
      row.querySelector('strong').textContent=asset.pair;
      row.querySelector('span small').textContent=asset.name;
      row.querySelector('span + small').textContent=[category,asset.venue,asset.currency].filter(Boolean).join(' · ');
      row.onclick=()=>{ $('modal').close(); selected(asset); };
      results.append(row);
    }
    if (!seen.size) results.innerHTML='<p>No matches in this category. Try '+more.textContent+' for more symbols.</p>';
  };
  more.onclick=async()=>{
    if (!query.value.trim()) return;
    const n=++version;
    more.disabled=true;
    note.textContent=localMarkets?'Searching Yahoo Finance…':'Loading US listings…';
    try {
      const {options}=localMarkets?await remote('search?q='+encodeURIComponent(query.value.trim())):
        await searchListings(query.value.trim());
      if (n!==version || !results.isConnected) return;
      extra=options.map(s=>catalog.find(a=>a.pair===s.pair) || marketAsset(s));
      group='All';
      filter();
      note.textContent=extra.length?extra.length+' '+(localMarkets?'Yahoo':'US')+' results · History varies by ticker.':'No provider matches for this search.';
    } catch (err) {
      if (version===n) { more.disabled=false; note.textContent=err.message; }
    }
  };
  for (const b of $('assetGroups').children) b.onclick=()=>{ group=b.textContent; filter(); };
  query.oninput=()=>{ extra=[]; filter(); };
  query.onkeydown=e=>{
    if (e.key==='Enter') {
      e.preventDefault();
      (results.querySelector('button')||more).click();
    }
  };
  filter();
  query.focus();
}
