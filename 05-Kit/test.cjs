'use strict'
require('../runtime.js')
const assert=require('node:assert/strict')
const app=require('./app.js')
const calc=(lines,inventory='A,200,0',jobs='J,P,5,0')=>app.run([
  'job,model,units,priority\n'+jobs,
  'model,sku,per\n'+lines,
  'sku,stock,reserved\n'+inventory
])
function records(result){
 return result.rows.map(row=>Object.fromEntries(result.headers.map((key,i)=>[key,row[i]])))
}
const sample=app.run(app.inputs.map(x=>x.sample))
assert.equal(sample.stats[0][1],'19 / 40')
assert.equal(sample.rows.length,9)
const led=records(sample).find(x=>x.工單號==='WO-601'&&x.料號==='LED-G')
assert.equal(led.每台用量,3)
assert.equal(led.層數,2)
assert.equal(led.展開來源,'ENV-A → LED-G ×2 ｜ ENV-A → CORE ×1 → LED-G ×1')
const graph='P,A,1\nP,X,2\nP,Y,4\nX,Z,3\nY,Z,2\nZ,A,2'
const [item,second]=records(calc(graph,'A,157,1','J,P,5,0\nK,X,5,1'))
assert.equal(item.層數,3)
assert.equal(item.需求件數,145)
assert.equal(item.展開來源,'P → A ×1 ｜ P → X ×2 → Z ×3 → A ×2 ｜ P → Y ×4 → Z ×2 → A ×2')
assert.equal(second.分配前可用,11)
assert.equal(second.可做台數,1)
assert.equal(second.缺件,19)
assert.equal(second.狀態,'瓶頸')
assert.throws(()=>calc('P,P,1'),/循環.*P → P/)
assert.throws(()=>calc('P,X,1\nX,Y,1\nY,X,1'),/循環.*X → Y → X/)
assert.throws(()=>calc('P,A,2\nA,B,1','A,3,0\nB,3,0'),/同時是機種與庫存料號/)
assert.throws(()=>calc('P,Y,1\nY,Z,3'),/缺少料號.*Z/)
assert.throws(()=>calc('P,A,1\nP,A,2'),/重複/)
assert.throws(()=>calc('P,U,1000000\nU,X,1000000\nX,A,1000000'),/安全範圍/)
assert.throws(()=>calc('P,U,1000000\nU,A,1000000','A,100,0','J,P,1000000,0'),/安全範圍/)
const chain=n=>Array.from({length:n},(_,i)=>[i?'M'+i:'P',i===n-1?'A':'M'+(i+1),1].join(','))
assert.equal(records(calc(chain(32).join('\n')))[0].層數,32)
assert.throws(()=>calc(chain(33).join('\n')),/32 層/)
assert.throws(()=>calc(chain(33).reverse().join('\n')),/32 層/)
let state=0x654123
const pick=n=>((state=(Math.imul(state,1664525)+1013904223)>>>0)%n)+1
for(let i=0;i<300;i++){
 const a=pick(8),b=pick(8),c=pick(8),d=pick(8),e=pick(8),f=pick(8)
 const units=pick(10),reserve=pick(20),available=pick(500)
 const bom=['P,X,'+a,'P,Y,'+b,'X,Z,'+c,'Y,Z,'+d,'Z,A,'+e,'P,A,'+f]
 const [r]=records(calc((i%2?bom:bom.reverse()).join('\n'),'A,'+(available+reserve)+','+reserve,'J,P,'+units+',0'))
 const need=((a*c+b*d)*e+f)*units
 assert.equal(r.需求件數,need)
 assert.equal(r.缺件,Math.max(0,need-available))
 assert.equal(r.可做台數,Math.min(units,Math.floor(available/(need/units))))
}
console.log('Kit: nested sample, multipath aggregation, shared reservation, cycle, identity, overflow and depth boundaries, 300 randomized DAG checks passed.')
const original=app.inputs.map(x=>x.sample)
assert.deepEqual(app.run(original.slice(0,3)),app.run([...original.slice(0,3),'  ']))
assert.equal(app.run(original.slice(0,3)).views[0].title,'分倉鎖料')
assert.deepEqual(sample.views.map(v=>v.title),['替代料鎖料明細','分倉鎖料','缺料成本','瓶頸補料順序','瓶頸合併請購'])
assert.match(sample.summary,/鎖定替代料 5 件/)
assert.match(sample.summary,/增加 0 台/)
const samplePicks=records(sample.views[0])
assert.deepEqual(samplePicks.map(r=>[r.工單號,r.主料鎖料,r.替代鎖料,r.缺件]),[
 ['RUSH-01',5,0,0],['WO-601',20,0,0],['WO-602',6,5,4]
])
const mix=(pairs='A,B',bom='P,M,2\nM,A,1',inventory='A,6,1\nB,8,2',jobs='L,P,4,1\nH,P,3,0')=>app.run([
 'job,model,units,priority\n'+jobs,
 'model,sku,per\n'+bom,
 'sku,stock,reserved\n'+inventory,
 'primary,alternate\n'+pairs
])
const split=mix()
assert.equal(split.stats[0][1],'5 / 7')
assert.match(split.summary,/增加 3 台/)
assert.deepEqual(records(split.views[0]).map(r=>[r.工單號,r.主料鎖料,r.替代鎖料,r.替代餘量,r.缺件]),
 [['H',5,1,5,0],['L',0,5,0,3]])
