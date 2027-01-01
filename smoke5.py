from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from openpyxl import Workbook
from io import BytesIO
with sync_playwright() as p:
 b=p.chromium.launch(channel=__import__('os').environ.get('YC_BROWSER','msedge'),headless=True)
 t=b.new_page(offline=True)
 t.set_default_timeout(12000)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 t.goto(Path('02-Metric/index.html').resolve().as_uri())
 t.set_input_files('#xlsx','02-Metric/metric-example.xlsx')
 t.click('#applyBook')
 expect(t.locator('#bookStatus')).to_contain_text('已載入')
 t.select_option('#metricGroup',label='南區')
 with t.expect_download() as dl:t.click('#metricPrint')
 assert '<script' not in dl.value.path().read_text('utf8').lower()
 w=Workbook(write_only=True)
 for i,name in enumerate(['前期','本期']):
  s=w.create_sheet(name)
  s.append(['group','segment','value'])
  for j in range(20000):s.append(['G'+str(j%10),'A',1+i])
 buf=BytesIO()
 w.save(buf)
 t.set_input_files('#xlsx',dict(name='large.xlsx',mimeType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer=buf.getvalue()))
 t.click('#applyBook')
 print(t.inner_text('#bookStatus'),t.locator('strong').all_text_contents(),flush=True)
 assert '已載入' in t.inner_text('#bookStatus')
 assert '40000' in t.inner_text('#result').replace(',','')
 previous=t.inner_text('#result')
 t.set_input_files('#xlsx',dict(name='bad.xlsx',mimeType='application/octet-stream',buffer=b'invalid workbook'))
 expect(t.locator('#bookStatus')).to_contain_text('匯入失敗')
 assert t.inner_text('#result')==previous
 print('Invalid workbook preserved previous result')
 folder=Path('04-Trace')
 t.goto((folder/'index.html').resolve().as_uri())
 t.select_option('#kind','paired')
 files=[folder/'otlp-before.json',folder/'otlp-after.json']
 for i,f in enumerate(files):t.locator('#inputs input[type=file]').nth(i).set_input_files(f)
 t.set_input_files('#runs',files)
 expect(t.locator('#runStatus')).to_contain_text('已加入')
 t.click('#run')
 expect(t.locator('#trendList .trendRow')).to_have_count(4)
 assert not errors,errors
 print('Excel 2 x 20000, report and four OTLP batches OK')
 b.close()
