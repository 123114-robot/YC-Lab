const assert=require('node:assert/strict')
require('../runtime')
const app=require('./app')
const row=(s,h='',options={})=>{
 const out=app.run(['sku,stock,reserved,inbound,eta,daily,lead,buffer,pack,moq\n'+s,h?'sku,date,sales\n'+h:''],options)
 return Object.fromEntries(out.headers.map((k,i)=>[k,out.rows[0][i]]))
}
const case1='A,5,0,0,0,2,2,1,2,0'
const hist='a,2024-02-29,4\nA,2024-03-01,5\nA,2024-02-28,1\nA,2024-02-27,200'
const mean=row(case1,hist,{windowDays:3})
assert.equal(mean.採用日需求,3.333)
assert.equal(mean.目標,10)
assert.equal(mean.手填採購,2)
assert.equal(mean.建議採購,6)
assert.equal(mean.採購變化,4)
assert.equal(row(case1).來源,'手填')
assert.equal(row(case1,'A,2025-01-01,0',{windowDays:1}).建議採購,0)
for(const h of ['A,2025-02-29,1','A,2025-01-01,','A,,2','A,2025-01-01,-1','A,2025-01-01,1.2','A,2025-01-01,1\na,2025-01-01,1','B,2025-01-01,1'])assert.throws(()=>row(case1,h,{windowDays:1}))
assert.throws(()=>row(case1,'A,2025-01-01,2\nA,2025-01-03,3',{windowDays:2}),/2025-01-02/)
assert.equal(row('A,0,0,3,20,1,1,5,10,0').採購後仍缺,0)
console.log('Reorder: rolling mean, rounding, leap day, missing dates, duplicate dates, invalid quantities, manual fallback and residual risk passed.')
const supplierHead='sku,supplier,days,price,freight,pack,moq\n'
const source=app.inputs[0].sample
const quotes=s=>app.run([source,'',supplierHead+s]).views[0].rows
assert.deepEqual(quotes('A12,X,5,3.2,0,12,12\nA12,Y,3,4,15,10,20').find(r=>r[2]==='優先洽詢'),['A12','Y','優先洽詢',7,3,0,30,4,15,135,4])
assert.equal(quotes('A12,X,8,1,0,12,12')[0][2],'晚於計畫')
assert.equal(quotes('A12,X,1,0.01,0.33,7,40')[0][9],0.75)
assert.equal(quotes('FAN-24,X,1,1,20,10,10')[0][9],0)
for(const text of ['A12,A,3,0.333,1,12,0','Y,B,2,3,1,12,0','A12,A,3,4,1,0,0','A12,A,3,4,1,12,0\na12,a,3,3,0,12,0'])assert.throws(()=>quotes(text))
console.log('Supplier comparison: delivery risk, MOQ, currency, invalid and late bids passed.')
const demo=app.inputs.map(x=>x.sample)
const picked=options=>app.run(demo,options).views[1].rows.filter(r=>r[1]==='列入預算')
assert.equal(picked({budget:0}).length,0)
assert.equal(picked({budget:134.19}).length,1)
assert.equal(picked({budget:134.20}).length,2)
assert.equal(picked({budget:-1})[1][2],'南廠')
for(const budget of [-2,0.001,1e12])assert.throws(()=>picked({budget}))
assert.throws(()=>picked({orderFee:-1}))
const minimal='sku,stock,reserved,inbound,eta,daily,lead,buffer,pack,moq\n'
const one=app.run([minimal+'A,0,0,0,0,2,1,0,1,0\nB,0,0,0,0,1,2,0,2,0\nC,0,0,0,0,1,2,0,2,0','',
 supplierHead+'A,S,1,0.01,0.30,2,5\nB,L,3,2,0,1,1'],{budget:0.43,orderFee:0.07}).views[1].rows
