'use strict'
// Independent API statistics review. Test fixtures are synthesized in memory.
require('./runtime.js')
const assert = require('node:assert/strict')
const trace = require('./04-Trace/app.js')
let seed = 5001
const random = n => (seed = seed * 48271 % 2147483647) % n
const statuses = [0,100,200,201,204,301,304,399,400,404,429,499,500,503,599]
const SENSITIVE = /customer-path|sensitive-host|header-marker|body-marker|session-marker|fragment-marker|user-marker|passwd-marker|private-marker|email-marker|cookie-marker/
const har = records => JSON.stringify({log:{entries:records.map(([method,path,status,ms])=>({
  time:ms===null?-1:ms,
  request:{
    method,url:'https://user-marker:passwd-marker@sensitive-host.invalid'+path+'?email=email-marker#fragment-marker',
    cookies:[{name:'session-marker',value:'cookie-marker'}],headers:[{name:'test',value:'header-marker'}],
    postData:{text:'private-marker'}
  },response:{status,content:{text:'body-marker'}}
}))}})
const csvText = records => ['method,url,status,duration_ms',...records.map(([m,p,s,t])=>
  m+',https://sensitive-host.invalid'+p+'?session=session-marker#fragment-marker,'+s+','+(t??''))].join('\n')
const round = n => Number(n.toFixed(3))
const stats = rows => {
  const ms=rows.map(x=>x[3]).filter(x=>x!==null)
  const errors=rows.filter(x=>!(x[2]>=100&&x[2]<400)).length
  // Find first elapsed time whose empirical cumulative distribution reaches the target.
  const percentile = p => ms.length ? Math.min(...ms.filter(t=>100*ms.filter(v=>v<=t).length>=p*ms.length)) : '—'
  return {n:rows.length,errors,rate:rows.length?round(errors*100/rows.length):'—',timed:ms.length,p50:percentile(50),p95:percentile(95)}
}
const run = (a,b,opts,serial) => {
  const reports = trace.run([serial(a),serial(b)],opts)
  assert.doesNotMatch(reports.summary,SENSITIVE)
  assert.doesNotMatch(JSON.stringify(reports),new RegExp(SENSITIVE.source.replace('customer-path|','')))
  const view=reports.views[0]
  const groups=new Map()
  for (const req of [...a,...b]) groups.set(req[0]+' '+req[1],req)
  assert.equal(groups.size,view.rows.length)
  assert.equal(view.rows.length,view.flags.length)
  let count=0,changed=0
  for(const [i,row] of view.rows.entries()){
    const [method,path]=row
    assert.ok(groups.delete(method+' '+path))
    const endpoint=r=>r[0]===method&&r[1]===path
    const l=stats(a.filter(endpoint)),r=stats(b.filter(endpoint))
    const pair=!!(l.n&&r.n)
    const delta=pair?(r.errors*l.n-l.errors*r.n)*100/(l.n*r.n):'—'
    const timeDelta=l.timed&&r.timed?round(r.p95-l.p95):'—'
    assert.deepEqual(row.slice(3,17),[l.n,r.n,l.errors,r.errors,l.rate,r.rate,pair?round(delta):'—',l.timed,r.timed,l.p50,r.p50,l.p95,r.p95,timeDelta])
    const flag=!pair || delta>=opts.errorPoints || timeDelta>=opts.p95Ms
    assert.equal(view.flags[i],flag)
    assert.equal(row[18],i+1)
    if(!pair)changed++
    else if(flag)count++
    if(l.timed<l.n||r.timed<r.n)assert.match(row[17],/耗時缺值/)
    if(pair&&(!l.timed||!r.timed))assert.match(row[17],/無法比較耗時/)
  }
  assert.equal(groups.size,0)
  assert.ok(reports.summary.includes('｜'+count+' 個端點達門檻，'+changed+' 個端點新增或缺少'))
  return reports
}
for(let t=0;t<120;t++){
  const opts={p95Ms:1+random(200),errorPoints:1+random(50)}
  const records=(side)=>Array.from({length:5},(_,j)=>{
    const n=(j===3+side)?0:random(32)+1
    return Array.from({length:n},()=>[
      j===1?'POST':'GET','/customer-path/'+(j===1?0:j),statuses[random(statuses.length)],
      (random(5)===0||j===2)?null:random(3)===0?0:random(850000)/1000
    ])
  }).flat()
  const a=records(0),b=records(1)
  const c=run(a,b,opts,csvText),h=run(a,b,opts,har)
  assert.deepEqual(c.views,h.views)
  assert.equal(c.summary,h.summary)
}
const paths=Array.from({length:15},(_,j)=>['PATCH','/customer-path/'+j,200,0])
const report=run(paths,paths.map(([m,p])=>[m,p,503,300]),{p95Ms:300,errorPoints:100},har)
assert.match(report.summary,/其餘 5 個/)
assert.equal((report.summary.match(/端點 #/g)||[]).length,10)
assert.doesNotMatch(report.summary,/customer-path/)
console.log('Trace endpoint independent review: 120 seeded CSV/HAR case pairs, missing durations, status 0/1xx–5xx, quantiles, thresholds and path-free summaries passed.')
