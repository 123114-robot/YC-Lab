'use strict'
require('./runtime')
const assert=require('node:assert/strict')
const reorder=require('./01-Reorder/app')
const kit=require('./05-Kit/app')
let seed=202701
const draw=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n)
const get=(r,name)=>r.views.find(v=>v.title===name)
const cents=n=>Math.round(n*100)
const header='sku,stock,reserved,inbound,eta,daily,lead,buffer,pack,moq'
const offers='sku,supplier,days,price,freight,pack,moq,fee'
const fixed=(budget)=>reorder.run([[header,...['X','Y'].map(k=>k+',0,0,0,0,1,4,0,1,0')].join('\n'),'',
 [offers,...['X','Y'].flatMap(k=>[k+',Slow,4,1,0,1,0,0',k+',Fast,1,1,0,1,0,0.25'])].join('\n')],{budget})
for(const [budget,expected] of [[8.24,0],[8.25,1],[8.49,1],[8.5,2],[-1,2]]){
 const result=get(fixed(budget),'共用餘額改單').rows
 assert.equal(result.filter(row=>row[6]==='Fast').length,expected)
 assert.equal(result.reduce((s,r)=>s+cents(r[9]),0),expected*25)
}
for(let t=0;t<200;t++){
 const catalog=[],lines=[header],quotes=[offers]
 for(let i=0;i<6;i++){
  const sku='S'+i,free=draw(5),daily=draw(3)+2,lead=draw(5)+4,net=daily*lead-free
  lines.push([sku,free,0,0,0,daily,lead,0,1,0].join(','))
  const bids=Array.from({length:4},(_,j)=>{
   const arrival=draw(lead+2),fee=draw(100),price=draw(80)+1,f='V'+j
   quotes.push([sku,f,arrival,price/100,0,1,0,fee/100].join(','))
   let bal=free,peak=0
   for(let d=0;d<=lead;d++){
    if(d===arrival)bal+=net
    if(d>0)bal-=daily
    peak=Math.max(peak,-bal)
   }
   return {arrival,f,cost:fee+net*price,peak}
  })
  catalog.push({sku,bids:bids.filter(b=>b.arrival<=lead),net})
 }
 const budget=draw(5000),out=reorder.run([lines.join('\n'),'',quotes.join('\n')],{budget:budget/100})
 const plan=get(out,'預算採購單').rows,combined=get(out,'共用餘額改單').rows
 let remaining=budget-plan.reduce((s,r)=>s+cents(r[14]),0)
 assert.ok(remaining>=0)
 assert.equal(combined.length,new Set(combined.map(x=>x[1])).size)
 for(const [i,row] of combined.entries()){
  const original=plan.find(p=>p[0]===row[1])
  const {bids,net}=catalog.find(x=>x.sku===row[1])
  const current=cents(original[14])
  const selected=original[13]?bids.find(b=>b.f===original[2]):null
  const gap=selected?selected.peak:net
  const better=bids.filter(b=>b.cost<=current+remaining&&b.peak<gap).sort((a,b)=>a.peak-b.peak||a.cost-b.cost||a.arrival-b.arrival)[0]||selected
  const delta=(better?.cost??0)-current
  remaining-=delta
  assert.ok(remaining>=0)
  assert.deepEqual([row[0],row[3],row[6],cents(row[9]),row[10],cents(row[11])],[i+1,gap,better?.f??'—',delta,better?.peak??net,remaining])
 }
}
for(let i=0;i<200;i++){
 const count=i===0?35:draw(8)+2
 const jobs=Array.from({length:count},(_,i)=>['J'+i,'P',draw(9)+5,i])
 const parts=['A','B','C']
 const per=[2,3,1],bp=[draw(300),draw(500),0],prices=[17,undefined,39]
 const free=parts.map(()=>i===0?0:draw(35))
 const lines=parts.map((p,j)=>[p,free[j]+1,1].join(','))
 const out=kit.run([['job,model,units,priority',...jobs.map(x=>x.join(','))].join('\n'),
 'model,sku,per\nP,A,2\nP,B,3\nP,C,1','sku,stock,reserved\n'+lines.join('\n'),'',
 ['sku,lossbp,price',...parts.map((p,j)=>[p,bp[j],prices[j]==null?'':prices[j]/100].join(','))].join('\n')])
 const merger=get(out,'瓶頸合併請購')
 const totals=parts.map(()=>({qty:0,count:0,tied:0,full:0}))
 let gain=0
 const need=(j,n)=>Math.ceil(n*per[j]*10000/(10000-bp[j]))
 for(const [, ,units] of jobs){
  const capacity=parts.map((_,j)=>{let n=0;while(n<units&&need(j,n+1)<=free[j])n++;return n})
  const ready=Math.min(...capacity)
  const target=Math.min(units,...capacity.filter(n=>n>ready))
  gain+=target-ready
  for(const [j,a] of totals.entries()){
   const add=Math.max(0,need(j,target)-free[j])
   if(add){a.qty+=add;a.count++;if(capacity.filter(n=>n===ready).length>1)a.tied++}
   a.full+=Math.max(0,need(j,units)-free[j])
   free[j]=Math.max(0,free[j]-need(j,units))
  }
 }
 assert.equal(merger?.rows.length||0,totals.filter(x=>x.qty>0).length)
 for(const row of merger?.rows||[]){
  const j=parts.indexOf(row[0]),a=totals[j]
  assert.deepEqual([row[2],row[3],row[5],row[6],row[7],row[8]],[a.count,a.qty,prices[j]==null?'待詢價':prices[j]*a.qty/100,a.full,a.full-a.qty,a.tied])
 }
 if(merger)assert.ok(merger.note.includes('可多做 '+gain+' 台'))
}
console.log('Independent v0.7: 5 shared-budget boundaries, 200 independent combined offer ledgers and 200 co-bottleneck merged request checks passed.')
