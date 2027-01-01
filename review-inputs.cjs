'use strict'
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
require('./runtime.js')
const metric=require('./02-Metric/app.js')
const scrub=require('./03-Scrub/app.js')
const seedRows='region,amount\nNorth,2\nSouth,-1\nGone,1'
const nowRows='region,amount\nNorth,2\nSouth,-1\nNew,1'
const histRows='region,date,amount\n'+
 Array.from({length:6},(_,j)=>['North,'+j+',0.01','North,'+j+',0.99','South,'+j+','+[-7,-3,-1,-1,1,3][j]].join('\n')).join('\n')
const reviewed=metric.run([seedRows,nowRows,histRows])
const inspect=g=>Object.fromEntries(reviewed.headers.map((k,i)=>[k,reviewed.rows.find(a=>a[0]===g)[i]]))
assert.equal(inspect('North').狀態,'持平')
assert.equal(inspect('North').覆核,'是')
assert.equal(inspect('North').歷史中位數,1)
assert.equal(inspect('North').歷史期數,6)
assert.equal(inspect('South').歷史中位數,-1)
assert.equal(inspect('South').MAD,2)
assert.equal(inspect('Gone').歷史判定,'本期缺席')
assert.equal(inspect('New').歷史判定,'無歷史')
assert.equal(Object.fromEntries(reviewed.stats).歷史異常群組,1)
assert.deepEqual(metric.run([seedRows,nowRows]),metric.run([seedRows,nowRows,'   ']))
assert.throws(()=>metric.run([seedRows,nowRows,histRows+'\nNorth,,10']))
assert.throws(()=>metric.run([seedRows,nowRows,histRows],{zLimit:-1}))
let seed=482
const rnd=n=>((seed=Math.imul(seed,1664525)+1013904223>>>0)%n)
function midpoint(a){
 const v=[...a].sort((x,y)=>x-y)
 return (v[Math.floor((v.length-1)/2)]+v[Math.floor(v.length/2)])/2
}
for(let j=0;j<300;j++){
 const values=Array.from({length:5+rnd(12)},()=>rnd(120)-60)
 const center=midpoint(values),mad=midpoint(values.map(v=>Math.abs(v-center)))
 const value=rnd(300)-150, limit=1+rnd(7)
 const flag=mad?Math.abs(value-center)>=1.4826*mad*limit:value<Math.min(...values)||value>Math.max(...values)
 const text='group,value\nX,'+value
 const baseline='group,value,period\n'+values.map((v,i)=>'X,'+v+',T'+i).join('\n')
 const out=metric.run([text,text,baseline],{zLimit:limit})
 assert.equal(out.flags[0],flag)
 assert.equal(out.rows[0][out.headers.indexOf('歷史中位數')],center)
 assert.equal(out.rows[0][out.headers.indexOf('MAD')],mad)
}
for(const text of ['token=demo-only','https://guest:sample-key@example.test/a','?sig=sampletoken','https://sample.test/x?key=this-is-fake','eyJaaaaaaa.abcdefg.sample-only','password: |\n  value\n  data','new@example.org','+886 912-345-678','Project-ABC']){
 const extras='Project-ABC'
 const first=scrub.run(['user@example.org',extras]).masked
 assert.equal(scrub.audit(first,extras).length,0)
 const changed=first+'\n'+text
 assert.ok(scrub.audit(changed,extras).length>=1)
 const remasked=scrub.run([changed,extras],true).masked
 assert.equal(scrub.audit(remasked,extras).length,0)
 assert.ok(!remasked.includes(text))
}
assert.ok(scrub.audit('password=[MASK-1]unexpected').length)
assert.equal(scrub.audit('safe [MASK-1]\npassword=[MASK-2]').length,0)
assert.throws(()=>scrub.audit('   '))
console.log('Independent checks passed: 300 metric history scenarios, aliases, malformed rows, changes and scrub draft rechecks.')

// Run source scripts in a fresh offline page, independently of the generated bundles.
const browserTest=String.raw`
from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as p:
 b=p.chromium.launch(channel=__import__('os').environ.get('YC_BROWSER','msedge'),headless=True)
 t=b.new_page(offline=True)
 t.set_default_timeout(3000)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 t.set_content('<body data-mode="scrub"><main id="main"><h1 id="title"></h1><p id="desc"></p><button id="example"></button><button id="empty"></button><div id="inputs"></div><div id="controls"></div><div id="error"></div><div id="result"></div></main></body>')
 for fn in ['papaparse.min.js','runtime.js','03-Scrub/app.js','ui.js']:
  t.add_script_tag(path=fn)
 assert not errors,errors
 draft=t.locator('textarea.masked')
 confirm=t.locator('#result input[type=checkbox]').first
 save=t.locator('#save')
 assert save.is_disabled()
 confirm.check()
 assert save.is_enabled()
 draft.fill(draft.input_value()+'\nowner=canary@example.org')
 assert save.is_disabled() and confirm.is_disabled() and not confirm.is_checked()
 t.click('#audit')
 assert save.is_disabled() and confirm.is_disabled()
 t.click('#remask')
 assert save.is_disabled() and not confirm.is_disabled()
 assert 'canary@example.org' not in draft.input_value()
 confirm.check()
 with t.expect_download() as data:save.click()
 assert data.value.path().read_text(encoding='utf-8')==draft.input_value()
 draft.fill('   ')
 t.click('#audit')
 assert confirm.is_disabled() and save.is_disabled()
 t.locator('#inputs textarea').first.fill('another test')
 assert draft.count()==0 and save.count()==0
 assert not errors,errors
 b.close()
print('Offline Edge: draft invalidation, audit, re-mask, confirmation, actual download bytes, and raw-input reset passed.')
`
if(process.argv.includes('--browser')){
 const p=spawnSync('python',['-X','utf8','-c',browserTest],{cwd:__dirname,encoding:'utf8'})
 assert.equal(p.status,0,p.stderr||p.error?.message)
 process.stdout.write(p.stdout)
}
