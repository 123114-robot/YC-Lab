'use strict'
require('./runtime.js')
const assert=require('node:assert/strict')
const app=require('./02-Metric/app')
const exec=(a,b,h,opts={})=>app.run([a,b,'group,period,value\n'+h],{seasonal:true,...opts})
const byName=r=>{
 const v=r.views.find(x=>x.title==='同月比較')
 return new Map(v.rows.map((row,i)=>{
  assert.equal(row.at(-1)==='是',v.flags[i])
  return [row[0],Object.fromEntries(row.map((x,j)=>[v.headers[j],x]))]
 }))
}
const history=['A','B','C','D'].flatMap(k=>[2020,2021,2023,2024].flatMap((year,i)=>[
  [k,year+'-07',k==='B'?0:i+10],[k,year+'-07',k==='B'?0:-10],[k,year+'-08',9999]
].map(row=>row.join(',')))).join('\n')
const before='group,segment,value\nA,web,10\nA,shop,7\nB,shop,0\nC,store,1'
const now='group,segment,month,value\nA,web,2025-07,20\nA,shop,2025-07,3\nA,shop,2025-07,1\nB,shop,2025-07,0\nD,mail,2025-07,-10\nE,shop,2025-07,1'
const combo=byName(exec(before,now,history))
assert.equal(combo.get('A').同月中位數,1.5)
assert.equal(combo.get('A').同月差額,22.5)
assert.equal(combo.get('A').歷史年度,'2020、2021、2023、2024')
assert.match(combo.get('A').兩期主要細分變動,/web.*\+10.*76\.92%.*shop.*-3.*23\.08%/)
assert.equal(combo.get('B').本期,0)
assert.equal(combo.get('B').同月判定,'未達門檻')
assert.equal(combo.get('C').同月判定,'本期缺席')
assert.equal(combo.get('C').同月差額,'—')
assert.equal(combo.get('D').同月判定,'同月偏低')
assert.equal(combo.get('E').同月判定,'不足三年')
assert.equal(combo.get('E').同月年數,0)
assert.throws(()=>exec(before,now,history+'\nA,2025-07,1'))
assert.throws(()=>exec(before,now,history+'\nA,2025-08,1'))
assert.throws(()=>exec(before,now.replace('2025-07','2025-08'),history))
let seed=7733
const pick=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n
for(let trial=0;trial<300;trial++){
 const month=String(pick(12)+1).padStart(2,'0')
 const periods=1+pick(12)
 const amounts=Array.from({length:periods},()=>pick(2001)-1000)
 const rows=amounts.flatMap((n,i)=>[
   'Z,'+(2010+i)+'-'+month+','+(n-100)/100,
   'Z,'+(2010+i)+'-'+month+',1',
   'Z,'+(2010+i)+'-'+(month==='01'?'10':'01')+',999999',
   'Other,'+(2010+i)+'-'+month+',123456'
 ])
 const current=pick(2001)-1000,pct=pick(80),delta=pick(250)
 const out=byName(exec('group,value\nZ,0','群組,數值,月份\nZ,'+current/100+',2025-'+month,rows.reverse().join('\n'),{minDelta:delta/100,minPct:pct})).get('Z')
 assert.equal(out.同月年數,periods)
 if(periods<3){
  assert.equal(out.同月中位數,'—')
  assert.equal(out.覆核,'否')
  continue
 }
 amounts.sort((a,b)=>a-b)
 const mid2=amounts[Math.floor((periods-1)/2)]+amounts[Math.floor(periods/2)]
 const d=2*current-mid2
 assert.equal(out.同月中位數,mid2/200)
 assert.equal(out.同月差額,d/200)
 const flagged=d!==0&&Math.abs(d)>=delta*2&&Math.abs(d)*100>=pct*Math.abs(mid2)
 assert.equal(out.覆核,flagged?'是':'否')
}
console.log('Metric v0.7 review: 300 independent same-month median/threshold checks, repeated periods, segment drivers, missing groups, zero, invalid periods passed.')
