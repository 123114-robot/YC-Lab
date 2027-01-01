'use strict'
const assert=require('node:assert/strict')
require('./runtime')
global.window={}
const {pack,compare,metrics}=require('./portable')
const apps={kit:require('./05-Kit/app'),reorder:require('./01-Reorder/app'),scrub:require('./03-Scrub/app')}
const sentinel='sensitive-batch-fake-name'
let nodes
class El{
 constructor(tag){this.tag=tag;this.children=[];this.style={};this.events={};this.textContent='';this.files=[]}
 set id(k){nodes[k]=this}
 get value(){return this.v??(this.tag==='select'?this.children[0]?.value:'')}
 set value(x){this.v=String(x)}
 append(n){this.children.push(n)}
 replaceChildren(){this.children=[]}
 after(n){this.append(n)}
 setAttribute(){}
 scrollIntoView(){}
 addEventListener(k,cb){this.events[k]=cb}
}
global.document={createElement:t=>new El(t),getElementById:k=>nodes[k]}
const upload=(str,name=sentinel)=>({name,size:str.length,arrayBuffer:async()=>new TextEncoder().encode(str)})
function mount(mode){
 const app=apps[mode],inputs=app.inputs.map(()=>new El('textarea')),options=Object.fromEntries(app.options.map(o=>[o.key,new El('input')]))
 nodes=Object.fromEntries(['inputs','controls','empty','example','jsonExample','result',...inputs.map((x,i)=>'mark'+i)].map(k=>[k,new El('div')]))
 const tracker={opened:0,downloads:[],inputs}
 window.bindPortable({app,mode,inputs,options,pending:new Set(),marks:inputs.map(()=>'空白'),
 jsonMode:{checked:true},lineMode:{checked:false},privateFields:{value:'private'},
 reset:()=>{},clear:()=>{},run:()=>tracker.opened++,download:(name,text)=>tracker.downloads.push(JSON.parse(text))})
 return tracker
}
async function batch(files){
 nodes.batchFiles.files=files
 await nodes.batchFiles.onchange()
}
const mixedFiles=(a,b)=>[upload('not-json','bad1'),upload(a,'good1'),upload('false','bad2'),upload(b,'good2')]
async function check(mode){
 const tracker=mount(mode),app=apps[mode]
 const opts=Object.fromEntries(app.options.map(o=>[o.key,o.value]))
 const initial=app.inputs.map(x=>x.sample)
 const changed=initial.slice()
 if(mode==='kit')changed[0]='job,model,units,priority\nJ,ENV-A,2,1'
 else changed[0]='sku,stock,reserved,inbound,eta,daily,lead,buffer,pack,moq\nJ,10,0,0,0,1,1,1,2,0'
 if(mode==='reorder'){changed[1]='';changed[2]=''}
 const dump=(src,example)=>JSON.stringify(pack(app,mode,'project',src,opts,null,example))
 await batch(mixedFiles(dump(initial,true),dump(changed,false)))
 assert.deepEqual(nodes.batchBaseline.children.map(x=>x.value),['1','3'])
 assert.ok(!nodes.batchOpen0&&!nodes.batchOpen2)
 assert.ok(nodes.batchOpen1&&nodes.batchOpen3)
 await nodes.batchReport.onclick()
 nodes.batchBaseline.value=3
 nodes.batchBaseline.onchange()
 await nodes.batchReport.onclick()
 assert.equal(tracker.opened,0)
 const [first,last]=tracker.downloads
 for(const [i,out] of [[1,first],[3,last]]){
  assert.equal(out.length,4)
  assert.equal(out[1].baseline,i+1)
  assert.equal(out[3].baseline,i+1)
  assert.equal(out[i].mixedExample,false)
  assert.equal(out[4-i].mixedExample,true)
  for(const bad of [out[0],out[2]])assert.ok(!bad.ok&&!bad.delta&&!bad.metrics)
  assert.ok(Object.values(out[i].delta).every(n=>n===0))
  assert.ok(Object.values(out[4-i].delta).some(n=>n!==0))
  assert.throws(()=>compare(out,0))
 }
 for(const [name,n] of Object.entries(first[3].delta))assert.equal(last[1].delta[name]+n,0)
 assert.deepEqual(last[3].metrics,metrics(app.run(changed,opts).stats))
 if(mode==='kit')assert.deepEqual([last[3].metrics.計畫台數,last[3].metrics.工單總數],[2,1])
 await batch([upload('bad')])
 assert.equal(nodes.batchRows.children.length,1)
 assert.match(nodes.portableStatus.textContent,/成功 0 檔/)
}
async function privacy(){
 const tracker=mount('scrub')
 await batch([upload('bad'),upload(JSON.stringify({private:sentinel})),upload('invalid'),upload('{"token":"demo"}')])
 assert.ok(!nodes.batchReport&&!nodes.batchOpen0&&!nodes.batchOpen2)
 assert.doesNotMatch(JSON.stringify(nodes.batchRows),new RegExp(sentinel))
 const confirm=window.portableReviewed
 confirm()
 assert.match(nodes.batchProgress.textContent,/0 \/ 2 檔，掃描失敗 2 檔/)
 await nodes.batchOpen3.onclick()
 assert.equal(tracker.opened,1)
 confirm();confirm()
 assert.match(nodes.batchProgress.textContent,/1 \/ 2/)
 await nodes.batchOpen1.onclick()
 nodes.inputs.events.input()
 confirm()
 assert.match(nodes.batchProgress.textContent,/1 \/ 2/)
 await nodes.batchOpen1.onclick()
 confirm()
 assert.match(nodes.batchProgress.textContent,/2 \/ 2/)
 assert.equal(tracker.downloads.length,0)
 assert.doesNotMatch(JSON.stringify(nodes.batchRows),new RegExp(sentinel))
 await batch([upload('{"token":"new"}')])
 confirm()
 assert.match(nodes.batchProgress.textContent,/0 \/ 1/)
 await nodes.clearBatch.onclick()
 confirm()
 assert.equal(nodes.batchRows.children.length,0)
}
;(async()=>{
 await check('kit')
 await check('reorder')
 await privacy()
 console.log('Portable v0.9 independent mock: both baseline switches, leading and interleaved errors, mixed labels, all-invalid isolation and scrub request deduplication, edit detachment, reset and privacy passed.')
})().catch(err=>{console.error(err);process.exitCode=1})
