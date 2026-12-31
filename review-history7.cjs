'use strict'
require('./runtime.js')
const assert=require('node:assert/strict')
const trace=require('./04-Trace/app')
const {localizeTraceHistory}=require('./04-Trace/history')
const endpoint='GET /private-path'
const raw=xs=>['method,path,status,elapsedMs',...xs.map(([status,ms])=>'GET,/private-path?token=private-token,'+status+','+(ms??''))].join('\n')
function locate(series,args) {
 const data=(x,y)=>new Map(trace.run([raw(x),raw(y)]).views[0].rows.map(row=>[row[0]+' '+row[1],row]))
 const ends=data(series[0],series.at(-1))
 const runs=series.map((xs,i)=>({name:'private-file'+i,col:i===series.length-1?1:0,data:i===0||i===series.length-1?ends:data(xs,xs)}))
 const result=localizeTraceHistory([endpoint],runs,args)
 assert.doesNotMatch(result.summary,/private-file|private-token|private-path/)
 return result
}
function metrics(xs){
 const all=xs.map(x=>x[1]).filter(x=>x!==null)
 const p95=all.length?Math.min(...all.filter(val=>all.filter(v=>v<=val).length*100>=95*all.length)):null
 const errors=xs.filter(([s])=>!(s>=100&&s<400)).length
 return {p95,errors,n:xs.length}
}
let seed=72431
const rand=n=>(seed=(seed*48271)%2147483647)%n
for(let test=0;test<150;test++){
 const sample=()=>Array.from({length:rand(33)+1},()=>[[0,100,200,204,301,400,500,503][rand(8)],rand(6)===0?null:rand(500000)/1000])
 const base=sample(),series=[base,sample(),sample(),sample(),base]
 const {view,summary}=locate(series,{p95Ms:85,errorPoints:8})
 const [row]=view.rows,stats=series.map(metrics)
 const b=stats[0],later=stats.slice(1)
 const hits=later.map(x=>[x.p95!==null&&b.p95!==null&&Math.round((x.p95-b.p95)*1000)>=85000,
   (x.errors*b.n-b.errors*x.n)*100>=8*b.n*x.n])
 const first=hits.findIndex(([time,errors])=>time||errors)
 const count=hits.filter(([time,errors])=>time||errors).length
 assert.equal(row[1],b.p95===null?'末批缺計時':'末批未達門檻')
 assert.equal(row[2],first===-1?'—':'private-file'+(first+1))
 assert.equal(row[4],count)
 const worst=b.p95===null?'—':Math.max(...later.filter(x=>x.p95!==null).map(x=>Math.round((x.p95-b.p95)*1000)/1000))
 assert.equal(row[6],worst)
 const points=Math.max(...later.map(x=>100*(x.errors/x.n-b.errors/b.n)))
 assert.ok(Math.abs(row[8]-points)<0.00000051)
 assert.ok(summary.includes('4 批對照同一預期基準，'+Number(count>0)+' 個端點曾達門檻'))
 if(count){
   assert.equal(view.flags[0],true)
   assert.ok(summary.includes('第 '+(first+1)+' 個對照批次'))
   assert.equal(row[3],['P95','錯誤率'].filter((_,k)=>hits[first][k]).join('、'))
 }
}
const series=(errors,ms)=>Array.from({length:20},(_,i)=>[i<errors?503:200,i===19?99999:ms])
const baseline=series(0,100)
const check=locate([baseline,series(1,300),series(0,300),series(2,299),baseline],{p95Ms:200,errorPoints:5})
assert.deepEqual(check.view.rows[0].slice(1,9),['末批未達門檻','private-file1','P95、錯誤率',3,'private-file1',200,'private-file3',10])
const missing=locate([baseline,[[0,null]],[[200,null]]],{})
assert.equal(missing.view.rows[0][1],'末批缺計時')
assert.equal(missing.view.rows[0][3],'錯誤率')
assert.equal(missing.view.rows[0][6],'—')
console.log('Trace history review: 150 seeded recoveries and independent percentile, missing timing, exact gate, first tie and privacy checks passed.')
