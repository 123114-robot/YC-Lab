'use strict'
const assert=require('node:assert/strict')
const path=require('node:path')
const {spawnSync}=require('node:child_process')
require('./runtime.js')
const app=require('./04-Trace/app.js')
const field=(key,stringValue)=>({key,value:{stringValue}})
const epoch=1735689600000000000n
const wrap=spans=>JSON.stringify({resourceSpans:[{scopeSpans:[{spans}]}]})
const make=(kind,idx,ns,code=200)=>{
  const start=epoch+BigInt(idx)
  return {kind,
    traceId:'trace-marker',spanId:'span-marker',name:'private-label',events:[{name:'event-marker'}],
    startTimeUnixNano:String(start),endTimeUnixNano:String(start+BigInt(ns)),
    attributes:[
      field('http.request.method','GET'),
      field('url.full','https://sensitive-user:sensitive-pass@private-host.test/ticket-secret/'+idx+'?session=query-marker#fragment-marker'),
      field('http.request.header.authorization','header-marker'),
      {key:'http.response.status_code',value:{intValue:String(code)}}]}
}
const omitted=/sensitive-|private-|query-marker|fragment-marker|header-marker|trace-marker|span-marker|event-marker/
const c=make('SPAN_KIND_CLIENT',1,1)
const s=make('SPAN_KIND_SERVER',2,2,503)
const other={kind:3,attributes:[field('db.system','redis')]}
const pairs=wrap([other,{kind:1},s,c])
const both=app.run([pairs,pairs])
assert.deepEqual(both.rows.map(x=>x[4]),['/ticket-secret/1','/ticket-secret/2'])
assert.equal(both.counts.expected,2)
assert.doesNotMatch(JSON.stringify(both),omitted)
assert.doesNotMatch(both.summary,/ticket-secret/)
for(const [kind,code,ns] of [['server',503,2],['client',200,1]]){
  const selected=app.run([pairs,pairs],{kind})
  assert.equal(selected.rows.length,1)
  assert.equal(selected.rows[0][5],code)
  assert.equal(selected.rows[0][7],ns/1e6)
}
assert.throws(()=>app.run([pairs,pairs],{kind:'unsupported'}))
assert.throws(()=>app.run([wrap([s]),pairs],{kind:'client'}))
const failed=make(3,3,12)
failed.attributes.pop()
assert.throws(()=>app.run([wrap([failed]),pairs]))
failed.status={code:'STATUS_CODE_ERROR',message:'status-sensitive-marker'}
const err=app.run([wrap([c]),wrap([failed])],{normalizeIds:1})
assert.equal(err.rows[0][6],0)
assert.equal(err.counts.endpointRegressions,1)
assert.doesNotMatch(err.summary,/ticket-secret|sensitive-marker/)
assert.doesNotMatch(JSON.stringify(err),omitted)
for(const bad of [
 {startTimeUnixNano:'-1'},{startTimeUnixNano:'18446744073709551616'},
 {endTimeUnixNano:String(epoch)},{endTimeUnixNano:String(epoch+1000000000000002n)},
 {attributes:[...c.attributes,c.attributes[0]]}
])assert.throws(()=>app.run([wrap([{...c,...bad}]),pairs]))
const hi=18446744073709551615n
const edge=wrap([{...c,startTimeUnixNano:String(hi-1n),endTimeUnixNano:String(hi)}])
assert.equal(app.run([edge,edge]).rows[0][7],0.000001)
let seed=501
const rand=n=>(seed=seed*48271%2147483647)%n
for(let i=0;i<120;i++){
  const method=i%2?3:2
  const left=BigInt(rand(800000000))*1000000n+BigInt(rand(1000000))
  const threshold=1+rand(200)
  const ns=BigInt(threshold)*1000000n+BigInt(i%3-1)
  const [a,b]=[left,left+ns].map(n=>wrap([make(method,1,n)]))
  const unquoted=t=>t.replace(/TimeUnixNano":"(\d+)"/g,'TimeUnixNano":$1')
  const config={slowMs:threshold,p95Ms:threshold}
  const report=app.run([a,b],config)
  assert.equal(report.rows[0][9],Number(ns)/1e6)
  assert.equal(report.counts.slowSteps,i%3===0?0:1)
  assert.equal(report.counts.endpointRegressions,i%3===0?0:1)
  assert.doesNotMatch(report.summary,/ticket-secret/)
  // New runtimes can recover source digits of raw JSON numbers; old ones
  // must reject unsafe numeric epochs rather than manufacture a duration.
  const hasSource=JSON.parse('1',(_,v,ctx)=>!!ctx?.source)
  if(hasSource)assert.deepEqual(app.run([unquoted(a),unquoted(b)],config),report)
  else assert.throws(()=>app.run([unquoted(a),unquoted(b)],config))
  assert.deepEqual(app.run([app.sanitizeInput(a),app.sanitizeInput(b)],config),report)
}
const dir=path.join(__dirname,'04-Trace')
const cli=(code,...args)=>{
  const out=spawnSync(process.execPath,['cli.cjs',...args],{cwd:dir,windowsHide:true,encoding:'utf8',timeout:10000})
  assert.equal(out.status,code,out.stderr||out.stdout)
  assert.equal(out.stderr,'')
  assert.doesNotMatch(out.stdout,/otlp-before|otlp-after|example\.test|fixture|\/cart|\/orders|secret-file|[A-Z]:\\/i)
  return JSON.parse(out.stdout)
}
const before='otlp-before.json',after='otlp-after.json'
assert.equal(cli(0,before,before,'--kind','server').regression,false)
assert.equal(cli(1,before,after,'--kind','server').counts.slowSteps,0)
assert.equal(cli(1,before,after,'--kind','client').counts.slowSteps,1)
assert.equal(cli(1,before,after,'--fail-on','gates').failed,true)
assert.equal(cli(0,before,after,'--fail-on','none').failed,false)
assert.equal(cli(0,after,before,'--fail-on','gates').regression,true)
assert.equal(cli(1,after,before,'--fail-on','all').counts.endpointRegressions,0)
assert.equal(cli(2,before,after,'--p95-ms','0').error,'usage')
assert.equal(cli(2,before,after,'--kind','not-a-kind').error,'usage')
assert.equal(cli(2,before,after,'--normalize-ids','--normalize-ids').error,'usage')
assert.equal(cli(2,before,'secret-file.json','--fail-on','none').error,'actual')
assert.equal(cli(2,'cli.cjs',after,'--fail-on','none').error,'expected')
console.log('Independent OTLP review: 120 precision cases, uint64 edges, filtering, status fallback, path-free reports and 12 CLI exits passed.')
const clientPair={...make(3,1,100n),traceId:'1'.repeat(32),spanId:'2'.repeat(16)}
const serverPair={...clientPair,kind:2,parentSpanId:clientPair.spanId,spanId:'3'.repeat(16)}
const mixed=[clientPair,serverPair,{kind:3,attributes:[field('url.full','redis://test')]}]
const pairedRows=(rows,k='paired')=>app.sanitizeInput(wrap(rows),k).split('\n').length-1
assert.equal(pairedRows(mixed),1)
assert.equal(pairedRows(mixed,'both'),2)
assert.equal(pairedRows([...mixed,serverPair]),3)
assert.equal(pairedRows([clientPair,{...serverPair,traceId:'4'.repeat(32)}]),2)
assert.equal(pairedRows([clientPair,{...serverPair,parentSpanId:'0'.repeat(16)}]),2)
console.log('OTLP pairing and mixed spans passed')
const bulkPairs=Array.from({length:600},(_,i)=>{
 const id=(i+1).toString(16).padStart(16,'0')
 return [{...clientPair,spanId:id},{...serverPair,spanId:(1000+i).toString(16).padStart(16,'0'),parentSpanId:id}]
}).flat().reverse()
assert.equal(pairedRows(bulkPairs),600)
assert.throws(()=>pairedRows([...bulkPairs,clientPair]),/1200/)
console.log('OTLP 1200 reverse-order spans -> 600 clients, 1201 rejected')
