'use strict'
function localizeTraceHistory(keys,runs,args={}){
 const rows=[],flags=[]
 const latency=Number(args.p95Ms??200),errorLimit=Number(args.errorPoints??5)
 const pct=n=>Math.round(n*1e6)/1e6
 let firstBreach=null,affected=0,unknown=0
 for(const key of keys){
  const samples=runs.map(({data,col,name},index)=>{
   const r=data.get(key)
   if(!r||!r[3+col])return null
   return {name,index,n:r[3+col],errors:r[5+col],timed:r[10+col],p95:r[14+col]}
  })
  const base=samples[0],later=samples.slice(1)
  let first=null,worstTime=null,worstErrors=null,breaches=0,latest=null
  if(base)for(const s of later){
   if(!s)continue
   const timed=base.timed>0&&s.timed>0
   const ms=timed?pct(s.p95-base.p95):null
   const numerator=100*(s.errors*base.n-base.errors*s.n),denominator=base.n*s.n
   const hit=[]
   if(timed&&ms>=latency)hit.push('P95')
   if(numerator>=errorLimit*denominator)hit.push('錯誤率')
   if(timed&&(!worstTime||ms>worstTime.value))worstTime={name:s.name,value:ms}
   if(!worstErrors||numerator/denominator>worstErrors.value)worstErrors={name:s.name,value:numerator/denominator}
   if(hit.length){
    breaches++
    first??={...s,reason:hit.join('、')}
    if(firstBreach===null||s.index<firstBreach)firstBreach=s.index
   }
   if(s.index===runs.length-1)latest=hit.length?'末批達門檻':!timed?'末批缺計時':'末批未達門檻'
  }
  if(first)affected++
  const missing=samples.filter(s=>!s).length
  const untimed=samples.filter(s=>s&&!s.timed).length
  const partial=samples.some(s=>s&&s.timed>0&&s.timed<s.n)
  const small=samples.some(s=>s&&(s.n<20||s.timed>0&&s.timed<20))
  const quality=[missing&&('缺 '+missing+' 批請求'),untimed&&('缺 '+untimed+' 批計時'),partial&&'部分計時缺值',small&&'小樣本'].filter(Boolean)
  if(!base||!worstErrors)unknown++
  rows.push([key,!base?'基準無請求':latest||'末批無請求',first?.name??'—',first?.reason??'—',breaches,
   worstTime?.name??'—',worstTime?.value??'—',worstErrors?.name??'—',worstErrors?pct(worstErrors.value):'—',quality.join('、')||'完整'])
  flags.push(!!first||!!missing||!!untimed)
 }
 const summary='歷次回歸定位｜'+(runs.length-1)+' 批對照同一預期基準，'+affected+' 個端點曾達門檻。'+
  (firstBreach!==null?'最早發生於第 '+firstBreach+' 個對照批次。':'')+
  (unknown?'有 '+unknown+' 個端點缺基準或後續請求。':'')
 const view={title:'回歸定位',headers:['端點','末批狀態','首次達門檻批次','首次原因','達門檻批數','最大P95差批次','最大P95差(毫秒)','最大錯誤率差批次','最大錯誤率差(百分點)','資料提醒'],rows,flags,
  note:'每批均與預期基準相比。P95 增加至少 '+latency+' 毫秒或錯誤率上升至少 '+errorLimit+' 個百分點即達門檻。同分列最早批次，差值為負代表改善。無請求或無計時不補零，仍會檢查可比較的錯誤率。標記曾達門檻或缺整批請求或計時的列。檔名順序不代表實際發生時間。'}
 return {view,summary}
}
function historyDemo(){
 function sample(extra,errors){
  return ['method,path,status,elapsedMs',...Array.from({length:100},(_,i)=>'GET,/catalog,'+(i<errors?503:200)+','+(i+1+extra))].join('\n')
 }
 return {texts:[sample(0,0),sample(0,0)],batch:[{name:'01-warm.csv',text:sample(15,0)},{name:'02-regression.csv',text:sample(250,8)}]}
}
if(typeof module!=='undefined')module.exports={localizeTraceHistory,historyDemo}
if(typeof window!=='undefined')window.traceHistory=function(host){
 const box=document.createElement('details')
 box.open=true;box.className='importer'
 box.innerHTML='<summary>OpenTelemetry 與歷次執行比較</summary><div class="actions"><label>OTLP 範圍 <select id="kind"><option value="both">兩端全計</option><option value="paired">配對去重（保留 Client）</option><option value="client">只看 Client</option><option value="server">只看 Server</option></select></label><label>中間批次（選填）<input type="file" multiple id="runs" accept=".json,.csv,.har"></label><button id="clearRuns">移除中間批次</button></div><p>請先選範圍再匯入，切換會清除已轉換的輸入。同時包含 Client 與 Server 可能重複計數。最多 10 個中間檔，依檔名自然排序，置於預期與實際之間；不改變兩端回歸判定。</p><p id="runStatus" role="status"></p>'
 host.before(box)
 const picker=box.querySelector('#runs'),status=box.querySelector('#runStatus'),kind=box.querySelector('#kind')
 let simulated=false,batch=[],ticket=0,pending=false,bad=false
 function reset(){simulated=false;ticket++;batch=[];pending=false;bad=false;picker.value='';status.textContent=''}
 function demo(){
  reset()
  const data=historyDemo()
  simulated=true;batch=data.batch
  status.textContent='模擬批次 · '+batch.map(x=>x.name).join(' → ')
  return data.texts
 }
 box.querySelector('#clearRuns').onclick=()=>{reset();host.dispatchEvent(new Event('historychange'))}
 picker.onchange=async()=>{
  const files=[...picker.files].sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}))
  if(!files.length)return
  reset();const id=ticket
  pending=true;host.dispatchEvent(new Event('historychange'))
  try{
   if(files.length>10||files.some(f=>f.size>5242880)||files.reduce((n,f)=>n+f.size,0)>15728640)throw Error('限 10 份，每份 5 MB、合計 15 MB 以內。')
   if(new Set(files.map(f=>f.name)).size<files.length)throw Error('請使用不同的檔名。')
   const next=[]
   for(const f of files){
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
    if(id!==ticket)return
    next.push({name:f.name,text:app.sanitizeInput(raw,kind.value)})
   }
   batch=next
   status.textContent='已加入 '+next.map(f=>f.name).join(' → ')
  }catch(e){if(id===ticket){bad=true;status.textContent='中間批次未載入，請重選或移除。'+e.message}}
  finally{if(id===ticket)pending=false}
 }
 function attach(r,args,sourceMarks=[]){
  if(simulated&&sourceMarks.some(x=>x!=='範例'))throw Error('請先移除模擬中間批次，再使用自訂流程。')
  if(!simulated&&batch.length&&sourceMarks.includes('範例'))throw Error('請先替換兩端範例，再加入自訂中間批次。')
  if(bad||pending)throw Error('請先完成中間批次匯入或按移除。')
  const first=r.views[0].rows, collect=rows=>new Map(rows.map(x=>[x[0]+' '+x[1],x]))
  const runs=[{name:'預期',data:collect(first),col:0},...batch.map(f=>({name:f.name,data:collect(app.run([f.text,f.text],args).views[0].rows),col:0})),{name:'實際',data:collect(first),col:1}]
  const keys=[...new Set(runs.flatMap(x=>[...x.data.keys()]))]
  const rows=[],flags=[]
  for(const key of keys){
   for(const {name,data,col} of runs){
    const row=data.get(key)
    if(!row||!row[3+col]){rows.push([key,name,0,'—',0,'—','—','無請求']);flags.push(true);continue}
    const timed=row[10+col],n=row[3+col]
    const health=timed===0?'無計時':timed<20?'小樣本':timed<n?'部分缺值':'完整'
    rows.push([key,name,n,row[7+col],timed,row[12+col],row[14+col],health])
    flags.push(health!=='完整'||row[5+col]>0)
   }
  }
  r.views.push({title:'歷次趨勢',headers:['端點','執行批次','請求數','錯誤率%','計時數','P50 毫秒','P95 毫秒','資料品質'],rows,flags,note:'每列是一個端點在一批執行中的觀測。標記包含錯誤或資料不足。中間批次只供趨勢參考。CSV 含路徑和檔名。'})
  const historyIndex=r.views.length
  if(batch.length){
   const report=localizeTraceHistory(keys,runs,args)
   r.views.push(report.view)
   r.summary+='\n'+report.summary
  }
  r.history={keys,runs,rows,historyIndex}
 }
 function draw(host,r){
  const {keys,runs,rows,historyIndex}=r.history
  const node=document.createElement('section')
  node.className='importer'
  node.innerHTML='<div class="actions"><h2>各批次 P95（毫秒）</h2><select id="historyKey" aria-label="趨勢端點"></select><button id="showHistory">查看歷次趨勢</button></div><div id="trendList"></div><small>無請求、無計時不補零。點「歷次趨勢」匯出數據。</small>'
  host.append(node)
  const select=node.querySelector('select'),list=node.querySelector('#trendList')
  keys.forEach((k,i)=>select.add(new Option(k,i)))
  function paint(){
   const start=Number(select.value)*runs.length,subset=rows.slice(start,start+runs.length)
   const max=Math.max(.001,...subset.map(x=>Number(x[6])||0))
   list.replaceChildren()
   for(const x of subset){
    const line=document.createElement('div');line.className='trendRow'
    const label=document.createElement('span'),meter=document.createElement('progress'),detail=document.createElement('span')
    label.textContent=x[1];meter.max=max;meter.value=Number(x[6])||0;meter.setAttribute('aria-label',x[1]+' P95')
    detail.textContent=x[6]+' · '+x[7]+' · 錯誤率 '+(x[3]==='—'?'—':x[3]+'%')
    line.append(label,meter,detail);list.append(line)
   }
  }
  function open(index){document.getElementById('view'+index).click();document.querySelector('.viewTabs').scrollIntoView()}
  const show=node.querySelector('button')
  show.onclick=()=>open(historyIndex)
  if(runs.length>2){
   const locate=document.createElement('button')
   locate.id='showBreaches';locate.textContent='查看回歸定位';locate.onclick=()=>open(historyIndex+1)
   show.after(locate)
  }
  select.onchange=paint;paint()
 }
 return {kind,reset,attach,draw,demo}
}
