'use strict'
const assert=require('node:assert/strict')
require('./runtime.js')
const app=require('./04-Trace/app')
const archive=require('./04-Trace/history').historyArchive(app,Papa)
let seed=8134
const rand=n=>(seed=seed*48271%2147483647)%n
function sample(){
 const rows=Array.from({length:1+rand(15)},()=>[
   ['GET','PATCH','POST'][rand(3)],
   'https://private-host.invalid/private-client-'+rand(3)+'/'+rand(1000)+'?sensitive-query=x#hidden-fragment',
   [0,201,204,403,503][rand(5)],rand(5)===0?'':rand(1000000)/1000
 ])
 return Papa.unparse([['method','url','status','elapsedMs'],...rows])
}
const evidence=r=>[
 r.counts,r.flags,r.stats,r.summary,r.rows.map(row=>row.filter((_,i)=>i!==4)),
 r.views[0].rows.map(row=>row.filter((_,i)=>i!==1)),r.views[0].flags,r.pairAudit
]
for(let i=0;i<100;i++){
 const options={normalizeIds:i%2,slowMs:1+rand(300),p95Ms:1+rand(300),errorPoints:1+rand(50)}
 const runs=[sample(),sample(),sample()]
 const payload=archive.write(runs,['基準','v2','latest'],options)
 assert.doesNotMatch(payload,/private|sensitive|hidden|invalid/)
 const decoded=archive.read(payload)
 assert.deepEqual(decoded.options,options)
 for(const [a,b] of [[0,1],[0,2],[1,2]]){
  const x=app.run([runs[a],runs[b]],options)
  const y=app.run([decoded.runs[a].text,decoded.runs[b].text],decoded.options)
  assert.deepEqual(evidence(y),evidence(x))
 }
}
const har=JSON.stringify({log:{entries:[{time:1.012345,request:{url:'https://private-host.invalid/secret-route?a=private-marker',method:'POST',headers:[{name:'Authorization',value:'secret-token'}],postData:{text:'private-body'}},response:{status:401,content:{text:'secret-response'}}}]}})
const data=archive.write([har,har],['v1','v2'])
assert.doesNotMatch(data,/secret|private|invalid|Authorization/)
const broken=[
 d=>d.version='0.1',d=>d.runs.pop(),d=>d.runs.push(...d.runs,...d.runs,...d.runs,...d.runs,...d.runs,...d.runs),
 d=>d.runs[0].name='v2',d=>d.runs[0].name='vip@private.invalid',d=>d.runs[0].name='',
 d=>d.runs[0].text=d.runs[0].text.replace('endpoint-E1','endpoint-E0'),
 d=>d.runs[0].text=d.runs[0].text.replace('endpoint-E1','private'),
 d=>d.runs[0].text=d.runs[0].text.replace('endpoint-E1','endpoint-E1?private'),
 d=>d.runs[0].text=d.runs[0].text.replace('401','799'),
 d=>d.options.slowMs=-1,d=>d.options.normalizeIds=2,d=>d.options.errorPoints=101
]
for(const alter of broken){
 const x=JSON.parse(data);alter(x)
 assert.throws(()=>archive.read(JSON.stringify(x)))
}
assert.throws(()=>archive.read('{"runs":[{'))
assert.throws(()=>archive.read(' '.repeat(2097153)))
console.log('Trace archive review: 300 version comparisons, HAR minimization, 15 malformed and oversized input checks passed.')
for(const invalid of [null,'bad',{},[],{...JSON.parse(data).options,p95Ms:true}]){
 const doc=JSON.parse(data);doc.options=invalid
 assert.throws(()=>archive.read(JSON.stringify(doc)))
}
console.log('Five invalid settings objects rejected')
