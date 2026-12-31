'use strict'
const assert=require('node:assert/strict')
require('./runtime.js')
const app=require('./02-Metric/app.js')
const review=(history,current,limit=3.5)=>{
 const input='group,value\nG,'+current
 const hist='group,period,value\n'+history.map((v,i)=>'G,T'+i+','+v).join('\n')
 const output=app.run([input,input,hist],{zLimit:limit})
 const view=output.views.find(v=>v.title==='歷史異常覆核')
 assert.equal(view.rows.length,1)
 const cells=Object.fromEntries(view.headers.map((name,i)=>[name,view.rows[0][i]]))
 assert.equal(view.flags[0],cells.覆核==='是')
 assert.equal(output.flags[0],view.flags[0])
 return cells
}
const spread=[-100,-50,0,50,100]
for(const sign of [-1,1]){
 const at=review(spread,sign*74.13,1)
 assert.deepEqual([at.參考下限,at.參考上限,at.覆核],[-74.13,74.13,'是'])
 assert.equal(review(spread,sign*74.12,1).覆核,'否')
 assert.equal(review(spread,sign*74.14,1).覆核,'是')
}
const lowVariation=[-3,0,0,0,0,10]
for(const val of [-3,-2,0,10]){
 const row=review(lowVariation,val)
 assert.deepEqual([row.MAD,row.參考下限,row.參考上限,row.覆核],[0,-3,10,'否'])
}
for(const val of [-3.01,10.01])assert.equal(review(lowVariation,val).覆核,'是')
const large=1e12
assert.equal(review(Array(6).fill(large),large-0.01).覆核,'是')
assert.equal(review(Array(6).fill(-large),-large+0.01).覆核,'是')
assert.equal(review([-large,-large,0,0,large,large],large,1000).覆核,'否')
assert.equal(review([-large,-large,0,0,large,large],large,0.1).覆核,'是')
assert.throws(()=>review([1,2,3,4,5],large+1))
assert.throws(()=>review([1,2,3,4,5],100,1000.1))
assert.throws(()=>review([1,2,3,4,5],100,0.09))
assert.deepEqual(['歷史中位數','MAD','偏離分數','參考下限','參考上限'].map(k=>review([0,1,2,3],5)[k]),Array(5).fill('—'))
let seed=7415
const random=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n
const midTwice=a=>{
 const sorted=[...a].sort((a,b)=>a-b)
 return sorted[a.length/2-1]+sorted[a.length/2]
}
for(let i=0;i<400;i++){
 const values=Array.from({length:6+2*random(12)},()=>random(20001)-10000)
 const current=random(40001)-20000
 const z10=1+random(60)
 const center2=midTwice(values)
 const mad4=midTwice(values.map(x=>Math.abs(2*x-center2)))
 const row=review(values.map(x=>x/100),current/100,z10/10)
 assert.equal(row.歷史中位數,center2/200)
 assert.equal(row.MAD,mad4/400)
 const scaledWidth=mad4*14826*z10
 const flag=mad4?Math.abs(2*current-center2)*200000>=scaledWidth:current<Math.min(...values)||current>Math.max(...values)
 assert.equal(row.覆核,flag?'是':'否')
 assert.equal(row.差距,(current*2-center2)/200)
 const lo=mad4?center2/200-scaledWidth/4e7:Math.min(...values)/100
 const hi=mad4?center2/200+scaledWidth/4e7:Math.max(...values)/100
 assert.ok(Math.abs(row.參考下限-lo)<0.000000501)
 assert.ok(Math.abs(row.參考上限-hi)<0.000000501)
}
console.log('Metric v0.6 independent review passed: 400 even-history integer oracles, zero-MAD endpoints, exact ±cutoffs, ±1e12 and missing history.')
