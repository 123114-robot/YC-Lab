'use strict'
const assert=require('node:assert/strict')
require(require('node:fs').existsSync(__dirname+'/runtime.js')?'./runtime.js':'../runtime.js')
const app=require('./app')
const {historyDemo,localizeTraceHistory}=require('./history')
function locate(texts,args={}){
 const runs=texts.map((text,i)=>{
  const data=new Map(app.run([text,text],args).views[0].rows.map(x=>[x[0]+' '+x[1],x]))
  return {data,col:i===texts.length-1?1:0,name:'private-file-'+i}
 })
 return localizeTraceHistory([...new Set(runs.flatMap(x=>[...x.data.keys()]))],runs,args)
}
const d=historyDemo()
const samples=[d.texts[0],...d.batch.map(x=>x.text),d.texts[1]]
const result=locate(samples)
assert.equal(result.view.title,'回歸定位')
assert.deepEqual(result.view.rows[0],['GET /catalog','末批未達門檻','private-file-2','P95、錯誤率',1,'private-file-2',250,'private-file-2',8,'完整'])
assert.equal(result.view.flags[0],true)
assert.doesNotMatch(result.summary,/private-file|catalog/)
assert.equal(locate(samples,{p95Ms:251,errorPoints:9}).view.flags[0],false)
assert.equal(locate(samples,{p95Ms:250,errorPoints:9}).view.rows[0][3],'P95')
assert.equal(locate(samples,{p95Ms:251,errorPoints:8}).view.rows[0][3],'錯誤率')
const step=(ms,status=200,path='/x')=>'method,path,status,elapsedMs\nGET,'+path+','+status+','+ms
const x=locate([step(10),step(250),step(450),step(450,500),step(100)])
assert.deepEqual(x.view.rows[0].slice(2,9),['private-file-1','P95',3,'private-file-2',440,'private-file-3',100])
const incomplete=locate([step(''),step(1,500),step(2,200,'/new')])
assert.deepEqual(incomplete.view.rows[0].slice(1,7),['末批無請求','private-file-1','錯誤率',1,'—','—'])
assert.equal(incomplete.view.rows[1][1],'基準無請求')
assert.equal(incomplete.view.rows[1][4],0)
const only=locate([step(250),step(100),step(110)])
assert.equal(only.view.rows[0][6],-140)
assert.equal(only.view.rows[0][4],0)
assert.equal(locate([step(10),step(210),step('')]).view.rows[0][1],'末批缺計時')
console.log('Trace history v0.7: intermediate regression with recovery, inclusive gates, missing baseline and timings, first ties, separate worst deltas, and report privacy passed.')
