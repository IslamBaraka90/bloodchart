// Hosted charts request public files directly in the visitor's browser.
// Do not ship credentials, proxy arbitrary URLs or publish price archives.
const downloads='https://api.kaggle.com/v1/datasets/download/benjaminpo/finance-dataset';
const listings='https://raw.githubusercontent.com/benjaminpo/finance-dataset/main/config/listings/';
const regions={
  T:['jp','Tokyo','JPY'], NS:['in','NSE','INR'], F:['eu','Frankfurt','EUR'],
  DE:['eu','Xetra','EUR'], PA:['eu','Paris','EUR'], AS:['eu','Amsterdam','EUR'],
  TO:['ca','Toronto','CAD'], HK:['hk','Hong Kong','HKD'], AX:['au','ASX','AUD']
};
const symbol=/^[A-Z0-9^][A-Z0-9._=^-]{0,26}$/;
const nativeSteps=[1,5,15,30,60,1440];

export function lookupSymbol(pair) {
  if (!symbol.test(pair)) throw new Error('Invalid symbol.');
  if (pair.startsWith('^')) return {folder:'indices',suffix:'-indices',group:'Indices'};
  if (pair.endsWith('=X')) return {folder:'currencies',suffix:'-fx',group:'Forex'};
  if (pair.endsWith('=F')) return {folder:'futures',suffix:'-futures',group:'Futures'};
  const region=pair.includes('.')?pair.split('.').at(-1):'';
  const [code,venue,currency]=regions[region] || ['us','US','USD'];
  return {folder:'stocks_'+code,suffix:code==='us'?'':'-'+code,group:'Stocks',venue,currency};
}

export function historyURL(pair,step) {
  if (!nativeSteps.includes(step)) throw new Error('Invalid data interval.');
  const {suffix,folder}=lookupSymbol(pair);
  const key=pair.replace(/^\^/,'').replaceAll('=','_');
  const path=folder+'/'+(step===1440?'1d':step+'m')+'/'+key+'.csv';
  return downloads+(step===1440?'':'-intraday')+suffix+'/'+encodeURIComponent(path);
}

export function decodeHistory(text,step) {
  // The archive contains raw and adjusted closes. Mixing an adjusted close
  // with raw high/low prices would produce impossible candles around splits.
  const lines=text.trim().split(/\r?\n/);
  const names=lines[0].toLowerCase().split(',');
  const columns=['open','high','low','close','volume'].map(n=>names.indexOf(n));
  if (!['date','datetime'].includes(names[0]) || columns.some(k=>k<0)) throw new Error('Unexpected market file format.');
  const rows=[];
  for (let j=1;j<lines.length;j++) {
    const fields=lines[j].split(',');
    const stamp=step===1440?fields[0].slice(0,10):fields[0].replace(/([+-]\d\d)(\d\d)$/,'$1:$2');
    const t=Date.parse(stamp)/1000;
    const [o,h,l,c,v]=columns.map(k=>Number(fields[k]));
    if (!Number.isSafeInteger(t) || ![o,h,l,c,v].every(Number.isFinite) ||
        l<=0 || h>1e20 || l>Math.min(o,c) || h<Math.max(o,c) || v<0 || v>1e30) continue;
    if (rows.length && t<rows.at(-6)) throw new Error('Market file timestamps are out of order.');
    if (t===rows.at(-6)) rows.length-=6;
    rows.push(t,o,h,l,c,v);
  }
  if (rows.length<12) throw new Error('Too few valid candles in this snapshot. Try another interval.');
  return rows;
}

async function getText(url,signal) {
  const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal});
  if (!r.ok) {
    const error=new Error(r.status===404?'Symbol or interval unavailable in this archive.':
      r.status===429?'Market request limit reached. Please try again later.':'Snapshot unavailable (HTTP '+r.status+').');
    error.status=r.status;
    throw error;
  }
  return r.text();
}

export async function publicHistory(asset,step,signal) {
  const url=historyURL(asset.pair,step);
  const info=lookupSymbol(asset.pair);
  let text;
  // Retry a transient network or provider failure once. Never retry a
  // cancelled request, a missing ticker or a rate limit.
  for (const ms of [16000,35000]) {
    const timeout=AbortSignal.timeout(ms);
    try {
      text=await getText(url,signal?AbortSignal.any([timeout,signal]):timeout);
      break;
    } catch (e) {
      if (signal?.aborted || e.status<500) throw e;
    }
  }
  if (!text) throw new Error('Could not load the public snapshot. Check your connection and retry.');
  return {rows:decodeHistory(text,step),group:asset.group||info.group,
    venue:asset.venue||info.venue,currency:asset.currency||info.currency};
}

function csvFields(row) {
  const values=[];
  let field='',quoted=false;
  for (let i=0;i<row.length;i++) {
    const ch=row[i];
    if (ch==='"') {
      if (quoted && row[i+1]==='"') { field+=ch; i++; }
      else quoted=!quoted;
    } else if (ch===',' && !quoted) {
      values.push(field);
      field='';
    } else field+=ch;
  }
  return [...values,field];
}

let directory;
export async function searchListings(query) {
  if (!directory) {
    const files=await Promise.allSettled(['sp500-constituents.csv','nasdaq-listed-symbols.csv']
      .map(file=>getText(listings+file,AbortSignal.timeout(13000))));
    const map=new Map();
    files.forEach((file,index)=>{
      if (file.status!=='fulfilled' || !file.value.trimStart().startsWith('Symbol,')) return;
      for (const row of file.value.trim().split(/\r?\n/).slice(1)) {
        const fields=csvFields(row);
        const pair=fields[0].replaceAll('.','-');
        if (!symbol.test(pair) || !fields[1] || map.has(pair) || (index && fields[4]==='Y')) continue;
        const venue=index?'NASDAQ':fields[8]||'US';
        const group=index && fields[7]==='Y'?'ETFs':'Stocks';
        map.set(pair,{pair,name:fields[1].slice(0,100),group,venue,currency:'USD'});
      }
    });
    if (!map.size) throw new Error('Additional listings unavailable. Try the built-in directory.');
    directory=[...map.values()];
  }
  const term=query.toUpperCase();
  const matches=directory.filter(a=>a.pair.includes(term) || a.name.toUpperCase().includes(term));
  const rank=a=>a.pair===term?0:a.pair.startsWith(term)?1:2;
  return {options:matches.sort((a,b)=>rank(a)-rank(b)).slice(0,40)};
}
