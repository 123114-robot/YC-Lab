from pathlib import Path
from playwright.sync_api import sync_playwright
import sys
channel=sys.argv[1] if len(sys.argv)>1 else __import__('os').environ.get('YC_BROWSER','msedge')
print('Offline browser',channel)
with sync_playwright() as p:
 b=p.chromium.launch(channel=channel,headless=True)
 t=b.new_page(offline=True,viewport={'width':390,'height':840})
 t.set_default_timeout(3000)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 def load(folder):
  t.goto(Path(folder,'index.html').resolve().as_uri())
  assert not errors,errors
 def export(title,expected):
  t.locator('.viewTabs').get_by_text(title,exact=True).click()
  with t.expect_download() as dl:t.click('#save')
  content=dl.value.path().read_text('utf-8-sig')
  assert expected in content,content[:160]
  assert t.evaluate('document.documentElement.scrollWidth<=innerWidth'),title
  print(title,'OK')
  return content
 load('01-Reorder')
 export('到貨缺口處置','A12')
 load('05-Kit')
 export('瓶頸補料順序','LED-G')
 load('02-Metric')
 t.click('#openEvidence')
 export('歷史異常覆核','參考上限')
 t.click('#empty')
 for i,text in enumerate(['group,value\nA,5','group,value\nA,50','group,period,value\n'+'\n'.join('A,P%d,5'%j for j in range(6))]):
  t.locator('#inputs textarea').nth(i).fill(text)
 t.click('#run')
 assert not t.locator('#metricDetail,.bars').count()
 assert 'MAD' in export('歷史異常覆核','A,')
 load('04-Trace')
 t.click('#pairExample')
 assert not t.inner_text('#error'),t.inner_text('#error')
 output=export('雙端核對','503')
 assert '/orders' not in output
 t.click('#showHistory')
 assert t.locator('.viewTabs [aria-pressed=true]').inner_text()=='歷次趨勢'
 load('03-Scrub')
 t.click('#empty')
 t.check('#lineMode')
 field=t.locator('#inputs textarea').first
 field.fill('{"token":"dummy"}\n{"id":2}')
 t.click('#run')
 assert 'dummy' not in t.input_value('.masked')
 t.locator('#result input[type=checkbox]').first.check()
 with t.expect_download() as d:t.click('#save')
 assert d.value.suggested_filename=='reviewed.jsonl'
 field.fill('{"token":"dummy"}\nbad')
 t.click('#run')
 assert not t.locator('#save,.masked').count() and '第 2 行' in t.inner_text('#error')
 assert not errors,errors
 print('JSONL download and invalidation OK')
 t.close()
 t=b.new_page(offline=True,accept_downloads=False)
 t.set_default_timeout(3500)
 t.on('pageerror',lambda e:errors.append(str(e)))
 load('03-Scrub')
 t.click('#empty')
 t.check('#lineMode')
 t.locator('#inputs input[type=file]').first.set_input_files(dict(name='private-fixture.jsonl',mimeType='text/plain',buffer=b'{"token":"temp-canary"}'))
 t.wait_for_function("document.querySelector('#mark0').textContent==='private-fixture.jsonl'")
 t.click('#run')
 t.locator('#result input[type=checkbox]').first.check()
 with t.expect_download() as reject:t.click('#save')
 assert reject.value.failure()
 assert 'temp-canary' not in t.input_value('.masked')
 t.click('#empty')
 assert not t.locator('#result *').count()
 assert not any(t.locator('#inputs textarea').evaluate_all('els=>els.map(e=>e.value)'))
 assert 'private-fixture' not in t.inner_text('body')
 assert not t.evaluate("Array.from(document.querySelectorAll('input[type=file]')).some(i=>i.files.length)")
 t.reload()
 assert 'temp-canary' not in t.locator('#inputs textarea').first.input_value()
 assert not errors,errors
 print('Blocked download, clear and reload checks OK')
 b.close()