assert.deepEqual(one.map(r=>r[1]),['列入預算','全部逾期','尚無報價'])
assert.equal(one[0][14],0.43)
let seed=512
const random=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n
for(let i=0;i<250;i++){
 const stock=[],offers=[],limit=random(9000)
 let costs=[[]]
 for(let sku=0;sku<4;sku++){
  const qty=1+random(15),valid=[0]
  stock.push([sku,0,0,0,0,qty,1,0,1,0].join(','))
  for(let j=0;j<2;j++){
   const day=random(3),price=1+random(300),fee=random(300),pack=1+random(5),moq=random(20),freight=random(100)
   offers.push([sku,j,day,price/100,freight/100,pack,moq,fee/100].join(','))
   let q=0
   while(q<qty||q<moq)q+=pack
   if(day<=1)valid.push(q*price+fee+freight)
  }
  costs=costs.flatMap(a=>valid.map(v=>[...a,v]))
 }
 const combos=costs.map(c=>[c.filter(Boolean).length,c.reduce((s,n)=>s+n,0)]).filter(c=>c[1]<=limit).sort((a,b)=>b[0]-a[0]||a[1]-b[1])
 const out=app.run([minimal+stock.join('\n'),'',supplierHead.trim()+',fee\n'+offers.join('\n')],{budget:limit/100})
 const plan=out.views[1].rows.filter(r=>r[1]==='列入預算')
 assert.deepEqual([plan.length,plan.reduce((s,r)=>s+Math.round(r[14]*100),0)],combos[0])
}
console.log('Reorder v0.5: exact budget boundaries, per-order fees, missing and late bids, 250 exhaustive purchase comparisons passed.')
const gaps=budget=>app.run(demo,{budget}).views[2].rows
assert.deepEqual(gaps(-1)[0],['A12',4,2,'南廠',5,'洽詢改單','東廠',3,30,0,18.8,0])
assert.equal(gaps(134.20).find(r=>r[0]==='A12')[11],18.8)
assert.equal(gaps(-1).find(r=>r[0]==='USB-C')[5],'催交在途')
for(let i=0;i<200;i++){
 const start=random(50),incoming=random(60),eta=random(15),rate=1+random(20),lead=random(8),buffer=random(6)
 const t=random(15),pack=random(12)+1,cap=random(200)
 const actual=app.run([minimal+['A',start,0,incoming,eta,rate,lead,buffer,1,0].join(','),'',supplierHead+['A','Vendor',t,1,0,pack,0].join(',')],{budget:cap})
 const chosen=actual.views[1].rows[0]?.[13]||0
 let balance=start,peak=0,first=0
 for(let d=0;d<=lead+buffer;d++){
  if(d===eta)balance+=incoming
  if(d===t)balance+=chosen
  if(d>0)balance-=rate
  peak=Math.max(peak,-balance)
  if(!first&&balance<0)first=d
 }
 const risk=actual.views[2].rows[0]
 if(peak)assert.deepEqual(risk.slice(1,3),[first,peak])
 else assert.equal(risk,undefined)
}
console.log('Reorder v0.6: gap-remedy costs, unfunded quotes and 200 daily post-budget shortage oracles passed.')
const joint=budget=>app.run([minimal+'A,0,0,0,0,1,5,0,1,0\nB,0,0,0,0,1,5,0,1,0','',
 supplierHead+['A,Slow,5,1,0,1,0','A,Fast,1,2,0,1,0','B,Slow,5,1,0,1,0','B,Fast,1,2,0,1,0','B,Mid,3,1,2,1,0'].join('\n')],{budget})
assert.deepEqual(joint(15).views[3].rows.map(r=>[r[1],r[6],r[9],r[10],r[11]]),[['A','Fast',5,0,0],['B','Slow',0,4,0]])
assert.deepEqual(joint(17).views[3].rows.map(r=>r[6]),['Fast','Mid'])
assert.deepEqual(joint(20).views[3].rows.map(r=>r[10]),[0,0])
for(let i=0;i<150;i++){
 const cap=random(2500),result=joint(cap/100)
 let spend=result.views[1].rows.reduce((s,r)=>s+Math.round(r[14]*100),0)
 for(const r of result.views[3].rows){
  spend+=Math.round(r[9]*100)
  assert.ok(spend<=cap)
  assert.equal(Math.round(r[11]*100),cap-spend)
  assert.ok(r[10]<=r[3])
 }
}
console.log('Reorder v0.7: shared budget, fallback vendor and 150 balance ledgers passed.')
