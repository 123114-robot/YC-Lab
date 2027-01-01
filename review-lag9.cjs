'use strict'
require('./runtime')
const assert=require('node:assert/strict')
const {correlations}=require('./02-Metric/dashboard')
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i))
function calc(x,y,k,label=i=>'W'+i){
 const csv=['metric,period,value',...[x,y].flatMap((s,j)=>s.map((v,i)=>[j?'B':'A',label(i),v].join(',')).reverse())].join('\n')
 return correlations(csv,k).rows[0]
}
function coef(pairs){
 let a=0,b=0,c=0,d=0,e=0
 for(const [x,y] of pairs){a+=x;b+=y;c+=x*x;d+=y*y;e+=x*y}
 const n=pairs.length
 return (n*e-a*b)/Math.sqrt((n*c-a*a)*(n*d-b*b))
}
for(const k of [-1,1]){
 for(const count of [6,7,8]){
  const y=seq(11,i=>i*i%17)
  const x=seq(11,i=>i-(k<0?1:0)<count?y[i+k]:null)
  const r=calc(x,y,k)
  assert.equal(r[2],count<7?'—':1)
  assert.equal(r[3],count)
  assert.equal(r[9],count*10)
 }
}
for(const k of [-24,-7,-2,-1,1,2,7,24]){
 for(let seed=0;seed<25;seed++){
  const x=seq(60,i=>(i+seed)%13?(i*i+seed)%37:null)
  const y=seq(60,i=>(i+seed)%17?(i*19+seed)%31:null)
  const indices=seq(60,i=>i).filter(i=>x[i]!=null&&y[i]!=null&&y[i+k]!=null)
  const r=calc(x,y,k)
  assert.equal(r[3],indices.length)
  assert.equal(r[4],60-Math.abs(k)-indices.length)
  for(const [col,shift] of [[2,k],[7,0]]){
   const expected=coef(indices.map(i=>[x[i],y[i+shift]]))
   if(indices.length*10<7*(60-Math.abs(k)))assert.equal(r[col],'—')
   else assert.ok(Math.abs(r[col]-expected)<0.00000051)
  }
 }
}
for(const period of [i=>new Date(Date.UTC(2024,1,27+i)).toISOString().slice(0,10),i=>new Date(Date.UTC(2023,10+i,1)).toISOString().slice(0,7)]){
 assert.equal(calc([1,4,2,8],[0,1,4,2],1,period)[2],1)
}
assert.throws(()=>calc([1,2],[2,3],1,i=>i?'2023-02-29':'2023-02-28'))
assert.throws(()=>calc([1,2],[2,3],1,i=>i?'W01':'W1'))
const edge=calc(seq(3004,i=>i<2102?i:null),seq(3004,i=>i),1)
assert.equal(edge[2],'—')
console.log('200 sparse + signed lag thresholds and calendar checks passed. 2102/3003:',edge)

assert.ok(edge[9]<70 && edge[9]>69.99)
