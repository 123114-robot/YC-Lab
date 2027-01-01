'use strict'
require('./runtime')
const assert=require('node:assert/strict')
const {metrics,compare,progress}=require('./portable')
for(const path of ['01-Reorder','05-Kit']){
 const app=require('./'+path+'/app')
 const sample=app.run(app.inputs.map(i=>i.sample),Object.fromEntries(app.options.map(o=>[o.key,o.value])))
 const values=metrics(sample.stats)
 assert.equal(Object.keys(values).length,path==='05-Kit'?6:4)
 const rows=[{ok:false},{ok:true,metrics:values,example:true},{ok:true,metrics:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v+4])),example:false}]
 assert.throws(()=>compare(rows,0))
 const a=compare(rows,1),b=compare(rows,2)
 assert.deepEqual(a[0],{ok:false})
 assert.ok(a[2].mixedExample)
 assert.equal(a[2].baseline,2)
 for(const k of Object.keys(values)){
  assert.equal(a[1].delta[k],0)
  assert.equal(a[2].delta[k],4)
  assert.equal(b[1].delta[k],-4)
 }
}
assert.deepEqual(metrics([['齊套可做','3 / 9'],['受阻工單','1 / 2']]),{'齊套可做':3,'計畫台數':9,'受阻工單':1,'工單總數':2})
const t=progress()
t.confirm()
t.open(3);t.confirm();t.confirm()
t.open(0);t.confirm()
t.open(2);t.detach();t.confirm()
assert.deepEqual(t.snapshot(),[1,4])
console.log('Batch comparisons, switched baseline, failed row isolation and anonymous reviewed-download tracking passed.')