assert.deepEqual(records(split).map(r=>r.狀態),['替代後足夠','瓶頸'])
assert.deepEqual(split.views[0].flags,[true,true])
assert.throws(()=>mix('A,A'),/替代自己/)
assert.throws(()=>mix('A,B\nA,B'),/主料重複/)
assert.throws(()=>mix('A,B\nX,B','P,A,1\nP,X,1','A,1,0\nX,1,0\nB,1,0'),/共用/)
assert.throws(()=>mix('A,B\nB,A','P,A,1\nP,B,1'),/循環/)
assert.throws(()=>mix('A,B\nB,C'),/末階/)
assert.throws(()=>mix('M,B'),/末階/)
assert.throws(()=>mix('A,M'),/組件/)
assert.throws(()=>mix('A,Unknown'),/缺少替代/)
assert.throws(()=>mix('B,A'),/末階/)
assert.throws(()=>mix('A,'),/不可空白/)
for(let i=0;i<300;i++){
 const primary=pick(60)-1,alternate=pick(60)-1,held1=pick(20),held2=pick(20)
 const per=pick(5),high=pick(8),low=pick(8)
 const out=mix('A,B','P,M,'+per+'\nM,A,1',
   'A,'+(primary+held1)+','+held1+'\nB,'+(alternate+held2)+','+held2,
   'L,P,'+low+',1\nH,P,'+high+',0')
 const total=per*(high+low),src=records(out.views[0])
 assert.equal(src[0].主料鎖料+src[1].主料鎖料,Math.min(primary,total))
 assert.equal(src[0].替代鎖料+src[1].替代鎖料,Math.min(alternate,Math.max(0,total-primary)))
 assert.equal(src[0].替代餘量,src[1].替代可用)
 assert.equal(src[0].主料餘量,src[1].主料可用)
 assert.equal(src[0].缺件+src[1].缺件,Math.max(0,total-primary-alternate))
 for(const r of records(out)){
   assert.equal(r.本單鎖料,r.主料鎖料+r.替代鎖料)
   assert.equal(r.分配前可用,r.分配後可用+r.本單鎖料)
 }
}
console.log('Kit: 1:1 substitute approval, alternate inventory conservation, no circular or ambiguous mapping and 300 shared allocation cases passed.')

assert.match(sample.summary,/42\.12/)
const warehouses=(inventory,terms,units=4)=>app.run([
 'job,model,units,priority\nJ,P,'+units+',0',
 'model,sku,per\nP,N,1\nN,A,2\nP,A,1',
 'sku,stock,reserved,warehouse\n'+inventory,'primary,alternate\nA,B',
 'sku,lossbp,price\n'+terms])
const stock='A,5,2,X\nA,7,2,Y\nB,5,1,Z'
const loss=warehouses(stock,'A,100,1.25')
const detail=records(loss)[0]
assert.equal(detail.損耗備料,1)
assert.equal(detail.可做台數,3)
assert.deepEqual(records(loss.views[1]).map(r=>r.鎖料件數),[3,5,4])
assert.equal(records(loss.views[2])[0].補料小計,1.25)
assert.equal(records(warehouses(stock,'A,100,').views[2])[0].估價狀態,'待詢價')
assert.equal(records(warehouses(stock,'A,100,0').views[2])[0].補料小計,0)
assert.equal(warehouses(stock,'A,0,7').views[2].rows.length,0)
assert.equal(records(warehouses(stock,'A,9999,1',1))[0].需求件數,30000)
assert.throws(()=>warehouses(stock+'\nA,1,0,X','A,1,1'),/重複/)
assert.throws(()=>warehouses(stock+'\nA,1,0,','A,1,1'),/倉庫/)
for(const invalid of ['B,100,4','A,10000,1','A,-1,1','A,1,2.333','A,0,-1','A,0,1\nA,0,1'])assert.throws(()=>warehouses(stock,invalid))
for(let i=0;i<250;i++){
 const x=pick(50),y=pick(50),z=pick(50),units=pick(60),bp=pick(8000),cents=pick(1000)
 const out=warehouses('A,'+x+',0,X\nA,'+y+',0,Y\nB,'+z+',0,Z','A,'+bp+','+cents/100,units)
 const full=Math.ceil(units*3*10000/(10000-bp))
 let max=0
 while(max<units&&Math.ceil((max+1)*3*10000/(10000-bp))<=x+y+z)max++
 const item=records(out)[0]
 assert.equal(item.需求件數,full)
 assert.equal(item.可做台數,max)
 const ledger=records(out.views[1])
 assert.equal(ledger.reduce((sum,r)=>sum+r.鎖料件數,0),Math.min(full,x+y+z))
 assert.equal(records(out.views[2])[0]?.補料小計??0,Math.max(0,full-x-y-z)*cents/100)
}
console.log('Kit v0.5: breakage, warehouses, unpriced shortages, validation and 250 stock and cost scenarios passed.')

