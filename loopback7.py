"""Loopback HTTP integration. No production data or external network."""
from http.server import BaseHTTPRequestHandler,HTTPServer
from threading import Thread
from http.client import HTTPConnection
from time import perf_counter,sleep
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  if self.server.slow:sleep(.24)
  self.send_response(503 if self.server.fail else 200)
  self.end_headers()
with HTTPServer(('127.0.0.1',0),Handler) as server:
 Thread(target=server.serve_forever,daemon=True).start()
 def batch(name,slow=False):
  rows=['method,path,status,time']
  for i in range(25):
   server.slow=slow and i<4
   server.fail=slow and i<2
   c=HTTPConnection(*server.server_address,timeout=3)
   start=perf_counter()
   c.request('GET','/probe')
   r=c.getresponse()
   r.read()
   rows.append('GET,/probe,%d,%.3f'%(r.status,(perf_counter()-start)*1000))
   c.close()
  return dict(name=name+'.csv',mimeType='text/csv',buffer='\n'.join(rows).encode())
 base,mid,end=batch('base'),batch('slow',True),batch('end')
 server.shutdown()
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 t=b.new_page(offline=True)
 t.set_default_timeout(4000)
 t.goto(Path('04-Trace/index.html').resolve().as_uri())
 t.click('#empty')
 for i,f in enumerate([base,end]):t.locator('#inputs input[type=file]').nth(i).set_input_files(f)
 t.set_input_files('#runs',mid)
 expect(t.locator('#runStatus')).to_contain_text('已加入')
 t.click('#run')
 t.click('#showBreaches')
 with t.expect_download() as dl:t.click('#save')
 row=dl.value.path().read_text('utf-8-sig').splitlines()[1]
 print('75 loopback HTTP calls with injected delay and 503 responses:',row)
 assert '末批未達門檻,slow.csv' in row and 'P95、錯誤率' in row
 t.click('#clearRuns')
 t.click('#run')
 assert not t.locator('#showBreaches').count()
 b.close()
