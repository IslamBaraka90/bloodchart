import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const local = process.argv.includes('--local');
const liveMarkets=process.argv.includes('--live-markets');
const file = process.argv.slice(2).find(arg=>!arg.startsWith('--')) || 'dist/BloodChart.html';
const expected = await readFile(file);
const [owner, repo] = (process.env.GITHUB_REPOSITORY || 'IslamBaraka90/bloodchart').split('/');
const path = '/'+repo+'/';
let url = 'https://'+owner.toLowerCase()+'.github.io'+path;
const browser = await chromium.launch();
let server;

async function check(width) {
  const p = await browser.newPage({viewport:{width,height:850}});
  p.setDefaultTimeout(8500);
  const errors = [];
  p.on('pageerror',e=>errors.push(e.message));
  // Pages edges may take a moment to serve a new deployment.
  for (let attempt=0; ; attempt++) {
    const response = await p.goto(url+(attempt?'?check='+Date.now():''),{waitUntil:'domcontentloaded'});
    if (response.status()===200 && expected.equals(await response.body())) break;
    if (local || attempt>=12) assert.fail('Expected the published build at '+url+', got HTTP '+response.status()+' or a different file');
    await delay(5000);
  }
  await p.locator('#ticker svg').waitFor();
  assert.equal(await p.getAttribute('meta[name=application-version]','content'),'0.4.0');
  await p.waitForFunction(()=>document.querySelector('#ohlc').textContent.length>20);
  assert.equal(await p.innerText('#symbol'),'BTCUSD');
  assert.match(await p.innerText('#values'),/EMA 20/);
  assert.ok(await p.evaluate(()=>document.querySelector('canvas').width>=300 && document.documentElement.scrollWidth<=innerWidth));

  await p.click('#studies');
  assert.equal(await p.locator('#studyList .studyRow').count(),56);
  await p.fill('#studySearch','MACD');
  await p.press('#studySearch','Enter');
  await p.click('#done');
  await p.waitForSelector('#paneLabels [title="Moving Average Convergence Divergence settings"]');
  await p.keyboard.press('c');
  await p.click('[data-preset="45"]');
  await p.waitForFunction(()=>document.querySelector('#ticker').innerText.includes('45m'));
  await p.keyboard.press('b');
  await p.click('[data-compare=ETH]');
  await p.click('#applyCompare');
  await p.waitForFunction(()=>document.querySelector('#compare-ETH')?.innerText.includes('%'));
  await p.click('#scaleMode');
  await p.locator('#menu').getByRole('button',{name:'Indexed to 100',exact:true}).click();
  await p.keyboard.press('w');
  await p.fill('#layoutName','Trial');
  await p.click('#layoutForm .apply');
  await p.click('#layoutDone');
  await p.click('#symbol');
  await p.fill('#query','solana');
  await p.press('#query','Enter');
  assert.equal(await p.innerText('#symbol'),'SOLUSD');
  await p.click('#replay');
  const before = await p.innerText('#at');
  await p.click('#next');
  assert.notEqual(await p.innerText('#at'),before);
  await p.click('#exit');
  await p.keyboard.press('w');
  await p.click('#layoutList [aria-label=Open]');
  assert.equal(await p.innerText('#symbol'),'BTCUSD');
  assert.equal(await p.innerText('#scaleMode'),'100');
  assert.match(await p.innerText('#compare-ETH'),/%/);
  assert.match(await p.innerText('#ticker'),/45m/);
  // Always exercise the published adapter. The opt-in live check uses real
  // external datasets. CI uses a fixture so an upstream outage cannot mask a
  // defect in the static build or break an unrelated deployment.
  if (!liveMarkets) {
    await p.route('https://api.kaggle.com/v1/datasets/download/**',route=>{
      const body=['Datetime,Open,High,Low,Close,Adj Close,Volume'];
      for (let i=0;i<200;i++) body.push([new Date(Date.UTC(2026,6,1,i)).toISOString(),100+i,105+i,99+i,103+i,51,123].join(','));
      return route.fulfill({contentType:'text/csv',headers:{'Access-Control-Allow-Origin':'*'},body:body.join('\n')});
    });
  }
  await p.click('#intervalMenu');
  await p.locator('#menu').getByRole('button',{name:'1h',exact:true}).click();
  await p.click('#profile');
  await p.click('#profileForm .apply');
  const cases=[['Stocks','AAPL'],['Forex','EURUSD=X'],['Commodities','GC=F'],
    ['Indices','^GSPC'],['Futures','ES=F'],['ETFs','QQQ']];
  for (const [group,pair] of cases) {
    await p.click('#symbol');
    await p.locator('#assetGroups').getByRole('button',{name:group,exact:true}).click();
    await p.fill('#query',pair);
    await p.click('[data-pair="'+pair+'"]');
    await p.waitForSelector('#loading',{state:'hidden',timeout:65000});
    assert.equal(await p.innerText('#symbol'),pair,group+' · '+await p.innerText('#toast'));
    await p.waitForFunction(()=>document.querySelector('#asOf').textContent.includes('Last bar'));
    assert.match(await p.innerText('#asOf'),/Kaggle · Last bar \d{4}-\d\d-\d\d/);
    assert.equal(await p.innerText('#source'),'Snapshot');
    assert.ok(await p.locator('#pairs .history').count()>5);
    assert.ok(await p.locator('#profileStats').isVisible());
    if (liveMarkets) console.log(width,pair,await p.innerText('#asOf'));
  }
  await p.click('#split');
  await p.locator('#menu').getByRole('button',{name:'Side by side'}).click();
  await p.waitForSelector('#peerLegend',{timeout:65000});
  assert.equal(await p.innerText('#peerSource'),'Snapshot');
  assert.notEqual(await p.innerText('#peerSymbol'),'QQQ');
  await p.click('#peerClose');
  await p.click('#type');
  await p.locator('#menu').getByRole('button',{name:'Heikin Ashi'}).click();
  await p.waitForSelector('#derived');
  assert.match(await p.innerText('#derived'),/Heikin Ashi/);
  const box=await p.locator('#plot').boundingBox();
  await p.mouse.move(box.x+box.width-36,box.y+200);
  await p.mouse.down();
  await p.mouse.move(box.x+box.width-36,box.y+136,{steps:5});
  await p.mouse.up();
  assert.equal(await p.getAttribute('#autoScale','aria-pressed'),'false');
  await p.click('#autoScale');
  assert.deepEqual(errors,[]);
  console.log('Passed',url,width+'px, matching HTML, chart, indicators, replay, search, intervals, comparisons, scales, layouts, ruler, global markets, styles, split and profile');
  await p.close();
}

try {
  if (local) {
    server = createServer((req,res)=>{
      if (req.url!==path) { res.writeHead(404); res.end(); return; }
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      res.end(expected);
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    url = 'http://127.0.0.1:'+server.address().port+path;
  }
  for (const width of [1440,390]) await check(width);
} finally {
  server?.close();
  await browser.close();
}
