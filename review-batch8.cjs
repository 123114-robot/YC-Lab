'use strict'
const assert=require('node:assert/strict')
require('./runtime')
const tools={reorder:require('./01-Reorder/app'),kit:require('./05-Kit/app'),scrub:require('./03-Scrub/app')}
global.window={}
const {pack,validate,batchMask}=require('./portable')
const clone=structuredClone
for(const mode of ['reorder','kit']){
 const app=tools[mode],src=app.inputs.map(i=>i.sample)
 const opts=Object.fromEntries(app.options.map(o=>[o.key,String(o.value)]))
 if(mode==='reorder')Object.assign(opts,{budget:'7.55',orderFee:'1.23',extraDays:'2'})
 for(const sample of [false,true]){
  const original=pack(app,mode,'project',src,opts,null,sample)
  const copy=validate(app,mode,JSON.parse(JSON.stringify(original)))
  assert.deepEqual(copy.inputs,src)
  assert.equal(copy.example,sample)
  assert.deepEqual(app.run(copy.inputs,copy.settings),app.run(src,opts))
  assert.throws(()=>validate(app,'scrub',copy))
  for(const changes of [{inputs:src.slice(1)},{inputs:src.map((s,i)=>i?s:'oops')},{example:'false'},{extra:'data'},{settings:{oops:1}},{schema:'old'}])assert.throws(()=>validate(app,mode,{...original,...changes}))
 }
 const profile=pack(app,mode,'profile',src,opts)
 assert.equal('inputs' in profile,false)
 if(mode==='kit'){
  assert.deepEqual(profile.rules,src.slice(3))
  assert.doesNotThrow(()=>app.run([...src.slice(0,3),...profile.rules]))
 }else{
  assert.equal(profile.settings.orderFee,1.23)
  assert.equal(profile.settings.budget,7.55)
  assert.doesNotMatch(JSON.stringify(profile),/MCU-32/)
  for(const changes of [{extraDays:1.1},{budget:0.001},{windowDays:0},{orderFee:1.001},{orderFee:-1}])assert.throws(()=>validate(app,mode,{...profile,settings:{...opts,...changes}}))
 }
}
const scrub=tools.scrub,secret='entirely-synthetic-private-identifier'
for(const format of ['json','text','jsonl']){
 const profile=pack(scrub,'scrub','profile',[secret,secret],{},format)
 assert.deepEqual(Object.keys(profile).sort(),['format','kind','mode','schema'])
 assert.ok(!JSON.stringify(profile).includes(secret))
 for(const extra of [{inputs:[secret]},{kind:'project'},{rules:[]},{format:'unknown'}])assert.throws(()=>validate(scrub,'scrub',{...profile,...extra}))
}
const record=JSON.stringify({record_id:secret,payload:'unchanged'})
assert.equal(batchMask(scrub,secret,'text',secret,''),1)
assert.equal(batchMask(scrub,record,'json','','recordId'),1)
assert.equal(batchMask(scrub,record+'\n'+record,'jsonl','','recordId'),2)
assert.throws(()=>batchMask(scrub,record+'\ninvalid','jsonl','','recordId'))
console.log('Portable projects and settings round-trip, invalid formats, profile minimization and JSONL custom batch rules passed.')

// Drive the real batch event handlers against a minimal DOM adapter. No files are written.
class Element{
 constructor(){this.style={};this.children=[];this.textContent='';this.value='';this.files=[]}
 set id(i){nodes[i]=this}
 append(n){this.children.push(n)}
 replaceChildren(){this.children=[]}
 after(n){this.append(n)}
 setAttribute(){}
 addEventListener(){}
}
const nodes=Object.fromEntries(['inputs','controls','empty','example','mark0','mark1'].map(k=>[k,new Element()]))
global.document={createElement:()=>new Element(),getElementById:id=>nodes[id]}
const file=content=>({name:secret+'.json',size:content.length,arrayBuffer:async()=>new TextEncoder().encode(content)})
async function testDOM(){
 const inputs=[new Element(),new Element()],marks=['空白','空白'],fields={value:'record_id'},jsonMode={checked:true},lineMode={checked:false}
 let downloaded=0,reviewed=0
 window.bindPortable({app:scrub,mode:'scrub',inputs,marks,pending:new Set(),privateFields:fields,jsonMode,lineMode,reset:()=>{},clear:()=>{},run:()=>reviewed++,download:()=>downloaded++})
 nodes.batchFiles.files=[file(record),file('bad '+secret)]
 await nodes.batchFiles.onchange()
 const output=JSON.stringify([nodes.batchRows,nodes.portableStatus])
 assert.ok(!output.includes(secret))
 assert.match(output,/命中 1 處/)
 assert.match(output,/無法掃描/)
 assert.ok(!nodes.batchReport&&!nodes.batchOpen1)
 assert.equal(inputs[0].value,'')
 assert.equal(reviewed,0)
 assert.equal(downloaded,0)
 await nodes.batchOpen0.onclick()
 assert.equal(inputs[0].value,record)
 assert.equal(reviewed,1)
 assert.equal(downloaded,0)
 await nodes.clearBatch.onclick()
 assert.equal(nodes.batchRows.children.length,0)
 console.log('Batch UI mock: hidden filenames/content, manual review required, no automatic download, invalid files isolated and clear passed.')
}
testDOM().catch(e=>{console.error(e);process.exitCode=1})

const numeric=tools.reorder
const cfg=pack(numeric,'reorder','profile',[],Object.fromEntries(numeric.options.map(o=>[o.key,o.value])))
cfg.settings.extraDays='0x10'
assert.throws(()=>validate(numeric,'reorder',cfg))
console.log('Invalid hexadecimal profile blocked')
