// Local-only adapter. Never forward client headers, cookies, arbitrary paths
// or destinations. Daily candles are keyed by the venue's trading date.
const intervals=new Map([[1,['1m','5d']],[5,['5m','1mo']],[15,['15m','1mo']],
  [30,['30m','1mo']],[60,['1h','1y']],[1440,['1d','5y']]]);
const groups={EQUITY:'Stocks',ETF:'ETFs',INDEX:'Indices',FUTURE:'Futures',CURRENCY:'Forex'};
const safeSymbol=s=>typeof s==='string' && /^[A-Z0-9^][A-Z0-9._=^-]{0,26}$/i.test(s);
const text=s=>String(s||'').replace(/[<>&"'\x00-\x1f]/g,' ').trim().slice(0,85);
const memo=new Map();

async function yahoo(path,ttl=60000) {
  const hit=memo.get(path);
  if (hit?.expires>Date.now()) return hit.data;
  const response=await fetch('https://query1.finance.yahoo.com'+path,{
    headers:{'User-Agent':'BloodChart/0.4 (personal chart viewer)'},redirect:'error',
    signal:AbortSignal.timeout(10500)
  });
  if (!response.ok) throw new Error(response.status===429?'Provider rate limit. Try again later.':'Market history unavailable for this symbol or interval.');
  const data=await response.json();
  if (memo.size>=48) memo.delete(memo.keys().next().value);
  memo.set(path,{data,expires:Date.now()+ttl});
  return data;
}

export function normalizeHistory(result,step) {
  const {timestamp,meta,indicators}=result || {};
  const quote=indicators?.quote?.[0];
  if (!quote || !timestamp?.length || !meta) throw new Error('No data returned.');
  const venueDay=new Intl.DateTimeFormat('sv-SE',{timeZone:meta.exchangeTimezoneName||'UTC',
    year:'numeric',month:'2-digit',day:'2-digit'});
  const values=new Map();
  for (let i=0;i<timestamp.length;i++) {
    const [o,h,l,c]=['open','high','low','close'].map(key=>quote[key]?.[i]);
    if (![o,h,l,c].every(v=>Number.isFinite(v) && v>0)) continue;
    const volume=quote.volume?.[i] ?? 0;
    const t=timestamp[i];
    if (!Number.isSafeInteger(t) || !Number.isFinite(volume) || volume<0 ||
        l>Math.min(o,c) || h<Math.max(o,c)) continue;
    // The final live quote can be a duplicate with a non-bucket timestamp.
    const time=step===1440?Date.parse(venueDay.format(t*1000)+'T00:00:00Z')/1000:t;
    if (step!==1440 && time%60!==0) continue;
    if (values.has(time) && !volume) continue;
    values.set(time,[time,o,h,l,c,volume]);
  }
  if (values.size<2) throw new Error('Too few valid candles. Try a longer interval.');
  return {rows:Array.from(values.values()).sort((a,b)=>a[0]-b[0]).flat(),
    currency:text(meta.currency),name:text(meta.shortName||meta.longName),venue:text(meta.fullExchangeName||meta.exchangeName),
    group:groups[meta.instrumentType],timeZone:text(meta.exchangeTimezoneName)};
}

export async function markets(request,response) {
  const send=(status,obj)=>{
    response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',
      'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'});
    response.end(JSON.stringify(obj));
  };
  if (request.method!=='GET' || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host||'') ||
    ['cross-site','same-site'].includes(request.headers['sec-fetch-site'])) return send(403,{error:'Local chart only.'});
  const {pathname,searchParams:p}=new URL(request.url,'http://localhost');
  try {
    if (pathname==='/api/search') {
      const q=p.get('q')?.trim();
      if (!q || q.length>75) return send(400,{error:'Enter a name or ticker.'});
      const result=await yahoo('/v1/finance/search?q='+encodeURIComponent(q)+'&quotesCount=20&newsCount=0',300000);
      const options=(result.quotes||[]).filter(s=>safeSymbol(s.symbol) && Object.hasOwn(groups,s.quoteType))
        .map(s=>({pair:s.symbol,name:text(s.shortname||s.longname||s.symbol),venue:text(s.exchDisp||s.exchange),group:groups[s.quoteType]}));
      return send(200,{options});
    }
    const symbol=p.get('symbol'), step=Number(p.get('step'));
    if (pathname!=='/api/history' || !safeSymbol(symbol) || !intervals.has(step)) return send(400,{error:'Unknown market or interval.'});
    const [interval,range]=intervals.get(step);
    const data=await yahoo('/v8/finance/chart/'+encodeURIComponent(symbol)+'?interval='+interval+'&range='+range);
    return send(200,normalizeHistory(data.chart?.result?.[0],step));
  } catch (error) {
    const message=error.name==='TimeoutError'?'Market request timed out.':error.message;
    return send(502,{error:message || 'Market data unavailable.'});
  }
}
