'use strict'
require('./runtime.js')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {spawnSync}=require('node:child_process')
const trace=require('./04-Trace/app')
const {tracePersistence,historyArchive}=require('./04-Trace/history')
const cfg={p95Ms:70,errorPoints:5}
const archive=historyArchive(trace,Papa)
const target='GET /private-customer'
function text(code){
 const data=['method,path,status,elapsedMs','GET,/hidden-control,200,10']
 if(code!=='X')for(let i=0;i<20;i++){
  const status=i===0&&'EUB'.includes(code)?500:200
  const ms='MU'.includes(code)?'':i===19?999:'PB'.includes(code)?80:10
  data.push(['GET','/private-customer',status,ms].join(','))
 }
 return data.join('\n')
}
const alphabet='NPEBMUX'
const metrics={}
for(const code of alphabet){
 const s=text(code)
 metrics[code]=new Map(trace.run([s,s],cfg).views[0].rows.map(row=>[row[0]+' '+row[1],row]))
}
function inspect(seq){
 const runs=Array.from('N'+seq,(x,i)=>({name:'private-v'+i,data:metrics[x],col:i===seq.length?1:0}))
 const r=tracePersistence([target,'GET /hidden-control'],runs,cfg)
 const slow=seq.replace(/[^PB]/g,' '),bad=seq.replace(/[^EUB]/g,' ')
 const longest=x=>Math.max(...x.split(' ').map(s=>s.length))
 const trailing=x=>x.split(' ').at(-1).length
 const focused=r.view.rows[0]
 assert.deepEqual(focused.slice(2,6),[trailing(slow),trailing(bad),longest(slow),longest(bad)],seq)
 const last=seq.search(/[PEUB][^PEUB]*$/)
 const state=last===seq.length-1?(Math.max(trailing(slow),trailing(bad))>=2?'persistent':'single'):
   /[MX]$/.test(seq)?'unknown':last===-1?'steady':Math.max(longest(slow),longest(bad))>=2?'recovered':'transient'
 assert.equal(r.counts[state],state==='steady'?2:1,seq)
 assert.equal(r.counts.latest,+['persistent','single'].includes(state))
 const restored=last===-1?-1:seq.indexOf('N',last+1)
 assert.equal(focused[8],restored<0||state==='unknown'?'—':'private-v'+(restored+1),seq)
 assert.doesNotMatch(r.summary,/private|hidden/)
 return r
}
for(const a of alphabet)for(const b of alphabet)for(const c of alphabet)for(const d of alphabet)inspect(a+b+c+d)
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'persistence-audit-'))
const input=path.join(dir,'private-source.json')
try{
 for(const seq of ['PP','PE','BBNN','UM','UU','PXP','P','EXN']){
  const r=inspect(seq),steps=Array.from('N'+seq,text)
  fs.writeFileSync(input,archive.write(steps,steps.map((_,i)=>'private-v'+i),cfg))
  for(const mode of ['persistent','latest','none']){
   const args=mode==='persistent'?[]:['--fail-on',mode]
   const call=spawnSync(process.execPath,['cli.cjs','--history',input,...args],{cwd:path.join(__dirname,'04-Trace'),encoding:'utf8',windowsHide:true,timeout:5000})
   const expected=mode==='none'?0:+(r.counts[mode]>0)
   assert.equal(call.status,expected,seq+' '+mode+' '+call.stdout)
   assert.equal(call.stderr,'')
   const out=JSON.parse(call.stdout)
   assert.deepEqual(out.counts,r.counts)
   assert.equal(out.failed,!!expected)
   assert.equal(out.insufficientRuns,seq.length<2)
   assert.doesNotMatch(call.stdout,/private|hidden|endpoint-E|persistence-audit-/)
  }
 }
}finally{if(fs.existsSync(input))fs.unlinkSync(input);fs.rmdirSync(dir)}
console.log('Trace persistence cross-check: 2401 status sequences plus 24 CLI history decisions and recovery batch checks passed.')
