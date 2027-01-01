'use strict'
require('./runtime.js')
const assert=require('node:assert/strict')
const {pack,validate,batchMask}=require('./portable.js')
const {spawnSync}=require('node:child_process')
const scrub=require('./03-Scrub/app.js')
const canary='PRIVATE-CANARY'
for(const format of ['text','json','jsonl']){
 const preset=pack(scrub,'scrub','profile',[canary,canary],{privateFields:canary},format)
 assert.deepEqual(Object.keys(preset).sort(),['schema','mode','kind','format'].sort())
 assert.equal(JSON.stringify(preset).includes(canary),false)
 assert.throws(()=>validate(scrub,'scrub',{...preset,inputs:[canary]}))
 assert.throws(()=>pack(scrub,'scrub','project',[canary],{},format))
 const count=batchMask(scrub,format==='text'?'token='+canary:JSON.stringify({token:canary}),format,'','')
 assert.equal(count,1)
}
for(const [folder,mode] of [['01-Reorder','reorder'],['05-Kit','kit']]){
 const app=require('./'+folder+'/app.js')
 const values=app.inputs.map(i=>i.sample),opts=Object.fromEntries(app.options.map(o=>[o.key,o.value]))
 const project=pack(app,mode,'project',values,opts,null,true)
 const restored=validate(app,mode,JSON.parse(JSON.stringify(project)))
 assert.deepEqual(app.run(restored.inputs,restored.settings),app.run(values,opts))
 assert.throws(()=>validate(app,mode,{...project,inputs:values.slice(1)}))
 assert.throws(()=>validate(app,mode,{...project,inputs:values.map(()=>'\0')}))
 assert.throws(()=>validate(app,mode,{...project,mode:'scrub'}))
 assert.throws(()=>validate(app,mode,{...project,settings:{...opts,unknown:5}}))
 assert.throws(()=>validate(app,mode,{...project,schema:'xxx'}))
 const profile=pack(app,mode,'profile',values,opts)
 assert.equal(profile.inputs,undefined)
 if(mode==='kit')assert.deepEqual(profile.rules,values.slice(3))
 else{
  assert.deepEqual(profile.settings,opts)
  for(const bad of [{budget:-2},{orderFee:-1},{windowDays:1.5},{budget:'0.00001'}])assert.throws(()=>pack(app,mode,'profile',values,{...opts,...bad}))
 }
}
console.log('Portable data checks: project round trip, profiles, malformed projects, mode isolation, Scrub no-content profiles/counts passed.')
const browser=String.raw`
import json
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
with sync_playwright() as p:
 b=p.chromium.launch(channel=__import__('os').environ.get('YC_BROWSER','msedge'),headless=True)
 t=b.new_page(offline=True)
 t.set_default_timeout(5000)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 def take(id):
  with t.expect_download() as dl:t.click('#'+id)
  return dl.value.path().read_bytes()
 def file(data,name='data.json'):
  return dict(name=name,mimeType='application/json',buffer=data)
 for folder,mode in [('01-Reorder','reorder'),('05-Kit','kit'),('03-Scrub','scrub')]:
  t.goto('about:blank')
  t.set_content('<body data-mode="'+mode+'"><main id="main"><h1 id="title"></h1><p id="desc"></p><button id="example"></button><button id="empty"></button><div id="inputs"></div><div id="controls"></div><div id="error"></div><div id="result"></div></main></body>')
  for script in (([] if mode=='scrub' else ['papaparse.min.js','runtime.js'])+[folder+'/app.js','portable.js']):
   t.add_script_tag(path=script)
  ui=Path('ui.js').read_text(encoding='utf-8-sig')
  assert 'bindPortable' in ui
  t.add_script_tag(content=ui)
  assert not errors,errors
  t.click('#portable summary')
  if mode=='scrub':
   raw=b'{"password":"DATA-CANARY","visible":true}'
   t.click('#jsonMode')
   t.fill('#fields','marker')
   t.locator('#inputs textarea').last.fill('TERM-CANARY')
   t.locator('#inputs textarea').first.fill(raw.decode())
   profile=take('saveProfile')
   assert b'CANARY' not in profile and b'marker' not in profile
   assert t.locator('#saveProject').count()==0
   t.set_input_files('#batchFiles',[file(raw,'NAME-CANARY.json'),file(b'broken')])
   expect(t.locator('#portableStatus')).to_contain_text('成功 1')
   assert 'CANARY' not in t.inner_text('#batchRows')
   assert t.locator('#batchReport').count()==0
   t.click('#batchOpen0')
   assert t.is_disabled('#save')
   t.locator('#result input[type=checkbox]').first.check()
   masked=take('save')
   assert b'CANARY' not in masked and json.loads(masked)['visible']
   t.click('#empty')
   assert not t.inner_text('#batchRows')
   t.set_input_files('#openPortable',file(profile))
   expect(t.locator('#jsonMode')).to_be_checked()
   assert t.locator('#inputs textarea').first.input_value()==''
  else:
   project=take('saveProject')
   original=t.locator('#inputs textarea').first.input_value()
   profile=take('saveProfile')
   t.click('#empty')
   t.set_input_files('#openPortable',file(project))
   expect(t.locator('#inputs textarea').first).to_have_value(original)
   t.set_input_files('#openPortable',file(b'{"schema":"wrong"}'))
   expect(t.locator('#portableStatus')).to_contain_text('請選擇')
   assert t.locator('#inputs textarea').first.input_value()==original
   t.set_input_files('#batchFiles',[file(project),file(profile),file(project)])
   expect(t.locator('#portableStatus')).to_contain_text('成功 2')
   assert [r['ok'] for r in json.loads(take('batchReport'))]==[True,False,True]
   t.click('#batchOpen2')
   assert t.locator('#inputs textarea').first.input_value()==original
   t.click('#clearBatch')
   assert not t.inner_text('#batchRows')
  assert not errors,errors
 b.close()
print('Offline Edge: three tools, valid/invalid batch files, restored settings, Scrub anonymous queue and manual review gate passed.')
`
if(process.argv.includes('--browser')){
 const p=spawnSync('python',['-X','utf8','-c',browser],{cwd:__dirname,encoding:'utf8'})
 assert.equal(p.status,0,p.stderr||p.error?.message)
 process.stdout.write(p.stdout)
}
