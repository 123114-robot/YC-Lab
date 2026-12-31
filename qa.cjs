'use strict'
require('./runtime.js')
const assert = require('node:assert/strict')
const reorder = require('./01-Reorder/app.js')
const metric = require('./02-Metric/app.js')
const kit = require('./05-Kit/app.js')
const defaults = tool => Object.fromEntries(tool.options.map(x => [x.key,x.value]))
const sample = tool => tool.inputs.map(x => x.sample)
const fields = result => result.rows.map(row => Object.fromEntries(result.headers.map((k,i)=>[k,row[i]])))
const stats = result => Object.fromEntries(result.stats)
for(const tool of [reorder,metric,kit]){
 const texts=sample(tool)
 const a=tool.run(texts,defaults(tool))
 assert.deepEqual(a,tool.run(texts,defaults(tool)))
 assert.ok(a.rows.length>0 && a.rows.every(row=>row.length===a.headers.length))
 assert.equal(a.flags.length,a.rows.length)
 for(let i=0;i<texts.length;i++){
  const blank=texts.slice()
  blank[i]=''
  if(tool.inputs[i].optional)assert.doesNotThrow(()=>tool.run(blank,defaults(tool)))
  else assert.throws(()=>tool.run(blank,defaults(tool)))
 }
}
const orderHead='sku,stock,reserved,inbound,eta,daily,lead,buffer,pack,moq\n'
const replenish=(s,opts)=>fields(reorder.run([orderHead+s],opts||defaults(reorder)))[0]
assert.equal(replenish('A12,20,0,10,2,8,5,2,12,0').建議採購,36)
assert.equal(replenish('P,12,2,0,0,2,5,0,12,25').建議採購,0)
assert.equal(replenish('P,12,2,0,0,2,5,0,12,25',{extraDays:1}).建議採購,36)
assert.equal(replenish('P,0,0,10,20,2,5,0,12,0').催交,10)
assert.equal(replenish('P,0,0,10,1,2,5,0,12,0').首次缺料日,'—')
for(const s of ['P,2,3,0,0,2,5,1,1,0','P,2,0,0,0,-1,5,1,1,0','P,2,0,0,0,2,5,1,0,0','P,2,0,0,0,2,5,1,1,0\np,2,0,0,0,2,5,1,1,0'])assert.throws(()=>replenish(s))
const compare=(a,b,opts)=>metric.run([a,b].map(t=>'group,value\n'+t),opts||defaults(metric))
const offset=compare('A,90\nB,10','A,50\nB,50')
assert.equal(stats(offset).淨變動,0)
assert.equal(stats(offset).絕對變動合計,80)
const seen=Object.fromEntries(fields(compare('A,0\nB,-5\nC,10','A,7\nB,-2\nD,0')).map(r=>[r.群組,r]))
assert.equal(seen.A.狀態,'零基期')
assert.equal(seen.B.變動率,'60%')
assert.equal(seen.C.狀態,'消失')
assert.equal(seen.D.狀態,'新增')
assert.equal(fields(compare('A,0.1\nA,0.2','A,0.30'))[0].差額,0)
assert.equal(stats(compare('"ACME, Ltd","1,005.50"','"ACME, Ltd",1000')).淨變動,-5.5)
assert.deepEqual(compare('A,100','A,109').flags,[false])
assert.deepEqual(compare('A,100','A,110').flags,[true])
for(const invalid of ['A,1.234','A,invalid',',2','A,1,2','A,'])assert.throws(()=>compare(invalid,'A,2'))
const check=(jobs,bom,stock)=>kit.run(['job,model,units,priority\n'+jobs,'model,sku,per\n'+bom,'sku,stock,reserved\n'+stock],defaults(kit))
assert.equal(stats(check('J,X,20,1','X,A,3','A,43,4')).齊套可做,'13 / 20')
const constrained=fields(check('L,Y,10,3\nH,X,10,1','X,A,1\nX,B,1\nY,A,1','A,12,0\nB,4,0'))
assert.deepEqual(constrained.map(r=>[r.工單號,r.料號,r.可做台數,r.缺件]),[['H','B',4,6],['H','A',4,0],['L','A',2,8]])
assert.equal(fields(check('J,X,2,1\nK,X,2,1','X,A,1','A,2,0'))[1].可做台數,0)
for(const [jobs,bom,stock] of [
 ['J,X,1,0\nJ,Y,1,1','X,A,1\nY,A,2','A,8,0'],
 ['J,X,1,0','X,A,1\nX,A,2','A,8,0'],
 ['J,X,1,0','X,A,1','A,8,0\nA,8,0'],
 ['J,X,1,0','X,B,1','A,8,0'],
 ['J,X,1,0','Y,A,1','A,8,0'],
 ['J,X,1,0','X,A,1','A,8,9'],
 ['J,X,1,0','X,A,0','A,8,0']
])assert.throws(()=>check(jobs,bom,stock))

let seed=63
const rnd=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n)
for(let i=0;i<250;i++){
 const start=rnd(40),held=rnd(start+1),inbound=rnd(60),eta=rnd(28),tenths=rnd(200),lead=rnd(17),buffer=rnd(7),pack=rnd(10)+1,moq=rnd(35)
 const r=replenish(['A',start,held,inbound,eta,tenths/10,lead,buffer,pack,moq].join(','))
 let peak=0,early=0,first='—',balance=start-held
 for(let t=0;t<=lead+buffer;t++){
  if(t===eta)balance+=inbound
  if(t>0)balance-=Math.ceil(t*tenths/10)-Math.ceil((t-1)*tenths/10)
  if(balance<0&&first==='—')first='D+'+t
  peak=Math.max(peak,-balance)
  if(t<lead)early=peak
 }
 const gap=Math.max(0,-balance-(eta>lead+buffer?inbound:0))
 let buy=0
 while(gap>0&&(buy<moq||buy<gap))buy+=pack
 assert.deepEqual([r.首次缺料日,r.交期前缺口,r.催交,r.建議採購],[first,early,peak-gap,buy])
 const a=rnd(999)-500,b=rnd(999)-500,c=rnd(999)-500,d=rnd(999)-500
 const values=stats(compare('A,'+a+'\nB,'+b,'A,'+c+'\nB,'+d))
 assert.equal(values.淨變動,c+d-a-b)
 assert.equal(values.絕對變動合計,Math.abs(c-a)+Math.abs(d-b))
 const u=rnd(15)+1,v=rnd(15)+1,k=rnd(4)+1,l=rnd(4)+1,free=start-held
 const out=fields(check('J,X,'+u+',0\nK,Y,'+v+',1','X,A,'+k+'\nY,A,'+l,'A,'+start+','+held))
 assert.equal(out[0].本單鎖料+out[1].本單鎖料,Math.min(free,u*k+v*l))
 assert.equal(out[0].缺件+out[1].缺件,Math.max(0,u*k+v*l-free))
 assert.equal(out[1].可做台數,Math.min(v,Math.floor(Math.max(0,free-u*k)/l)))
}
console.log('Reorder, Metric, Kit: fixed examples, malformed inputs, and 250 deterministic scenarios per tool passed.')
