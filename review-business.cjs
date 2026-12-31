'use strict'
const assert = require('node:assert/strict')
require('./runtime.js')
const reorder = require('./01-Reorder/app.js')
const kit = require('./05-Kit/app.js')
const asTable = r => r.rows.map(row => Object.fromEntries(r.headers.map((h,i)=>[h,row[i]])))
const head = 'sku,stock,reserved,inbound,eta,daily,lead,buffer,pack,moq\n'
const salesHead = 'sku,date,sales\n'
const inventory = 'X,20,3,7,2,9,5,2,6,10'
const calculate = (history,days=3) => asTable(reorder.run([head+inventory,salesHead+history],{windowDays:days}))[0]
const leap = 'x,2024-03-01,4\nX,2024-02-28,5\nX,2024-02-29,1'
assert.equal(calculate(leap).目標,24)
assert.equal(calculate(leap+'\nX,2024-02-27,10000').採用日需求,3.333)
assert.equal(calculate('X,2024-03-01,0',1).建議採購,0)
assert.throws(()=>calculate(leap.replace('02-29','02-30')),/日期/)
assert.throws(()=>calculate(leap.replace('02-29','02-27')),/02-29/)
assert.throws(()=>calculate(leap+'\nX,2024-03-01,1'),/重複/)
assert.throws(()=>calculate(leap+'\nY,2024-03-01,1'),/料號/)
let seed=409
const next=n=>(seed=(seed*16807)%2147483647)%n
// Daily reconciliation in fractional units. Forecast input intentionally unsorted.
for(let i=0;i<600;i++){
  const free=next(65), held=next(10), inbound=next(80), eta=next(25), lead=next(18),
    extra=next(4), buffer=next(7), pack=next(11)+1, moq=next(90), days=next(15)+1
  const series=Array.from({length:days},()=>next(18))
  const hist=series.map((v,j)=>'X,2024-05-'+String(j+1).padStart(2,'0')+','+v).reverse().join('\n')
  const inventory=['X',free+held,held,inbound,eta,5,lead,buffer,pack,moq].join(',')
  const result=asTable(reorder.run([head+inventory,salesHead+hist],{windowDays:days,extraDays:extra}))[0]
  const total=series.reduce((s,x)=>s+x,0), end=lead+extra+buffer
  let bal=free*days, first='—',peak=0,early=0,post=0,qty=0
  while((free+inbound+qty)*days < total*end || (qty>0&&qty<moq))qty+=pack
  for(let t=0;t<=end;t++){
    if(t===eta)bal+=inbound*days
    if(t)bal-=total
    const gap=Math.ceil(-bal/days)
    if(gap>0&&first==='—')first='D+'+t
    peak=Math.max(peak,gap)
    if(t<lead+extra)early=Math.max(early,gap)
    post=Math.max(post,gap-(t>=lead+extra?qty:0))
  }
  assert.equal(result.建議採購,qty)
  assert.equal(result.首次缺料日,first)
  assert.equal(result.交期前缺口,early)
  assert.equal(result.採購後仍缺,post)
  assert.equal(result.淨缺+result.催交,peak)
}
const bundle=(bom,stock='P,25,0',orders='J,M,3,1')=>kit.run([
  'job,model,units,priority\n'+orders,'model,sku,per\n'+bom,'sku,stock,reserved\n'+stock
])
assert.throws(()=>bundle('M,B,1\nB,C,1\nC,B,1'),/循環/)
assert.throws(()=>bundle('M,P,1\nM,P,2'),/重複/)
assert.throws(()=>bundle('M,C,1\nC,P,1','C,2,0\nP,25,0'),/末階/)
assert.throws(()=>bundle('M,C,10000000\nC,P,10000000','P,5,0','J,M,10000000,1'),/安全/)
const chain=n=>Array.from({length:n},(_,j)=>[j===0?'M':'B'+j,j===n-1?'P':'B'+(j+1),1].join(',')).reverse().join('\n')
assert.equal(asTable(bundle(chain(32)))[0].層數,32)
assert.throws(()=>bundle(chain(33)),/32/)
// Use an independent closed form for nested components shared along three paths.
for(let i=0;i<600;i++){
  const [a,b,c,d,e,f,g,h]=Array.from({length:8},()=>next(5)+1)
  const bom=['M,A,'+a,'M,B,'+b,'M,P,'+c,'A,B,'+d,'B,P,'+e,'A,Q,'+f,'B,Q,'+g,'M,Q,'+h].join('\n')
  const per={P:c+a*d*e+b*e,Q:h+a*f+a*d*g+b*g}
  const available={P:next(1000),Q:next(1000)}
  const stock='P,'+(available.P+7)+',7\nQ,'+(available.Q+3)+',3'
  const jobs='L,M,14,2\nA,M,4,1\nB,M,7,1'
  const rows=asTable(bundle(bom,stock,jobs))
  assert.equal(rows.length,6)
  assert.deepEqual(rows.map(r=>r.工單號),['A','A','B','B','L','L'])
  for(const [job,units] of [['A',4],['B',7],['L',14]]){
    const ready=Math.min(units,Math.floor(available.P/per.P),Math.floor(available.Q/per.Q))
    for(const row of rows.filter(x=>x.工單號===job)){
      const k=row.料號
      assert.equal(row.可做台數,ready)
      assert.equal(row.每台用量,per[k])
      assert.equal(row.層數,3)
      assert.equal(row.分配前可用,available[k])
      assert.equal(row.缺件,Math.max(0,per[k]*units-available[k]))
      available[k]=Math.max(0,available[k]-per[k]*units)
      assert.equal(row.分配後可用,available[k])
    }
  }
}
console.log('Independent review passed: 600 daily forecast simulations, 600 nested BOM/shared allocation simulations, plus boundary cases.')