const remedies=result=>records(result.views.find(x=>x.title==='瓶頸補料順序'))
const firstStep=remedies(sample)[0]
assert.deepEqual([firstStep.工單號,firstStep.主料,firstStep.最少補件,firstStep.可多做,firstStep.整組成本],['WO-601','LED-G',17,6,1.02])
const both=remedies(calc('P,A,1\nP,B,2\nP,C,1','A,2,0\nB,5,0\nC,4,0'))
assert.deepEqual(both.map(x=>[x.主料,x.最少補件,x.可多做,x.仍待排,x.需同補種類]),[['B',3,2,1,2],['A',2,2,1,2]])
assert.equal(remedies(loss)[0].最少補件,1)
for(let i=0;i<200;i++){
 const per=pick(5),bp=pick(1500),stock=pick(20)-1,other=pick(20),units=25
 const data=[['job,model,units,priority','J,P,'+units+',0'],['model,sku,per','P,A,'+per,'P,B,1'],['sku,stock,reserved','A,'+stock+',0','B,'+other+',0'],[],['sku,lossbp,price','A,'+bp+',2','B,0,3']].map(x=>x.join('\n'))
 const r=remedies(app.run(data))
 const kits=(a,b)=>Math.min(Math.floor(a*(10000-bp)/10000/per),b)
 const aAdd=r.find(x=>x.主料==='A')?.最少補件??0,bAdd=r.find(x=>x.主料==='B')?.最少補件??0
 assert.equal(kits(stock+aAdd,other+bAdd),r[0].可恢復至)
 assert.equal(aAdd*2+bAdd*3,r[0].整組成本)
 if(aAdd)assert.ok(kits(stock+aAdd-1,other+bAdd)<r[0].可恢復至)
 if(bAdd)assert.ok(kits(stock+aAdd,other+bAdd-1)<r[0].可恢復至)
}
console.log('Kit v0.6: tied bottlenecks, recovery priority, loss and 200 minimal-restock checks passed.')


const batch=r=>records(r.views.find(v=>v.title==='瓶頸合併請購'))
assert.deepEqual(batch(sample).map(r=>[r.主料,r.本輪請購,r.本輪金額,r.本輪後仍缺]),[['LED-G',28,1.68,4]])
assert.match(sample.summary,/合計 36 \/ 40 台/)
const tied=calc('P,A,1\nP,B,1','A,0,0\nB,0,0','J,P,3,1\nK,P,4,0')
assert.match(tied.summary,/可多做 7 台/)
assert.ok(batch(tied).every(r=>r.需同補工單數===2&&r.本輪請購===7&&r.本輪金額==='待詢價'))
for(let i=0;i<150;i++){
 const x=pick(12),y=pick(12),u=pick(30),v=pick(30)
 const out=calc('P,A,1\nP,B,2','A,'+x+',0\nB,'+y+',0','J,P,'+u+',0\nK,P,'+v+',1')
 if(!out.views.length)continue
 const jobs=remedies(out)
 const summed=batch(out)
 const gain=[...new Map(jobs.map(r=>[r.工單號,r.可多做])).values()].reduce((s,n)=>s+n,0)
 assert.ok(out.summary.includes('可多做 '+gain+' 台，合計'))
 assert.equal(summed.length,new Set(jobs.map(r=>r.主料)).size)
 for(const row of summed){
  const expected=jobs.filter(r=>r.主料===row.主料).reduce((n,r)=>n+r.最少補件,0)
  assert.equal(row.本輪請購,expected)
  assert.equal(row.本輪後仍缺,row.原缺件-expected)
  assert.ok(row.本輪後仍缺>=0)
 }
}
console.log('Kit v0.7: 150 aggregate plans, shared bottlenecks, no duplicated recoveries and missing price checks passed.')
