'use strict'
require('./runtime.js')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const metric=require('./02-Metric/app.js')
const {model}=require('./02-Metric/dashboard.js')
const render=(a,b,h)=>metric.run(['group,value\n'+a,'group,value\n'+b,h?'group,period,value\n'+h:''])
let seed=361
const rnd=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n
for(let iteration=0;iteration<200;iteration++){
 const rows=[],during=[]
 for(let i=0;i<32;i++){
  if(rnd(9)<4)continue
  const n=1+rnd(3)
  for(let j=0;j<n;j++)rows.push({group:'A',period:i,value:rnd(501)-250})
 }
 for(let i=0;i<37;i++)if(rnd(5)<4)rows.push({group:'B',period:i,value:rnd(501)-250})
 rows.push({group:'notCompared',period:100,value:7})
 const hist=rows.slice().reverse().map(r=>[r.group,'T'+r.period,r.value].join(',')).join('\n')
 const result=render('A,20.02\nB,42\nGone,0','A,10.02\nB,-1\nNew,0',hist)
 const dates=[]
 for(let i=0;i<37;i++){
  const atDate=rows.filter(r=>r.period===i)
  if(!atDate.length)continue
  const group=atDate.filter(r=>r.group==='A')
  if(group.length)during.push({period:'T'+i,index:dates.length,value:group.reduce((s,v)=>s+v.value,0),count:group.length})
  dates.push('T'+i)
 }
 assert.deepEqual(result.trends.periods,dates)
 const chart=model(result,'A')
 assert.deepEqual(chart.group.obs,during)
 assert.equal(chart.group.previous,20.02)
 assert.equal(chart.group.current,10.02)
 if(during.length>=5){
  const vals=during.map(r=>r.value).sort((a,b)=>a-b)
  const median=(vals[Math.floor((vals.length-1)/2)]+vals[Math.floor(vals.length/2)])/2
  assert.equal(chart.group.baseline,median)
  assert.equal(chart.group.vsBaseline,Math.round((10.02-median)*100)/100)
 }
 const expected=during.slice(-24)
 assert.equal(chart.points.length,expected.length+1)
 expected.forEach((obs,i)=>{
  assert.equal(chart.points[i].gap,!!i&&obs.index-expected[i-1].index!==1)
  assert.equal(chart.points[i].value,obs.value)
 })
 assert.equal(chart.points.at(-1).current,true)
 assert.equal(chart.points.at(-1).value,10.02)
 assert.equal(model(result,'Gone').group.current,null)
 assert.equal(model(result,'New').group.previous,null)
 assert.deepEqual(model(result,'Gone').points.map(r=>r.value),[0])
 assert.deepEqual(model(result,'New').points.map(r=>r.value),[0])
 assert.throws(()=>model(result,'notCompared'))
}
const sparse=Array.from({length:3500},(_,i)=>'G'+i+','+i)
const many=render(sparse.join('\n'),sparse.join('\n'),sparse.map((s,i)=>'G'+i+',T'+i+',1').join('\n'))
assert.equal(many.trends.periods.length,3500)
assert.equal(many.trends.groups.reduce((n,g)=>n+g.obs.length,0),3500)
const report=model(many,'G3478')
assert.equal(report.tables[1].rows.length,1000)
assert.equal(report.tables[1].rows[0][0],'G3478')
const dense=render('A,3','A,0',Array.from({length:1200},(_,i)=>'A,T'+i+','+i).join('\n'))
const latest=model(dense,'A')
assert.equal(latest.points.length,25)
assert.equal(latest.points[0].period,'T1176')
assert.equal(latest.tables[0].rows.length,1000)
assert.equal(latest.tables[0].rows[0][0],'T200')
assert.equal(latest.tables[0].total,1200)
console.log('Metric review: 200 sparse trend oracles, 3500 independent groups, missing vs zero, chart windows and report limits passed.')

const workbook=String.raw`
from io import BytesIO
from datetime import date
from openpyxl import Workbook
from playwright.sync_api import sync_playwright
def make(formula=False,hidden=False):
 w=Workbook()
 first=w.active;first.title='before'
 second=w.create_sheet('after')
 if hidden:second.sheet_state='hidden'
 for s,n in [(first,20),(second,25)]:
  s.append(['群組','細分','數值'])
  s.append(['Z','B',n])
  s.append(['Z','A',0 if not formula else '=1+2'])
 if not hidden:
  h=w.create_sheet('history')
  h.append(['群組','期間','數值'])
  for i in range(1,7):
   h.append(['Z',date(2026,i,1),i])
 b=BytesIO();w.save(b)
 return b.getvalue()
with sync_playwright() as p:
 b=p.chromium.launch(channel=__import__('os').environ.get('YC_BROWSER','msedge'),headless=True)
 t=b.new_page(offline=True)
 t.set_default_timeout(4000)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 t.set_content('<html><head></head><body><main></main></body></html>')
 for s in ('papaparse.min.js','runtime.js','02-Metric/exceljs.min.js','02-Metric/app.js','02-Metric/dashboard.js','02-Metric/workbook.js'):
  t.add_script_tag(path=s)
 t.evaluate('''()=>{const host=document.querySelector("main");window.bindWorkbook(host,(texts,names)=>{host.replaceChildren();window.metricDashboard(host,app.run(texts))})}''')
 def upload(data):
  t.set_input_files('#xlsx',dict(name='probe.xlsx',mimeType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer=data))
  t.wait_for_function('()=>/已讀取|匯入失敗/.test(document.querySelector("#bookStatus").textContent)')
 upload(make())
 t.select_option('#sheet1','0')
 t.click('#applyBook')
 assert '未替換' in t.inner_text('#bookStatus')
 t.select_option('#sheet1','1');t.click('#applyBook')
 assert '已載入' in t.inner_text('#bookStatus'),t.inner_text('#bookStatus')
 assert t.locator('circle').count()==7
 assert t.locator('circle').first.get_attribute('data-period')=='2026-01-01'
 assert t.locator('circle').last.get_attribute('data-value')=='25'
 original=t.inner_text('main')
 with t.expect_download() as f:t.click('#metricPrint')
 html=f.value.path().read_text(encoding='utf-8')
 assert '2026-01-01' in html and '細分貢獻' in html and '<script' not in html
 upload(make(formula=True))
 t.click('#applyBook')
 assert '未替換' in t.inner_text('#bookStatus')
 assert t.inner_text('main')==original
 upload(make(hidden=True))
 assert '匯入失敗' in t.inner_text('#bookStatus')
 assert t.inner_text('main')==original
 assert not errors,errors
 b.close()
print('Offline Edge: multi-sheet XLSX alias mapping, date periods, distinct sheet checks, formula/hidden sheet rejection, report HTML and retained results passed.')
`
if(process.argv.includes('--browser')){
 const p=spawnSync('python',['-X','utf8','-c',workbook],{cwd:__dirname,encoding:'utf8'})
 assert.equal(p.status,0,p.stderr||p.error?.message)
 process.stdout.write(p.stdout)
}
