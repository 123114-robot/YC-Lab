'use strict'
require('./runtime.js')
const assert=require('node:assert/strict')
const app=require('./02-Metric/app.js')
const {correlations,cases,saveCases,restoreCases,weekly}=require('./02-Metric/dashboard.js')
const corr=rows=>correlations('metric,period,value\n'+rows.map(r=>r.join(',')).join('\n'))
let seed=8741
const rnd=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n
for(let t=0;t<150;t++){
 const count=rnd(15)+4
 const series=Array.from({length:4},()=>Array.from({length:count},()=>rnd(8)?rnd(51)-25:null))
 const rows=series.flatMap((vs,i)=>vs.map((v,j)=>['M'+i,'T'+j,v]).filter(r=>r[1]==='T0'||r[2]!==null||rnd(2)))
 const result=corr(rows.reverse())
 assert.equal(result.rows.length,6)
 let last=Infinity
 for(const [a,b,coef,observed,excluded] of result.rows){
  const left=series[Number(a.slice(1))],right=series[Number(b.slice(1))]
  const present=new Set(rows.filter(r=>r[0]===a||r[0]===b).map(r=>r[1]))
  const samples=left.map((x,i)=>[x,right[i]]).filter(([x,y])=>x!==null&&y!==null)
  const n=samples.length
  assert.equal(observed,n)
  assert.equal(excluded,present.size-n)
  let sx=0,sy=0,sxx=0,syy=0,sxy=0
  for(const [x,y] of samples){
   sx+=x;sy+=y;sxx+=x*x;syy+=y*y;sxy+=x*y
  }
  const den=Math.sqrt((n*sxx-sx*sx)*(n*syy-sy*sy))
  if(n<3||den===0)assert.equal(coef,'—')
  else assert.ok(Math.abs((n*sxy-sx*sy)/den-coef)<0.000000501)
  const strength=coef==='—'?-1:Math.abs(coef)
  assert.ok(last>=strength);last=strength
 }
}
const large=corr([0,1,2,3].flatMap(i=>[['alpha',i,999999999990+i],['beta',i,-2*i],['gamma',i,3]]))
assert.equal(large.rows[0][2],-1)
assert.equal(large.rows[1][2],'—')
assert.equal(corr([['A','x',0],['B','y',1]]).rows[0][3],0)
assert.throws(()=>corr(Array.from({length:31},(_,i)=>['M'+i,i,i])))
assert.throws(()=>corr([['A','x',1],['A','x',''],['B','x',1]]))
const list=(current,changed=false)=>['group,value',...Array.from({length:22},(_,i)=>'group'+i+','+(current?100+i+Number(changed&&i===0):0))].join('\n')
const r=app.run([list(false),list(true)])
r.confirmed=true
const tracker=cases(r)
assert.equal(tracker.length,22)
tracker.forEach((v,i)=>{v.status=['待覆核','調查中','已確認','已排除'][i%4];v.note='private-note-'+i})
const text=saveCases(tracker),restored=restoreCases(cases(r).reverse(),text)
assert.equal(restored.matched,22)
assert.equal(restored.ignored,0)
assert.deepEqual(restored.next.reverse(),tracker)
const altered=restoreCases(cases(app.run([list(false),list(true,true)])),text)
assert.ok(altered.ignored>=1)
assert.equal(altered.next.find(x=>x.name==='group0').note,'')
const summary=weekly(r,restored.next,'2026-12-30',large)
assert.match(summary,/待覆核 6.*調查中 6.*已確認 5.*已排除 5/)
assert.match(summary,/另有 2 組尚待處理/)
assert.match(summary,/含部分範例/)
assert.match(summary,/r=-1/)
assert.doesNotMatch(summary,/private-note/)
assert.equal(summary.split('\n').filter(s=>s.startsWith('• ')).length,10)
for(const mutation of [a=>a.push(a[0]),a=>a[0].note='n'.repeat(301),a=>a[0].status='invalid',a=>a[0].basis=null]){
 const invalid=JSON.parse(text)
 mutation(invalid.items)
 assert.throws(()=>restoreCases(cases(r),JSON.stringify(invalid)))
}
console.log('Metric v0.8 review: 900 independently computed sparse pairs, extreme offset, constant and missing values, review roundtrip and weekly report checks passed.')
const segmentCases=part=>cases(app.run(['group,segment,value\nG,'+part+',1','group,segment,value\nG,'+part+',100']))
const changed=segmentCases('A')
changed[0].status='已確認'
assert.equal(restoreCases(segmentCases('B'),saveCases(changed)).matched,0)
console.log('Status rejected for equal totals and changed segment identity')
