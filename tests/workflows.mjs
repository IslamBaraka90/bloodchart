import assert from 'node:assert/strict';

// Mock public Kraken endpoints so rollover, reconnect, and threshold tests
// exercise the browser's real handlers without relying on market movement.
export async function workflows(browser,origin) {
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  p.setDefaultTimeout(6400);
  const errors=[];
  await p.addInitScript(()=>{
    window.notices=[];
    window.Notification=class {
      static permission='default';
      static async requestPermission() { return this.permission='granted'; }
      constructor(title,{body}) { window.notices.push([title,body]); }
    };
  });
  p.on('pageerror',e=>errors.push(e.message));
  const click=s=>p.locator(s).click();
  const read=key=>p.evaluate(k=>JSON.parse(localStorage.getItem('bloodchart.'+k)),key);
  const events=async()=>await read('events') || [];
  const at=Math.floor(Date.now()/3600000)*3600;
  const day=Math.floor(at/86400)*86400;
  const requests=[];
  let socket,subscriptions=0,offset=0;
  const comparisonMessages=[];
  const customAt=Math.floor(at/2700)*2700;
  const bar=(time,close,volume=3)=>({
    symbol:'BTC/USD',interval:60,interval_begin:new Date(time*1000).toISOString(),
    open:100,high:Math.max(100,close),low:Math.min(100,close),close,volume
  });
  const send=(data,type='update')=>socket.send(JSON.stringify({channel:'ohlc',type,data:[data]}));
  await p.route('https://api.kraken.com/**',async route=>{
    const url=new URL(route.request().url());
    const interval=Number(url.searchParams.get('interval'));
    const result={};
    if (interval) {
      requests.push(interval);
      const current=interval===1440?day:interval===15?customAt:at+offset;
      result.XXBTZUSD=Array.from({length:192},(_,i)=>{
        const v=interval===1440?110+Math.sin(i)*10:100;
        return [current+(i-191)*interval*60,v,v,v,v,v,1,1];
      });
    } else {
      result.XXBTZUSD={o:98,h:[107],l:[95],c:[100],v:[1000]};
      result.XETHZUSD={o:10,h:[11],l:[9],c:[10],v:[100]};
    }
    await route.fulfill({json:{result,error:[]}});
  });
  await p.routeWebSocket('wss://ws.kraken.com/v2',ws=>{
    socket=ws;
    ws.onMessage(data=>{
      const {params,method,req_id}=JSON.parse(data);
      if (params.channel==='ohlc') {
        if (req_id===3) comparisonMessages.push([method,params.symbol,params.interval]);
        if (method==='unsubscribe') return;
        subscriptions++;
        const snapshot=bar(params.interval===15?customAt:at+offset,100);
        send({...snapshot,interval:params.interval,symbol:params.symbol[0]},'snapshot');
      } else if (params.channel==='ticker') {
        ws.send(JSON.stringify({channel:'ticker',type:'update',data:[{symbol:'ETH/USD',last:11}]}));
      }
    });
  });
  const rule=async (left,op,right,mode,name)=>{
    await click('#alerts'); await click('#newAlert');
    const form=p.locator('#alertForm');
    if (left!=='Price') await form.locator('[name=left]').selectOption({label:left});
    await form.locator('[name=op]').selectOption(op);
    if (typeof right==='number') await form.locator('[name=level]').fill(String(right));
    else await form.locator('[name=right]').selectOption({label:right});
    await form.locator('[name=mode]').selectOption(mode);
    await form.locator('[name=name]').fill(name);
    await click('#alertForm .apply');
    await p.waitForSelector('#modal',{state:'hidden'});
  };
  const live=()=>p.waitForSelector('#source[data-stream=Live]');
  const count=async n=>p.waitForFunction(n=>JSON.parse(localStorage.getItem('bloodchart.events') || '[]').length===n,n);
  await p.goto(origin);
  await p.waitForSelector('#ticker svg');
  await p.mouse.click(450,260,{button:'right'});
  assert.ok(Number(await p.inputValue('#alertForm [name=level]'))>0);
  await click('#dismiss');
  await p.locator('#paneLabels .studyLegend').first().hover();
  await click('[title="Alert on RSI"]');
  assert.equal(await p.innerText('#alertForm [name=left] option:checked'),'RSI 14');
  await click('#dismiss');
  await click('#paneLabels [title="Relative Strength Index settings"]');
  await p.selectOption('#studyForm [name=timeframe]','1440');
  await click('[data-tab=Style]');
  await p.fill('#studyForm [name=color0]','#ffaa00');
  await click('#studyForm .apply');
  await p.waitForFunction(()=>document.querySelector('#paneLabels').innerText.includes('1D'));
  await p.keyboard.press('l');
  await p.fill('#templateName','Daily setup');
  await click('#templateForm .apply');
  await click('#templateList [aria-label=Rename]');
  await p.fill('#templateName','Daily momentum');
  await click('#templateForm .apply');
  await p.locator('.rowTitle').filter({hasText:'Trend and momentum'}).click();
  await p.waitForSelector('#paneLabels [title^="Moving Average Convergence"]');
  await click('#templates');
  await click('#undoTemplate');
  assert.equal((await read('studies.v2')).at(-1).timeframe,1440);
  await click('#templates');
  await p.locator('.rowTitle').filter({hasText:'Bands and relative strength'}).click();
  await p.reload();
  await p.waitForSelector('#ticker svg');
  await click('#templates');
  await p.locator('.rowTitle').filter({hasText:'Daily momentum'}).click();
  const restored=await read('studies.v2');
  assert.equal(restored.at(-1).timeframe,1440);
  assert.equal(restored.at(-1).plots[0].color,'#ffaa00');
  await click('#source');await p.locator('#menu button').filter({hasText:'Kraken'}).click();
  await live();
  await p.waitForFunction(()=>document.querySelector('#paneLabels').innerText.includes('1D') &&
    !document.querySelector('#paneLabels').innerText.includes('Loading'));
  assert.ok(requests.includes(1440));
  assert.match(await p.innerText('[data-asset=ETH]'),/11\.00/);
  await click('#alerts'); await click('#desktopAlerts'); await click('#dismiss');
  await rule('Price','up',101,'bar','Price breakout');
  await rule('Price','above',101,'close','Closed high');
  await rule('EMA 20','up','SMA 50','once','Moving average crossover');
  assert.equal((await events()).length,0);
  send(bar(at,102,4));
  await count(2);
  assert.equal(await p.evaluate(()=>window.notices.length),2);
  assert.ok((await events()).some(x=>x.text.includes('Moving average crossover')));
  assert.equal((await read('rules')).find(r=>r.name==='Moving average crossover').enabled,false);
  send(bar(at,100,5));
  send(bar(at,103,6));
  send(bar(at,103,6));
  await p.waitForFunction(()=>document.querySelector('#detail .quote').innerText.includes('103.00'));
  assert.equal((await events()).length,2);
  offset=3600;
  send(bar(at+offset,100,1));
  await count(3);
  assert.match((await events())[0].text,/Closed high/);
  assert.equal((await events())[0].bar,at);
  await click('#alerts');
  await click('#eventsTab');
  assert.equal(await p.locator('.logEvent').count(),3);
  await click('#rulesTab');
  const breakout=p.locator('.savedRow').filter({hasText:'Price breakout'});
  await breakout.locator('[data-pause]').click();
  send(bar(at+offset,103,2));
  await p.waitForFunction(()=>document.querySelector('#detail .quote').innerText.includes('103.00'));
  assert.equal((await events()).length,3);
  await breakout.locator('[data-pause]').click();
  await click('#dismiss');
  await click('#replay');
  assert.equal(await p.getAttribute('#source','data-stream'),'');
  await click('#next');
  assert.equal((await events()).length,3);
  await click('#exit');await live();
  assert.equal(subscriptions,2);
  const before=requests.length;
  await socket.close({code:1011,reason:'Connection lost'});
  await p.waitForSelector('#source[data-stream=Retrying]');
  await p.waitForSelector('#source[data-stream=Live]',{timeout:12000});
  assert.equal(subscriptions,3);
  assert.ok(requests.length>before);
  assert.equal((await events()).length,3);
  send(bar(at+offset,104,10));
  await count(4);
  await p.keyboard.press('c');
  await click('[data-preset="45"]');
  await p.waitForFunction(()=>document.querySelector('#ticker').innerText.includes('45m'));
  await live();
  assert.ok(requests.includes(15));
  await p.keyboard.press('b');
  await click('[data-compare=ETH]');await click('#applyCompare');
  await p.waitForFunction(()=>document.querySelector('#compare-ETH')?.textContent==='+0.00%');
  assert.deepEqual(comparisonMessages,[['subscribe',['ETH/USD'],15]]);
  const push15=(symbol,t,v)=>send({...bar(customAt+t,v,7),symbol,interval:15});
  push15('ETH/USD',0,125);
  push15('BTC/USD',0,105);
  await p.waitForFunction(()=>document.querySelector('#compare-ETH').textContent==='+25.00%' &&
    document.querySelector('#primaryReturn').textContent==='+5.00%');
  push15('BTC/USD',900,110);
  push15('ETH/USD',900,115);
  await p.waitForFunction(()=>document.querySelector('#compare-ETH').textContent==='+15.00%' &&
    document.querySelector('#primaryReturn').textContent==='+10.00%');
  await click('[data-remove-pair=ETH]');
  assert.ok(await p.isHidden('#compareStrip'));
  await p.waitForFunction(()=>document.querySelector('#scaleMode')?.innerText!=='%');
  assert.deepEqual(comparisonMessages.at(-1),['unsubscribe',['ETH/USD'],15]);
  assert.equal((await events()).length,4);
  await p.locator('#intervals').getByRole('button',{name:'1h',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('#ticker').innerText.includes('1h'));
  await live();
  await click('#source');
  await p.locator('#menu button').filter({hasText:'Demo data'}).click();
  await rule('RSI 14 · 1D','above',-1,'once','Simulated RSI');
  await click('#alerts');
  await p.locator('[data-edit]').filter({hasText:'Simulated RSI'}).click();
  assert.equal(await p.inputValue('#alertForm [name=level]'),'-1');
  await p.fill('#alertForm [name=name]','Edited simulation');
  await click('#alertForm .apply');
  await click('#replay');await click('#next');
  await count(5);
  assert.equal((await events())[0].simulation,true);
  assert.match((await events())[0].text,/Edited simulation/);
  await click('#prev');await click('#next');
  assert.equal((await events()).length,5);
  await click('#exit');
  await p.setViewportSize({width:375,height:780});
  await click('#studies');await click('[data-action=templates]');
  await p.locator('.savedRow').first().locator('[aria-label=Delete]').click();
  await p.locator('.savedRow').first().locator('[aria-label=Delete]').click();
  assert.equal((await read('templates')).length,0);
  await click('#dismiss');await click('#alerts');await click('#newAlert');
  assert.ok(await p.evaluate(()=>document.querySelector('#modal').scrollWidth<=document.querySelector('#modal').clientWidth));
  await click('#cancelAlert');
  await click('#dismiss');
  await p.reload();
  await p.waitForSelector('#ticker svg');
  assert.equal((await read('rules')).length,4);
  assert.equal((await events()).length,5);
  assert.deepEqual(errors,[]);
  console.log('Passed alert rules and history, live custom bars, comparison subscriptions, bar close, reconnect, replay isolation, templates and timeframe persistence');
  await p.close();
}
