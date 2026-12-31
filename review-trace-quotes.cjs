'use strict'
require('./runtime.js')
const assert=require('node:assert/strict')
const trace=require('./04-Trace/app.js')
const quotes=require('./01-Reorder/app.js')
const metric=require('./02-Metric/app.js')
const records=v=>v.rows.map(row=>Object.fromEntries(v.headers.map((k,i)=>[k,row[i]])))
let seed=89
const rnd=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n
const csvTrace=rows=>'method,path,status,duration_ms\n'+rows.map(r=>r.join(',')).join('\n')
const pair=(l,r,opts)=>trace.run([csvTrace(l),csvTrace(r)],opts)
const times=(count,errors,ms)=>Array.from({length:count},(_,i)=>['GET','/items',i<errors?503:200,ms])
const exact=pair(times(20,1,1.123),times(20,2,201.123))
assert.deepEqual(exact.views[0].flags,[true])
assert.match(records(exact.views[0])[0].判定,/P95 變慢.*錯誤率上升/)
assert.equal(records(exact.views[0])[0].樣本提醒,'—')
assert.deepEqual(pair(times(20,1,1.123),times(21,2,201.122)).views[0].flags,[false])
const partial=pair([['GET','/users/1?private=abc',200,''],['GET','/users/2',400,250],['POST','/users/1',201,0],['GET','/removed',200,90]],
 [['GET','/users/3',0,260],['GET','/users/4',0,''],['POST','/users/2',201,0],['GET','/added',200,50]],{normalizeIds:1})
