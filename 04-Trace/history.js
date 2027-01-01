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
function tracePersistence(keys,runs,args={}){
 const threshold=Number(args.p95Ms??200),points=Number(args.errorPoints??5)
 const counts={endpoints:keys.length,persistent:0,latest:0,single:0,transient:0,recovered:0,unknown:0,steady:0,missingTimings:0}
 const rows=[],flags=[]
 for(const key of keys){
  const base=runs[0].data.get(key),b=runs[0].col
  let p=0,e=0,maxP=0,maxE=0,last=-1,first=-1,restored=-1,quality=false,untimed=false
  let currentKnown=false
  for(let i=1;i<runs.length;i++){
   const {data,col:c}=runs[i],x=data.get(key)
   const present=!!(base?.[3+b]&&x?.[3+c])
   const timed=!!(present&&base[10+b]&&x[10+c])
   if(present&&!timed)untimed=true
   if(present&&(base[10+b]<20||x[10+c]<20||base[10+b]<base[3+b]||x[10+c]<x[3+c]))quality=true
   const high=timed&&Math.round((x[14+c]-base[14+b])*1e6)>=threshold*1e6
   const errors=present&&100*(x[5+c]*base[3+b]-base[5+b]*x[3+c])>=points*x[3+c]*base[3+b]
   p=high?p+1:0;e=errors?e+1:0
   maxP=Math.max(maxP,p);maxE=Math.max(maxE,e)
   currentKnown=timed
   if(high||errors){
    if(first<0)first=i
    last=i;restored=-1
   }else if(last>=0&&timed&&restored<0)restored=i
  }
  if(untimed)counts.missingTimings++
  const active=Math.max(p,e),longest=Math.max(maxP,maxE)
  let state,action
  if(active){
   counts.latest++
   if(active>=2){counts.persistent++;state='持續回歸';action='先核對變更與重試，暫緩放行'}
   else{counts.single++;state='末批單次';action='以相同負載重測，確認是否持續'}
  }else if(!currentKnown){
   counts.unknown++;state='資料不足';action='補齊基準與末批請求和耗時'
  }else if(last>=0){
   if(longest>=2){counts.recovered++;state='持續後恢復'}
   else{counts.transient++;state='短暫後恢復'}
   action='留存恢復版本，再確認下一批'
  }else{counts.steady++;state='未觀察到回歸';action='追蹤下一批'}
  const name=i=>i<0?'—':runs[i].name
  rows.push([key,state,p,e,maxP,maxE,name(first),name(last),name(currentKnown?restored:-1),
    quality?'小樣本或計時不全':'—',action])
  flags.push(active>0||!currentKnown)
 }
 const summary='持續與恢復｜末批達門檻 '+counts.latest+' 個端點，其中持續 '+counts.persistent+' 個。短暫後恢復 '+counts.transient+' 個，持續後恢復 '+counts.recovered+' 個，資料不足 '+counts.unknown+' 個。'
 return {counts,summary,view:{title:'持續與恢復',
  headers:['端點','狀態','目前 P95 連續批數','目前錯誤率連續批數','最長 P95 連續批數','最長錯誤率連續批數','首次達門檻','最近達門檻','最近異常後首個恢復批次','資料提醒','建議處置'],
  rows,flags,note:'每批與首批對照。同一指標連續兩批達門檻才算持續。缺值中斷該指標的連續計數，無計時仍檢查錯誤率。恢復須有計時且兩指標都未達門檻。標記末批仍異常或無法確認者。樣本量小時請另行重測。'}}
}
function historyDemo(){
 function sample(extra,errors){
  return ['method,path,status,elapsedMs',...Array.from({length:100},(_,i)=>'GET,/catalog,'+(i<errors?503:200)+','+(i+1+extra))].join('\n')
 }
 return {texts:[sample(0,0),sample(0,0)],batch:[{name:'01-warm.csv',text:sample(15,0)},{name:'02-regression.csv',text:sample(250,8)}]}
}
function historyArchive(engine,parser){
 const version='yc-trace/0.8'
 const validate=(ok,msg)=>{if(!ok)throw Error(msg)}
 function labels(names){
  validate(names.every(x=>typeof x==='string'&&/^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,31}$/u.test(x))&&new Set(names).size===names.length,'版本標籤需唯一，限 1–32 個字母、數字、點、底線或連字號，首字須為字母或數字。')
 }
 function settings(opts){
  return Object.fromEntries(engine.options.map(o=>{
   const value=Number(opts[o.key]??o.value)
   validate(Number.isSafeInteger(value)&&value>=o.min&&value<=o.max,'歷史檔門檻無效。')
   return [o.key,value]
  }))
 }
 function write(texts,names,opts={}){
  validate(texts.length===names.length&&texts.length>=2&&texts.length<=12,'每份流程請填一個版本標籤。')
  labels(names)
  const options=settings(opts),keys=new Map()
  const runs=texts.map((text,i)=>{
   const cells=parser.parse(engine.sanitizeInput(text,opts.kind||'both'),{delimiter:','}).data
   for(const row of cells.slice(1)){
    const path=options.normalizeIds?row[1].split('/').map(x=>/^(?:\d+|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(x)?':id':x).join('/'):row[1]
    if(!keys.has(path))keys.set(path,keys.size+1)
    row[1]='/endpoint-E'+keys.get(path)
   }
   return {name:names[i],text:engine.sanitizeInput(parser.unparse(cells))}
  })
  return JSON.stringify({version,options,runs})
 }
 function read(raw){
  validate(raw.length<=2097152,'歷史檔上限 2 MB。')
  let doc
  try{doc=JSON.parse(raw)}catch{throw Error('請使用匯出的 JSON 歷史檔。')}
  validate(doc?.version===version&&Array.isArray(doc.runs)&&doc.runs.length>=2&&doc.runs.length<=12,'歷史檔版本或批次數無效。')
  labels(doc.runs.map(item=>item?.name))
  const runs=doc.runs.map(({name,text})=>{
   validate(typeof text==='string'&&engine.sanitizeInput(text)===text,'請使用原始匯出的標準記錄。')
   validate(parser.parse(text,{delimiter:','}).data.slice(1).every(row=>/^\/endpoint-E[1-9]\d{0,4}$/.test(row[1])),'只接受已代號化的端點。')
   return {name,text}
  })
  const opts=doc.options
  validate(opts&&typeof opts==='object'&&!Array.isArray(opts)&&Object.keys(opts).length===engine.options.length&&
    engine.options.every(o=>Number.isSafeInteger(opts[o.key])),'歷史檔門檻缺漏或格式錯誤。')
  return {runs,options:settings(opts)}
 }
 return {write,read}
}
if(typeof module!=='undefined')module.exports={localizeTraceHistory,historyDemo,historyArchive,tracePersistence}
if(typeof window!=='undefined')window.traceHistory=function(host,applyVersions,clearInputs){
 const box=document.createElement('details')
 box.open=true;box.className='importer'
 box.innerHTML='<summary>OpenTelemetry 與歷次執行比較</summary><div class="actions"><label>OTLP 範圍 <select id="kind"><option value="both">兩端全計</option><option value="paired">配對去重（保留 Client）</option><option value="client">只看 Client</option><option value="server">只看 Server</option></select></label><label>中間批次（選填）<input type="file" multiple id="runs" accept=".json,.csv,.har"></label><button id="clearRuns">移除中間批次</button></div><p>請先選範圍再匯入，切換會清除已轉換的輸入。同時包含 Client 與 Server 可能重複計數。最多 10 個中間檔，依檔名自然排序，置於預期與實際之間；不改變兩端回歸判定。</p><p id="runStatus" role="status"></p>'
 box.insertAdjacentHTML('beforeend','<div class="actions"><label>匯入本機歷史檔 <input id="archiveFile" type="file" accept=".json"></label><label>基準版本 <select id="fromVersion"></select></label><label>對照版本 <select id="toVersion"></select></label><button id="compareVersions" disabled>比較所選版本</button></div><small>選定首尾會包含中間版本，並取代目前的流程。端點代號僅適用於同一份歷史檔。請勿與其他資料混用。移除歷史比較會清空兩端流程。</small><p id="archiveStatus" role="status"></p>')
 host.before(box)
 const archive=historyArchive(app,Papa)
 const file=box.querySelector('#archiveFile'),from=box.querySelector('#fromVersion'),to=box.querySelector('#toVersion'),compare=box.querySelector('#compareVersions'),report=box.querySelector('#archiveStatus')
 let library=null,active=null,loading=0
 function fill(data){
  library=data
  for(const field of [from,to]){
   field.replaceChildren()
   data.runs.forEach(({name},i)=>field.add(new Option(name,i)))
  }
  to.value=String(data.runs.length-1)
  compare.disabled=false
 }
 file.onchange=async()=>{
  const f=file.files[0];file.value=''
  if(!f)return
  const request=++loading
  compare.disabled=true
  try{
   if(f.size>2097152)throw Error('歷史檔上限 2 MB。')
   const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
   if(request!==loading)return
   const data=archive.read(text)
   fill(data)
   report.textContent='已載入 '+data.runs.length+' 個版本，請選擇比較範圍。'
  }catch(e){if(request===loading){report.textContent='匯入失敗。'+e.message;compare.disabled=!library}}
 }
 compare.onclick=()=>{
  const lo=Number(from.value),hi=Number(to.value)
  if(!library||lo>=hi){report.textContent='基準版本須早於對照版本。';return}
  const selected=library.runs.slice(lo,hi+1)
  ticket++;pending=false;bad=false;simulated=false;picker.value=''
  batch=selected.slice(1,-1)
  active=[selected[0],selected.at(-1)]
  kind.value='both'
  status.textContent='歷史檔 · '+selected.map(x=>x.name).join(' → ')
  report.textContent='已套用歷史檔門檻，端點代號沿用匯出時的合併規則。'
  applyVersions(active.map(x=>x.text),active.map(x=>x.name),library.options)
 }
 const picker=box.querySelector('#runs'),status=box.querySelector('#runStatus'),kind=box.querySelector('#kind')
 let simulated=false,batch=[],ticket=0,pending=false,bad=false
 function reset(){simulated=false;ticket++;batch=[];pending=false;bad=false;picker.value='';status.textContent=''
  active=null;library=null;loading++;file.value='';compare.disabled=true;from.replaceChildren();to.replaceChildren();report.textContent=''
 }
 function demo(){
  reset()
  const data=historyDemo()
  simulated=true;batch=data.batch
  status.textContent='模擬批次 · '+batch.map(x=>x.name).join(' → ')
  return data.texts
 }
 box.querySelector('#clearRuns').onclick=()=>{
  if(active){clearInputs();return}
  reset();host.dispatchEvent(new Event('historychange'))}
 picker.onchange=async()=>{
  if(active){picker.value='';report.textContent='請先清空歷史比較，再匯入新的中間批次。';return}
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
 function attach(r,args,sourceMarks=[],texts=[]){
  if(active&&active.some((x,i)=>x.text!==texts[i]))throw Error('歷史檔不能混合其他流程，請先移除中間批次並替換兩份輸入。')
  if(simulated&&sourceMarks.some(x=>x!=='範例'))throw Error('請先移除模擬中間批次，再使用自訂流程。')
  if(!simulated&&batch.length&&sourceMarks.includes('範例'))throw Error('請先替換兩端範例，再加入自訂中間批次。')
  if(bad||pending)throw Error('請先完成中間批次匯入或按移除。')
  const first=r.views[0].rows, collect=rows=>new Map(rows.map(x=>[x[0]+' '+x[1],x]))
  const runs=[{name:'預期',data:collect(first),col:0},...batch.map(f=>({name:f.name,data:collect(app.run([f.text,f.text],args).views[0].rows),col:0})),{name:'實際',data:collect(first),col:1}]
  if(active){runs[0].name=active[0].name;runs.at(-1).name=active[1].name}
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
   const persistence=tracePersistence(keys,runs,args)
   r.views.push(persistence.view)
   r.summary+='\n'+persistence.summary
  }
  r.history={keys,runs,rows,historyIndex,args,texts:[texts[0],...batch.map(x=>x.text),texts[1]],archived:!!active}
 }
 function draw(host,r){
  const {keys,runs,rows,historyIndex}=r.history
  const node=document.createElement('section')
  node.className='importer'
  node.innerHTML='<div class="actions"><h2>各批次 P95（毫秒）</h2><select id="historyKey" aria-label="趨勢端點"></select><button id="showHistory">查看歷次趨勢</button></div><div id="trendList"></div><small>無請求、無計時不補零。點「歷次趨勢」匯出數據。</small>'
  host.append(node)
  node.insertAdjacentHTML('beforeend','<section id="trendOverview"><h3>各批次達門檻端點</h3></section><div class="actions"><label>版本標籤（每行一版）<textarea rows="3" id="versionLabels"></textarea></label><button id="archiveSave">下載代號化歷史檔</button></div><small>保存請求順序、方法、狀態、耗時、代號和比較門檻，不保存原路徑、原檔名或追蹤識別碼。請勿在標籤輸入私密資訊。</small><p id="archiveOutput" role="status"></p>')
  const overview=node.querySelector('#trendOverview'),names=node.querySelector('#versionLabels'),feedback=node.querySelector('#archiveOutput')
  names.value=runs.map((run,i)=>r.history.archived?run.name:'v'+String(i+1).padStart(2,'0')).join('\n')
  node.querySelector('#archiveSave').onclick=()=>{
   try{
    const payload=archive.write(r.history.texts,names.value.trim().split(/\r?\n/).map(x=>x.trim()),r.history.args)
    const data=archive.read(payload)
    if(!active){loading++;fill(data)}
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([payload],{type:'application/json'}));a.download='trace-history.json';a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),4000)
    feedback.textContent='已匯出 '+runs.length+' 個版本。可從頁首選擇版本比較。'
   }catch(e){feedback.textContent=e.message}
  }
  for(const current of runs.slice(1)){
   const compared=localizeTraceHistory(keys,[runs[0],current],r.history.args).view
   const total=compared.rows.filter(row=>row[1]!=='基準無請求'&&row[1]!=='末批無請求').length
   const badCount=compared.rows.filter(row=>row[4]>0).length
   const line=document.createElement('div'),meter=document.createElement('progress'),label=document.createElement('span'),detail=document.createElement('span')
   line.className='trendRow';label.textContent=current.name
   meter.max=total||1;meter.value=badCount;meter.setAttribute('aria-label',current.name+' 達門檻端點')
   detail.textContent=total?badCount+' / '+total+' 個共同端點達門檻':'無共同端點'
   line.append(label,meter,detail);overview.append(line)
  }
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
   const trends=document.createElement('button')
   trends.id='showPersistence';trends.textContent='查看持續與恢復';trends.onclick=()=>open(historyIndex+2)
   locate.after(trends)
  }
  select.onchange=paint;paint()
 }
 return {kind,reset,attach,draw,demo}
}
