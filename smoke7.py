from pathlib import Path
import sys,json
from playwright.sync_api import sync_playwright
channel=sys.argv[1] if len(sys.argv)>1 else __import__('os').environ.get('YC_BROWSER','msedge')
with sync_playwright() as p:
 b=p.chromium.launch(channel=channel,headless=True)
 t=b.new_page(offline=True,viewport={'width':390,'height':820})
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 t.set_default_timeout(3200)
 def load(folder):
  t.goto(Path(folder,'index.html').resolve().as_uri())
  assert not errors,errors
 def grab(selector):
  with t.expect_download() as dl:t.click(selector)
  return dl.value.path().read_text('utf-8-sig')
 def verify(title,needle):
  assert not t.inner_text('#error'),t.inner_text('#error')
  t.locator('.viewTabs').get_by_text(title,exact=True).click()
  out=grab('#save')
  assert needle in out,out[:500]
  assert t.evaluate('document.documentElement.scrollWidth<=innerWidth'),title
  print(channel,title,out.splitlines()[1][:110],flush=True)
  return out
 load('01-Reorder')
 verify('共用餘額改單','A12')
 load('05-Kit')
 assert '28' in verify('瓶頸合併請購','LED-G')
 load('03-Scrub')
 t.click('#empty')
 t.locator('#inputs textarea').first.fill('小王 demo@example.org 小王')
 t.click('#run')
 t.locator('.masked').evaluate('(a)=>a.setSelectionRange(0,2)')
 t.click('#maskSelection')
 assert '小王' not in t.input_value('.masked')
 t.locator('#result input[type=checkbox]').first.check()
 receipt=grab('#receipt')
 assert '小王' not in receipt and 'example' not in receipt
 assert json.loads(receipt)['finalPlaceholderCount']==3
 t.fill('.masked','new text')
 assert t.is_disabled('#receipt') and t.is_disabled('#save')
 load('04-Trace')
 t.click('#trendExample')
 out=verify('回歸定位','02-regression.csv')
 assert '250' in out and '末批未達門檻' in out
 summary=grab('#summary')
 assert 'catalog' not in summary and '02-regression' not in summary
 t.click('#showHistory')
 assert '345' in grab('#save')
 for field in t.locator('#inputs textarea').all():field.fill('method,path,status,time\nGET,/real,200,22')
 t.click('#run')
 assert '模擬' in t.inner_text('#error')
 t.click('#clearRuns')
 t.click('#run')
 assert not t.inner_text('#error')
 load('02-Metric')
 t.click('#seasonExample')
 out=verify('同月比較','網購')
 assert '平台' in out and '145' in out
 assert '同月比較' in grab('#metricPrint')
 t.click('#example')
 assert not t.is_checked('#seasonal')
 assert not errors,errors
 b.close()