const grouped=records(partial.views[0])
assert.equal(grouped.length,4)
assert.equal(grouped[0].路徑,'/users/:id')
assert.equal(grouped[0].實際錯誤,2)
assert.equal(grouped[0].預期計時,1)
assert.equal(grouped[0].實際計時,1)
assert.match(grouped[0].樣本提醒,/缺值.*小樣本/)
assert.equal(grouped[1].預期P95,0)
assert.equal(grouped[1].判定,'未達門檻')
assert.equal(grouped[2].判定,'缺少端點')
assert.equal(grouped[3].判定,'新增端點')
assert.doesNotMatch(partial.summary,/users|private|removed|added/)
assert.ok(!JSON.stringify(partial).includes('private=abc'))
assert.throws(()=>pair(times(1,0,1),times(1,0,2),{p95Ms:0}))
assert.throws(()=>pair(times(1,0,1),times(1,0,2),{errorPoints:101}))
const series=()=>Array.from({length:rnd(45)+1},()=>['GET','/store',[0,200,302,399,400,404,500][rnd(7)],rnd(4)===0?'':rnd(250000)/1000])
const percentile=(rows,n)=>{
 const measured=rows.map(x=>x[3]).filter(x=>x!=='').sort((a,b)=>b-a)
 return measured[Math.floor((100-n)*measured.length/100)]??'—'
}
const errors=rows=>rows.filter(x=>x[2]===0||x[2]>=400).length
for(let i=0;i<300;i++){
 const a=series(),b=series()
 const p95Ms=rnd(90)+1,errorPoints=rnd(90)+1
 const result=pair(a,b,{p95Ms,errorPoints})
 const view=result.views[0],r=records(view)[0]
 assert.deepEqual([r.預期P50,r.預期P95,r.實際P50,r.實際P95],[percentile(a,50),percentile(a,95),percentile(b,50),percentile(b,95)])
 assert.deepEqual([r.預期錯誤,r.實際錯誤],[errors(a),errors(b)])
 const endpointAlert=errors(b)/b.length-errors(a)/a.length+1e-12>=errorPoints/100
 const isSlow=Number.isFinite(r.預期P95)&&Number.isFinite(r.實際P95)&&r.實際P95-r.預期P95+1e-12>=p95Ms
 assert.equal(view.flags[0],endpointAlert||isSlow)
}
const stockHead='sku,stock,reserved,inbound,eta,daily,lead,buffer,pack,moq\n'
const quoteHead='sku,supplier,days,price,freight,pack,moq\n'
const run=(stock,list,extraDays=0)=>quotes.run([stockHead+stock,'',quoteHead+list.join('\n')],{extraDays})
const stock='A,8,3,0,0,5,4,1,10,0'
const offers=['A,Expedited,1,4.90,8.50,12,18','A,Budget,4,1.00,5,20,1','A,Late,6,0.50,0,1,0']
const pricing=records(run(stock,offers).views[0])
assert.equal(pricing[0].供應商,'Expedited')
assert.equal(pricing[0].含運總額,126.1)
assert.equal(pricing[1].到貨前缺口,10)
assert.equal(pricing[2].判定,'晚於計畫')
assert.ok(!run(stock,[offers[2]]).summary.includes('Late'))
assert.equal(records(run('A,80,0,0,0,1,1,0,1,0',offers).views[0])[0].含運總額,0)
assert.throws(()=>run(stock,[offers[0],offers[0].replace('Expedited','expedited')]))
assert.throws(()=>run(stock,['A,S,1,0.001,1,12,0']))
assert.throws(()=>run(stock,['B,S,1,1,0,1,0']))
assert.throws(()=>run('A,0,0,0,0,100000000,3600,1,1,0',['A,S,1,100000000,0,1,0']))
for(let i=0;i<300;i++){
 const free=rnd(50),held=rnd(10),incoming=rnd(30),eta=rnd(18),rate=rnd(30)+1,lead=rnd(14),buffer=rnd(6),extra=rnd(4)
 const days=lead+buffer+extra
 let cumulative=free,worst=0
 const shortage=[]
 for(let t=0;t<=days;t++){
  if(t===eta)cumulative+=incoming
  if(t>0)cumulative-=rate
  worst=Math.max(worst,-cumulative)
  shortage.push(worst)
 }
 const net=Math.max(0,-cumulative-(eta>days?incoming:0))
 const options=Array.from({length:4},(_,k)=>{
  const supplier='Q'+k,d=rnd(22),price=rnd(8000),freight=rnd(2500),pack=rnd(21)+1,moq=rnd(70)
  let qty=0
  while(net>0&&(qty<net||qty<moq))qty+=pack
  const arrival=d+extra
  const risk=arrival<=0?0:shortage[Math.min(days,arrival-1)]
  return {input:['A',supplier,d,(price/100).toFixed(2),(freight/100).toFixed(2),pack,moq].join(','),supplier,arrival,risk,qty,cost:qty?price*qty+freight:0}
 })
 const res=run(['A',free+held,held,incoming,eta,rate,lead,buffer,7,11].join(','),options.map(x=>x.input),extra)
 const report=records(res.views[0])
 for(const row of report){
  const offer=options.find(x=>x.supplier===row.供應商)
  assert.deepEqual([row.計畫天數,row.到貨日,row.到貨前缺口,row.購買件數,Math.round(row.含運總額*100)],[days,offer.arrival,offer.risk,offer.qty,offer.cost])
 }
 const valid=options.filter(x=>x.arrival<=days&&net>0).sort((a,b)=>a.risk-b.risk||a.cost-b.cost||a.arrival-b.arrival)
 assert.deepEqual(report.filter(x=>x.判定==='優先洽詢').map(x=>x.供應商),valid.slice(0,1).map(x=>x.supplier))
}
const sampleA='Legacy,shop,3\nLegacy,shop,1\nLegacy,online,-1\nGone,old,0'
const sampleB='Legacy,shop,2\nLegacy,popup,1\nNew,shop,0'
for(const alias of ['通路','segment','細分','子群組','渠道','channel']){
 const result=metric.run(['群組,'+alias+',金額\n'+sampleA,'Region,segment,Revenue\n'+sampleB])
 const detail=records(result.views[0])
 assert.equal(detail.length,5)
 for(const row of records(result)){
  const pieces=detail.filter(x=>x.群組===row.群組)
  assert.equal(pieces.reduce((n,x)=>n+x.細分差額,0),row.差額)
  if(row.群組==='Legacy'){
   assert.equal(row.狀態,'持平')
   assert.equal(row.覆核,'是')
   assert.equal(pieces[0].組內抵消額,2)
   assert.equal(pieces.find(x=>x.細分==='shop').前期筆數,2)
  }else assert.equal(row.狀態,row.群組==='Gone'?'消失':'新增')
 }
}
assert.equal(metric.run(['segment,value\nA,2','segment,value\nA,3']).views.length,0)
assert.throws(()=>metric.run(['group,segment,value\nA,B,1','group,value\nA,1']))
assert.throws(()=>metric.run(['group,channel,segment,value\nA,B,C,1','group,segment,value\nA,B,1']))
console.log('Independent tests passed: 300 endpoint aggregates, 300 quote scenarios, thresholds, timing gaps, six segment aliases, missing/new groups and reconciliation.')
