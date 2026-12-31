'use strict'
const assert=require('node:assert/strict')
require('./runtime.js')
const order=require('./01-Reorder/app.js'),kit=require('./05-Kit/app.js')
const dictionary=view=>view.rows.map(row=>Object.fromEntries(view.headers.map((k,i)=>[k,row[i]])))
const read=(r,k)=>dictionary(r.views.find(x=>x.title===k))
const inventory='sku,stock,reserved,inbound,eta,daily,lead,buffer,pack,moq\nA,10,10,0,0,1,1,2,1,0'
const quote='sku,supplier,days,price,freight,pack,moq'
function fee(f,budget,expense=0.05){
 const data=f===null?quote+'\nA,V,1,0.10,0.10,2,5':quote+',order_fee\nA,V,1,0.10,0.10,2,5,'+f
 return read(order.run([inventory,'',data],{budget,orderFee:expense}),'預算採購單')[0]
}
for(const x of [null,'','0.05']){
 assert.equal(fee(x,0.75).列入金額,0.75)
 assert.equal(fee(x,0.74).列入金額,0)
}
assert.equal(fee('0',0.70).列入金額,0.70)
assert.equal(fee('0.01',0.71).列入金額,0.71)
assert.throws(()=>fee('-0.01',0.75))
assert.throws(()=>fee('0.001',0.75))
assert.throws(()=>fee(null,0.75,-1))
assert.throws(()=>fee(null,-0.1))
const cheapest=order.run([inventory,'',quote+',fee\nA,H,1,0,0,1,0,0.99\nA,L,2,0.20,0.05,1,0,0.05\nA,LATE,4,0,0,1,0,0'],{budget:0.70})
assert.equal(read(cheapest,'預算採購單')[0].候選供應商,'L')
assert.equal(read(cheapest,'供應商比較')[0].供應商,'H')
const k=(stock,bp,price='0.01',jobs='J,A,1,1',per=1)=> kit.run(['job,model,units,priority\n'+jobs,'model,sku,per\nA,P,'+per,
 'sku,stock,reserved,warehouse\n'+stock,'primary,alternate\nP,S','sku,lossbp,price\nP,'+bp+','+price])
const boundary='P,10000,10000,N\nP,8000,1,S\nS,2001,0,F'
assert.equal(dictionary(k(boundary,9999))[0].可做台數,1)
assert.equal(dictionary(k(boundary,9999))[0].需求件數,10000)
assert.equal(dictionary(k(boundary.replace('2001','2000'),9999))[0].可做台數,0)
assert.equal(read(k(boundary.replace('2001','2000'),9999,''),'缺料成本')[0].估價狀態,'待詢價')
assert.equal(read(k(boundary.replace('2001','2000'),9999,'0'),'缺料成本')[0].補料小計,0)
assert.throws(()=>k(boundary.replace('10000,N','10001,N'),0))
assert.throws(()=>k(boundary,10000))
assert.throws(()=>k(boundary,-1))
assert.throws(()=>k(boundary,1,'0.005'))
assert.throws(()=>k(boundary,0,'1','J,A,1,1',0))
let seed=118
const next=n=>((seed=Math.imul(seed,1664525)+1013904223>>>0)%n)
for(let trial=0;trial<300;trial++){
 const lots=['P','S'].flatMap(s=>['W1','W2','W3'].map(w=>{const n=next(40);return [s,n,next(n+1),w]}))
 const bp=next(10000),per=next(7)+1,units=[next(8)+1,next(8)+1,next(8)+1]
 const result=k(lots.map(row=>row.join(',')).join('\n'),bp,'0.03',units.map((n,i)=>'J'+i+',A,'+n+','+i).join('\n'),per)
 const ledger=read(result,'分倉鎖料')
 let shortages=0
 for(const [i,row] of dictionary(result).entries()){
  const expected=n=>Math.ceil(n*per*10000/(10000-bp))
  let need=expected(units[i])
  const free=lots.reduce((s,l)=>s+l[1]-l[2],0)
  let ready=0
  while(ready<units[i]&&expected(ready+1)<=free)ready++
  assert.equal(row.可做台數,ready)
  for(const l of lots){
   const take=Math.min(need,l[1]-l[2])
   const found=ledger.find(x=>x.工單號===row.工單號&&x.實際料號===l[0]&&x.倉庫===l[3])
   assert.equal(found?.鎖料件數??0,take)
   l[1]-=take
   need-=take
  }
  assert.equal(row.缺件,need)
  shortages+=need
 }
 assert.equal(read(result,'缺料成本')[0]?.補料小計??0,shortages*3/100)
}
console.log('Independent planning checks: fee fallbacks, budget cents, reserved stock, 99.99% loss, unpriced inventory, 300 randomized warehouse and loss ledgers passed.')
