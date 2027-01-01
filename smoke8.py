from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import json,sys
with sync_playwright() as p:
 channel=sys.argv[1] if len(sys.argv)>1 else __import__('os').environ.get('YC_BROWSER','msedge')
 b=p.chromium.launch(channel=channel,headless=True)
 t=b.new_page(offline=True,viewport={'width':390,'height':820})
 t.set_default_timeout(4500)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 def load(folder):
  t.goto(Path(folder,'index.html').resolve().as_uri())
  assert not errors,errors
 def click(s):t.click('#'+s)
 def grab(s):
  with t.expect_download() as d:click(s)
  return d.value.path().read_text('utf-8-sig')
 def data(name,text):return dict(name=name,mimeType='application/json',buffer=text.encode())
 def width():
  assert t.evaluate('document.documentElement.scrollWidth<=innerWidth'),t.url
 load('02-Metric')
 t.click('#metricAudit summary')
 sel=t.locator('#auditList select').first
 sel.select_option(label='調查中')
 t.locator('#auditList input').first.fill('private-note')
 status=grab('auditSave')
 sel.select_option(label='已排除')
 t.set_input_files('#auditLoad',data('cases.json',status))
 expect(sel).to_have_value('調查中')
 t.click('#metricCorr summary')
 click('corrDemo')
 expect(t.locator('#corrTable tbody tr')).to_have_count(6)
 assert '常數' in grab('corrSave')
 assert '另附指標表' not in grab('metricWeekly')
 t.fill('#corrText','metric,period,value\nA,1,1\nA,2,2\nA,3,3\nB,3,1\nB,1,3\nB,2,2')
 click('corrRun')
 weekly=grab('metricWeekly')
 assert 'private-note' not in weekly and 'r=-1' in weekly and '調查中 1' in weekly
 click('corrLagDemo')
 assert t.input_value('#corrLag')=='1'
 shifted=grab('corrSave')
 print(shifted.splitlines()[:2])
 assert '訪客' in shifted and '訂單' in shifted and '11' in shifted
 width()
 print('Metric status roundtrip, private notes, weekly and correlation OK',flush=True)
 load('04-Trace')
 click('trendExample')
 click('showPersistence')
 assert '短暫後恢復' in grab('save')
 archive=grab('archiveSave')
 assert 'catalog' not in archive and 'regression.csv' not in archive
 click('empty')
 t.set_input_files('#archiveFile',data('trace.json',archive))
 expect(t.locator('#toVersion option')).to_have_count(4)
 t.select_option('#toVersion','2')
 click('compareVersions')
 expect(t.locator('#trendOverview .trendRow')).to_have_count(2)
 assert '250' in grab('summary') or '1 / 1' in t.inner_text('#trendOverview')
 width()
 t.set_input_files('#runs',data('extra.csv','method,path,status,time\nGET,/other,200,1'))
 expect(t.locator('#archiveStatus')).to_contain_text('清空')
 click('clearRuns')
 assert not any(t.locator('#inputs textarea').evaluate_all('els=>els.map(e=>e.value)'))
 print('Trace sanitized archive restored, versions 1-3, regression visible',flush=True)
 for directory in ['01-Reorder','05-Kit','03-Scrub']:
  load(directory)
  if not t.locator('#portable').evaluate('el=>el.open'):t.click('#portable summary')
  profile=grab('saveProfile')
  if directory=='03-Scrub':
   assert 'example.org' not in profile
   t.set_input_files('#batchFiles',[data('secret.txt','qa@example.org'),data('b.txt','OK')])
   expect(t.locator('#batchOpen0')).to_be_visible()
   assert 'secret.txt' not in t.inner_text('#batchRows') and not t.locator('#batchReport').count()
   click('batchOpen0')
   assert t.is_disabled('#save')
   t.locator('#result input[type=checkbox]').first.check()
   assert 'qa@example.org' not in grab('save')
   expect(t.locator('#batchProgress')).to_contain_text('1 / 2')
   grab('save')
   expect(t.locator('#batchProgress')).to_contain_text('1 / 2')
  else:
   project=grab('saveProject')
   click('empty')
   t.set_input_files('#openPortable',data('project.json',project))
   expect(t.locator('#result strong').first).to_be_visible()
   t.set_input_files('#batchFiles',[data('one.json',project),data('two.json',project)])
   expect(t.locator('#batchReport')).to_be_visible()
   assert len(json.loads(grab('batchReport')))==2
   t.select_option('#batchBaseline','1')
   assert all(x['baseline']==2 for x in json.loads(grab('batchReport')))
  width()
  print(directory,'profile and batch OK',flush=True)
 assert not errors,errors
 b.close()
