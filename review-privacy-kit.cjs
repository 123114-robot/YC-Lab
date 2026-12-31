'use strict'
const assert = require('node:assert/strict')
require('./runtime.js')
const kit = require('./05-Kit/app.js')
const scrub = require('./03-Scrub/app.js')
function scan(raw,extra='',fields=''){
  const result = scrub.jsonDraft(raw,extra,fields)
  JSON.parse(result.masked)
  assert.ok(result.rows.every((row,i)=>row.length===result.headers.length && row[2]>=1 && row[2]<=row[3]))
  return result.masked
}
const hidden='synthetic-placeholder-733'
const toJson = data=>JSON.stringify(data)
for(const key of ['token','password','access_token','api-key','clientSecret','refreshToken','ID_TOKEN','密碼','令牌','Cookie','Authorization']){
  for(const value of [hidden,{child:[hidden]},[hidden],true,1234,null]){
    const raw=toJson({nested:[{[key]:value,keep:'unchanged'}]})
    const obj=JSON.parse(scan(raw)).nested[0]
    assert.match(obj[key],/^\[MASK-\d+\]$/)
    assert.equal(obj.keep,'unchanged')
  }
}
const precise=String.raw`{"integer":18446744073709551617,"decimal":1.234567890123456789012345678901,"exp":1E-1000,"negative":-0,"escaped":"\u0041","password":"fake"}`
assert.equal(scan(precise),precise.replace('"fake"','"[MASK-1]"'))
assert.equal(scan('{"secret_count":6,"value":"GET /health 200","status":204}'),'{"secret_count":6,"value":"GET /health 200","status":204}')
assert.ok(!scan(String.raw`{"user":"contact\u0040example.org","to\u006ben":123,"items":[{"group":"FictionalTeam"}]}`,'FictionalTeam').includes('FictionalTeam'))
assert.throws(()=>scan(String.raw`{"duplicate":1,"dupli\u0063ate":2}`))
assert.throws(()=>scan('{"a":2,}'))
assert.throws(()=>scan('['.repeat(66)+'0'+']'.repeat(66)))
assert.throws(()=>scan('{"contact@example.org":"ok"}'))
const custom=scan(toJson({group:[{recordId:hidden}],reason:'keep'}),'','record_id')
assert.equal(JSON.parse(custom).reason,'keep')
assert.ok(!custom.includes(hidden))
for(const key of ['apiToken','x-api-key','user_password','session_token','X-Auth-Token','private_key','passphrase','authHeader','session_id']){
  const fixture=toJson({[key]:hidden})
  assert.ok(!scan(fixture).includes(hidden),'JSON not masked: '+key)
  assert.ok(!scan(fixture,'',key).includes(hidden))
}
const marker=JSON.parse(scan(String.raw`{"marker":"\u005bMASK-1]","token":"fake"}`))
assert.notEqual(marker.marker,marker.token,'Unicode-escaped literal marker collides with generated mask.')
console.log('Scrub review: nested redaction, explicit keys, custom rules, precision, duplicate rejection and validation passed.')
const kitRun=(jobs,bom,stock,alts='')=>kit.run(['job,model,units,priority\n'+jobs,'model,sku,per\n'+bom,'sku,stock,reserved\n'+stock,...(alts?['primary,alternate\n'+alts]:[])])
const sampleStock='P,10,1\nS,2,0\nQ,4,1'
const sampleBom='A,P,2\nA,Q,1'
for(const alts of ['P,P','P,Q','P,S\nQ,S','S,P','P,Z','P,S\nP,S','P,S\nS,P','P,A']){
  assert.throws(()=>kitRun('J,A,3,1',sampleBom,sampleStock,alts))
}
assert.throws(()=>kitRun('J,A,10000000,1','A,B,10000000\nB,P,10000000',sampleStock,'P,S'))
assert.throws(()=>kitRun('J,A,2,1','A,B,1\nB,A,1',sampleStock,'P,S'))
let seed=62
const draw=n=>((seed=Math.imul(seed,1664525)+1013904223>>>0)%n)
for(let trial=0;trial<500;trial++){
  const inventory=['P','S','Q','T'].map(s=>{const stock=draw(220);return [s,stock,draw(stock+1)]})
  const jobs=Array.from({length:2+draw(6)},(_,i)=>['J'+i,draw(2)?'X':'Y',draw(13)+1,draw(3)])
  const matrix=rows=>rows.map(row=>row.join(',')).join('\n')
  const bom='X,CORE,2\nX,P,1\nY,CORE,1\nY,Q,2\nCORE,P,2\nCORE,Q,1'
  const args=[matrix(jobs),bom,matrix(inventory)]
  const alt=kitRun(...args,'P,S\nQ,T'),base=kitRun(...args)
  const ledger=Object.fromEntries(inventory.map(([s,n,r])=>[s,n-r]))
  const project=(table)=>table.rows.map(row=>Object.fromEntries(table.headers.map((h,i)=>[h,row[i]])))
  const rows=project(alt),picks=project(alt.views[0])
  let complete=0,primaryOnly=0,substitutes=0
  for(const [job,model,units] of [...jobs].sort((a,b)=>a[3]-b[3])){
    const [p,q]=model==='X'?[5,2]:[2,3]
    const ready=Math.min(units,Math.floor((ledger.P+ledger.S)/p),Math.floor((ledger.Q+ledger.T)/q))
    complete+=ready
    primaryOnly+=Math.min(units,Math.floor(ledger.P/p),Math.floor(ledger.Q/q))
    for(const [sku,replacement,per] of [['P','S',p],['Q','T',q]]){
      const detail=rows.find(x=>x.工單號===job&&x.料號===sku)
      const pick=picks.find(x=>x.工單號===job&&x.主料===sku)
      const demand=units*per
      assert.equal(detail.可做台數,ready)
      assert.equal(detail.每台用量,per)
      assert.equal(pick.主料可用,ledger[sku])
      assert.equal(pick.替代可用,ledger[replacement])
      const main=Math.min(demand,ledger[sku]),extra=Math.min(demand-main,ledger[replacement])
      substitutes+=extra
      ledger[sku]-=main
      ledger[replacement]-=extra
      assert.equal(pick.主料餘量,ledger[sku])
      assert.equal(pick.替代餘量,ledger[replacement])
      assert.equal(pick.替代鎖料,extra)
      assert.equal(detail.本單鎖料,main+extra)
      assert.equal(detail.缺件,demand-main-extra)
      assert.equal(detail.分配後可用,ledger[sku]+ledger[replacement])
    }
  }
  assert.equal(Number(alt.stats[0][1].split('/')[0]),complete)
  assert.equal(Number(base.stats[0][1].split('/')[0]),primaryOnly)
  assert.ok(complete>=primaryOnly)
  assert.ok(alt.summary.includes('僅主料可做 '+primaryOnly+' 台'))
  assert.ok(alt.summary.includes('鎖定替代料 '+substitutes+' 件'))
}
console.log('Kit review: 500 seeded multi-level, shared-inventory and alternate ledgers, invalid mappings and overflow rejection passed.')
