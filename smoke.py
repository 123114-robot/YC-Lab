from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import csv,json
with sync_playwright() as p:
 b=p.chromium.launch(channel=__import__('os').environ.get('YC_BROWSER','msedge'),headless=True)
 t=b.new_page(offline=True)
 t.set_default_timeout(3500)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 def load(path):
  t.goto(path.resolve().as_uri())
  assert not errors,errors
 def dl():
  with t.expect_download() as event:t.click('#save')
  return event.value.path().read_text(encoding='utf-8-sig')
 load(Path('index.html'))
 assert t.locator('a.go').count()==5
 for folder in sorted(Path('.').glob('0*-*')):
  load(folder/'index.html')
  mode=folder.name[3:].lower()
  before=t.inner_text('#result')
  assert before,t.inner_text('#error')
  print(mode,t.locator('strong').all_text_contents(),flush=True)
  files=sorted(folder.glob('sample-*'))
  t.click('#empty')
  t.click('#run')
  assert t.inner_text('#error')
  assert not t.inner_text('#result')
  for i,f in enumerate(files):
   t.locator('#inputs input[type=file]').nth(i).set_input_files(f)
   expect(t.locator('#mark'+str(i))).to_have_text(f.name)
  t.click('#run')
  assert t.inner_text('#result')==before,t.inner_text('#error')
  for w in [390,1366]:
   t.set_viewport_size(dict(width=w,height=850))
   assert t.evaluate('document.documentElement.scrollWidth<=innerWidth'),mode
  t.locator('.dataPane th button').first.click()
  if mode=='scrub':
   assert t.is_disabled('#save')
   t.locator('#result input[type=checkbox]').first.check()
   result=dl()
   assert '[MASK-' in result and 'example.org' not in result and '柏木組' not in result
   t.locator('.masked').fill('edited')
   assert t.is_disabled('#save')
  else:
   report=list(csv.reader(dl().splitlines()))
   assert len(report)>1 and len(report[0])==len(report[1])
   t.locator('input[type=search]').fill('zz_nonexistent_zzz')
   assert t.is_disabled('#save')
   t.locator('input[type=search]').fill('')
   t.locator('#result input[type=checkbox]').check()
   assert t.locator('.dataPane tbody tr:not(.flag)').count()==0
   if mode=='metric':
    t.locator('.inputs textarea').first.fill('group\tsegment\tvalue\n=demo\ttest\t100\nX\ttest\t20')
    t.click('#run')
    assert "'=demo" in dl()
   if mode=='trace':
    data=dict(log=dict(entries=[dict(time=123.456,request=dict(method='GET',url='https://example.org/demo?sensitive=true',headers=['secret']),response=dict(status=200))]))
    t.locator('#inputs input[type=file]').first.set_input_files(dict(name='test.har',mimeType='application/json',buffer=json.dumps(data).encode()))
    expect(t.locator('#mark0')).to_have_text('test.har')
    field=t.locator('.inputs textarea').first.input_value()
    assert '123.456' in field and '/demo' in field and 'secret' not in field and 'sensitive' not in field
  t.locator('.inputs textarea').first.fill('')
  assert t.locator('#save').count()==0
  t.click('#example')
  assert t.inner_text('#result')==before
  if mode!='scrub':
   t.click('#columns')
   assert t.locator('.dataPane th').count()==len(report[0])
   t.click('#columns')
  if mode in ('reorder','metric'):
   t.get_by_role('button',name='略過選填').first.click()
   t.click('#run')
   assert not t.inner_text('#error')
   t.click('#example')
   first=t.locator('#inputs textarea').first
   first.fill(first.input_value()+'\n')
   assert not t.locator('#inputs textarea').last.input_value()
   t.click('#run')
   if mode=='metric':
    assert t.is_visible('#confirmMix') and t.locator('#save').count()==0
    t.check('#confirmMix')
    t.click('#run')
    assert '包含部分範例' in t.inner_text('#result')
   assert not t.inner_text('#error')
   t.click('#example')
   if mode=='metric':
    assert '偏離固定值' in t.inner_text('#result')
   else:
    assert '7 日均' in t.inner_text('#result')
    t.locator('#controls input[type=number]').nth(1).fill('8')
    t.click('#run')
    assert '缺少' in t.inner_text('#error')
  if mode=='trace':
   assert '耗時增加' in t.inner_text('#result')
   t.locator('#controls input[type=number]').nth(1).fill('300')
   t.click('#run')
   assert '耗時增加' not in t.inner_text('#result')
  if mode=='kit':
   assert 'CORE' in t.inner_text('#result')
   t.click('#empty')
   for field,value in zip(t.locator('#inputs textarea').all(),['job,model,units,priority\nJ,A,1,1','model,sku,per\nA,B,1\nB,A,1','sku,stock,reserved\nX,1,0']):field.fill(value)
   t.click('#run')
   assert '循環' in t.inner_text('#error')
  if mode=='scrub':
   draft=t.locator('textarea.masked')
   draft.fill(draft.input_value()+'\ncanary@example.org')
   t.click('#audit')
   assert t.is_disabled('#save') and '候選' in t.inner_text('.audit')
   t.click('#remask')
   assert '[MASK-6]' in draft.input_value()
   t.locator('#result input[type=checkbox]').first.check()
   assert 'canary' not in dl()
  t.click('#example')
  if mode=='scrub':
   t.click('#jsonExample')
   d=t.locator('.masked')
   obj=json.loads(d.input_value())
   assert obj['ok'] and obj['customerId']=='[MASK-1]' and 'demo-value' not in d.input_value()
   t.locator('#result input[type=checkbox]').first.check()
   assert json.loads(dl())==obj
   d.fill('{')
   t.click('#audit')
   assert t.is_disabled('#save')
   d.fill('{"password":"fake"}')
   t.click('#remask')
   assert 'fake' not in d.input_value()
   t.fill('#fields','profile')
   assert not t.inner_text('#result')
  else:
   with t.expect_download() as event:t.click('#summary')
   summary=event.value.path().read_text(encoding='utf8')
   assert summary==t.locator('.brief').text_content()
   t.click('#view1')
   extended=list(csv.reader(dl().splitlines()))
   assert len(extended)>1
   if mode in ('trace','metric'):
    if mode=='metric':t.click('#view0')
    t.locator('.drill').last.click()
    assert t.is_visible('#resetScope')
    assert t.locator('.dataPane tbody tr').count()>=1
    t.click('#view1')
   if mode=='kit':
    assert any(r[8]=='MCU-01B' and r[10]=='5' for r in extended[1:])
   if mode=='reorder':
    assert extended[1][1:3]==['東廠','優先洽詢']
   if mode=='metric':
    assert '南區' in summary and '組內抵消 4000' in summary
    t.locator('.bars').filter(has_text='南區').click()
    report=list(csv.reader(dl().splitlines()))
    assert sorted(int(r[5]) for r in report[1:])==[-4000,4000]
    t.click('#resetScope')
    assert len(list(csv.reader(dl().splitlines())))==len(extended)
   if mode=='trace':
    assert '小樣本' in summary and '/cart' not in summary
    t.locator('.bars').filter(has_text='/cart').click()
    report=list(csv.reader(dl().splitlines()))
    assert len(report)==3 and all(r[4]=='/cart' for r in report[1:])
    t.click('#resetScope')
    t.click('#empty')
    for j,name in enumerate(['perf-before.csv','perf-after.csv']):
     t.locator('#inputs input[type=file]').nth(j).set_input_files(folder/name)
     expect(t.locator('#mark'+str(j))).to_have_text(name)
    t.click('#run')
    t.click('#view1')
    out=list(csv.reader(dl().splitlines()))[1]
    assert out[2]=='P95 變慢、錯誤率上升' and out[14:18]==['95','305','210','—'],out
   t.set_viewport_size(dict(width=360,height=780))
   assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
   t.set_viewport_size(dict(width=1366,height=850))
  assert not errors,errors
 print('v0.4: all extra views, scoped exports, summary downloads, 100-call P95 and error gates, substitute picks, quotes and JSON recheck passed')
 print('v0.3 controls, drop optional inputs, mixed sample confirmation, historical flags, BOM cycles, HAR latency, re-scan and re-mask passed')
 print('All 5 offline pages: sample file imports, invalid inputs, sorting, filtering or review, downloads, restore and responsive widths passed')
 b.close()
