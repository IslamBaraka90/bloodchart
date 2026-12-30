import { coins } from './data.js';

const symbols = new Map(coins.map(c=>[c.id+'/USD',c]));
export function candleFrom(packet, symbol, minutes) {
  if (packet?.symbol !== symbol || packet.interval !== minutes) return null;
  const {open, high, low, close, volume} = packet;
  const at = Date.parse(packet.interval_begin)/1000;
  if (!Number.isInteger(at) || at < 0 || ![open,high,low,close,volume].every(Number.isFinite) ||
      low<=0 || low>Math.min(open,close) || high<Math.max(open,close) || volume<0) return null;
  return Float64Array.of(at,open,high,low,close,volume);
}

// Each exchange update is a complete, cumulative OHLCV candle. Never add its
// volume to the previous version or move back in time after a reconnect.
export function mergeBar(rows, bar, minutes) {
  const before=rows.at(-6);
  const delta=bar[0]-before;
  if (delta<0 || (delta===0 && bar[5]<rows.at(-1))) return rows;
  if (delta===0) {
    if (bar.every((x,i)=>x===rows[rows.length-6+i])) return rows;
    const result=rows.slice();
    result.set(bar,result.length-6);
    return result;
  }
  if (delta!==minutes*60) return null;
  const result = new Float64Array(Math.min(rows.length+6,721*6));
  result.set(rows.subarray(rows.length+6-result.length));
  result.set(bar,result.length-6);
  return result;
}

export class KrakenFeed {
  constructor(asset,interval,handlers) {
    this.symbol = asset.id+'/USD';
    this.interval = interval;
    this.handlers=handlers;
    this.attempts=0;
    this.closed=false;
  }
  stop() {
    this.closed=true;
    this.release();
  }
  compare(list) {
    if (this.socket?.readyState!==1) return;
    const before=this.others || [];
    for (const [method,pairs] of [['unsubscribe',before.filter(v=>!list.includes(v))],
      ['subscribe',list.filter(v=>!before.includes(v))]]) {
      if (!pairs.length) continue;
      const params={channel:'ohlc',symbol:pairs,interval:this.interval};
      if (method==='subscribe') params.snapshot=true;
      this.socket.send(JSON.stringify({method,params,req_id:3}));
    }
    this.others=list;
  }
  release() {
    clearTimeout(this.timer);
    clearInterval(this.watchdog);
    const socket=this.socket;
    this.socket=null;
    if (socket && socket.readyState<2) socket.close();
  }
  retry() {
    if (this.closed) return;
    this.release();
    const delay = Math.min(60000,5000*2**Math.min(4,this.attempts++));
    this.handlers.status('Retrying');
    this.timer=setTimeout(()=>this.start(true),delay);
  }
  start(recover=false) {
    if (this.closed) return;
    this.release();
    this.handlers.status(recover ? 'Syncing' : 'Connecting');
    let socket;
    try { socket=this.socket=new WebSocket('wss://ws.kraken.com/v2'); }
    catch { this.retry(); return; }
    const current=()=>!this.closed && this.socket===socket;
    let last=Date.now(), ready=false, syncing=false;
    const started=last;
    const buffer=[];
    this.watchdog=setInterval(()=>{
      if (current() && (Date.now()-last>16000 || (!ready && Date.now()-started>26000))) this.retry();
    },4000);
    socket.onopen=()=>{
      if (!current()) return;
      const send=(params,req_id)=>socket.send(JSON.stringify({method:'subscribe',params,req_id}));
      send({channel:'ohlc',interval:this.interval,symbol:[this.symbol],snapshot:true},1);
      send({channel:'ticker',symbol:[...symbols.keys()],snapshot:true},2);
      this.others=[];
      this.compare(this.handlers.symbols());
    };
    socket.onclose=socket.onerror=()=>{ if (current()) this.retry(); };
    socket.onmessage=async event=>{
      if (!current()) return;
      let message;
      try { message=JSON.parse(event.data); } catch { return; }
      last=Date.now();
      if (message.success===false && message.req_id===1) { this.retry(); return; }
      if (!Array.isArray(message.data)) return;
      if (message.channel==='status' && ['maintenance','offline'].includes(message.data[0]?.system)) {
        this.retry(); return;
      }
      if (message.channel==='ticker') {
        for (const tick of message.data) {
          const asset=symbols.get(tick.symbol);
          if (asset && tick.symbol!==this.symbol && Number.isFinite(tick.last) && tick.last>0) {
            this.handlers.quote(asset,tick.last);
          }
        }
        return;
      }
      if (message.channel!=='ohlc' || !['snapshot','update'].includes(message.type)) return;
      for (const packet of message.data) {
        if (!this.others?.includes(packet.symbol)) continue;
        const bar=candleFrom(packet,packet.symbol,this.interval);
        if (bar) this.handlers.extra(symbols.get(packet.symbol),bar);
      }
      const bars=message.data.map(x=>candleFrom(x,this.symbol,this.interval)).filter(Boolean);
      if (!bars.length) return;
      if (ready) {
        for (const bar of bars) if (!this.handlers.bar(bar,false)) { this.retry(); return; }
        return;
      }
      buffer.push(...bars);
      if (syncing) return;
      syncing=true;
      if (recover) {
        try {
          const apply=await this.handlers.recover();
          if (!current()) return;
          apply();
        } catch { if (current()) this.retry(); return; }
      }
      // Establish a baseline after history repair. A snapshot is not a new trade.
      for (const bar of buffer) if (!this.handlers.bar(bar,true)) { this.retry(); return; }
      ready=true;
      this.attempts=0;
      this.handlers.status('Live');
    };
  }
}
