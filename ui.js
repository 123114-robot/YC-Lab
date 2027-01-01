'use strict'
;(()=>{
const $=id=>document.getElementById(id)
const scrub=locationSafe('scrub'),trace=locationSafe('trace')
function locationSafe(k){return document.body.dataset.mode===k}
function el(tag,txt,parent,cls){
 const x=document.createElement(tag)
 if(txt!==undefined)x.textContent=txt
 if(cls)x.className=cls
 if(parent)parent.append(x)
 return x
}
function btn(parent,label,action,cls){const b=el('button',label,parent,cls);b.type='button';b.onclick=action;return b}
function download(name,text){
 const url=URL.createObjectURL(new Blob([text],{type:name.endsWith('.csv')?'text/csv;charset=utf-8':'text/plain;charset=utf-8'}))
 const a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),4000)
}
const inputs=[],options={},marks=[]
let epoch=0,jsonMode,lineMode,privateFields,resetBook,historyTool
const mode=document.body.dataset.mode
const ticket=[],pending=new Set()
function dropOptionalSamples(i){
 if(app.inputs[i].optional)return
 app.inputs.forEach((x,j)=>{
  if(x.optional&&marks[j]==='範例'){
   inputs[j].value='';marks[j]='空白';$('mark'+j).textContent='空白'
  }
 })
}
function clear(message='資料已變更，請重新執行。'){
 if($('mixed')){$('mixed').hidden=true;$('confirmMix').checked=false}
 $('error').textContent=message;$('result').replaceChildren()
}
function change(i){
 if(i!==undefined){marks[i]='編輯中';$('mark'+i).textContent=marks[i]}
 clear()
}
function reset(demo){
 epoch++;pending.clear();resetBook?.();historyTool?.reset()
 if($('seasonal'))$('seasonal').checked=false
 if(jsonMode){jsonMode.checked=false;lineMode.checked=false;privateFields.value='';privateFields.disabled=true}
 inputs.forEach((a,i)=>{a.value=demo?app.inputs[i].sample:'';marks[i]=demo?'範例':'空白';$('mark'+i).textContent=marks[i]})
 app.options.forEach(o=>options[o.key].value=o.value)
 clear('');if(demo)run()
}
function draw(){
 document.title=app.title+' · YC Lab'
 $('title').textContent=app.title;$('desc').textContent=app.subtitle
 if(mode==='metric')resetBook=window.bindWorkbook($('inputs'),(values,names)=>{
  epoch++;pending.clear()
  values.forEach((value,i)=>{inputs[i].value=value;marks[i]=value?'已匯入':'空白';$('mark'+i).textContent=names[i]})
  clear('');run(true)
 },readOptions)
 if(trace){
  historyTool=window.traceHistory($('inputs'),(texts,labels,settings)=>{
   epoch++;pending.clear()
   texts.forEach((v,i)=>{inputs[i].value=v;marks[i]='已匯入';$('mark'+i).textContent=labels[i]})
   Object.entries(settings).forEach(([k,v])=>{if(options[k])options[k].value=v})
   clear('');run(true)
  },()=>reset(false))
  historyTool.kind.onchange=()=>reset(false)
  btn($('controls'),'試看雙端狀態衝突',()=>{
   reset(false);historyTool.kind.value='paired'
   inputs.forEach((a,i)=>{
    a.value='方法,路徑,狀態碼,耗時毫秒,OTLP側,對端狀態\nGET,/orders,200,85,client,'+(i?'503':'200')
    marks[i]='範例';$('mark'+i).textContent='配對後範例'
   })
   run(true);$('view2')?.click()
  }).id='pairExample'
  $('inputs').addEventListener('historychange',()=>clear())
 }
 $('example').onclick=()=>reset(true);$('empty').onclick=()=>reset(false)
 app.inputs.forEach(({label,hint,sample},i)=>{
 const panel=el('section',undefined,$('inputs'),'panel')
 el('h2',label,panel);el('p',hint,panel)
 const bar=el('div',undefined,panel,'actions')
 const f=el('input',undefined,panel);f.type='file';f.hidden=true;f.accept=scrub?'.txt,.log,.json,.jsonl,.csv':trace?'.har,.csv,.json,.txt':'.csv,.tsv,.txt'
 const a=el('textarea',undefined,panel);inputs.push(a);a.spellcheck=false;a.autocomplete='off';a.setAttribute('aria-label',label);a.oninput=()=>{ticket[i]=(ticket[i]||0)+1;pending.delete(i);dropOptionalSamples(i);change(i)};a.wrap='off'
 btn(bar,'匯入檔案',()=>f.click())
 if(app.inputs[i].optional)btn(bar,'略過選填',()=>{a.value='';a.dispatchEvent(new Event('input'));marks[i]='空白';$('mark'+i).textContent='空白'})
 if(!scrub)btn(bar,'範例 CSV ↓',()=>download(document.body.dataset.mode+'-'+(i+1)+'.csv','\ufeff'+sample))
 const mark=el('small','',bar);mark.id='mark'+i
 f.onchange=async()=>{
 const file=f.files[0];f.value='';if(!file)return
 const version=epoch,token=ticket[i]=(ticket[i]||0)+1
 pending.add(i);clear('讀取檔案中…')
 try{
 if(file.size>5*1024*1024)throw Error('每檔上限 5 MB')
 const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
 if(version!==epoch||ticket[i]!==token)return
 if(!text.trim()||text.includes('\0'))throw Error('請用非空 UTF-8 純文字檔')
 a.value=app.sanitizeInput?app.sanitizeInput(text,historyTool?.kind.value):text
 dropOptionalSamples(i)
 clear();marks[i]='已匯入';mark.textContent=file.name
 }catch(e){if(version===epoch&&ticket[i]===token)clear('匯入失敗，保留原輸入。'+(e instanceof TypeError?'請確認 UTF-8 編碼。':e.message))}
 finally{if(version===epoch&&ticket[i]===token)pending.delete(i)}
 }
 })
 for(const o of app.options){
 const l=el('label',o.label+' ',$('controls')),x=el('input',undefined,l)
 x.type='number';x.min=o.min;x.max=o.max;x.step='any';options[o.key]=x;x.oninput=()=>change()
 }
 if(scrub){
  const label=el('label','保留 JSON 結構',$('controls'))
  jsonMode=el('input');jsonMode.type='checkbox';jsonMode.id='jsonMode';label.prepend(jsonMode)
  privateFields=el('input',undefined,$('controls'));privateFields.type='text';privateFields.placeholder='附加欄位，如 name,customerId';privateFields.setAttribute('aria-label','JSON 敏感欄位');privateFields.id='fields'
  privateFields.oninput=()=>clear()
  const lineLabel=el('label','JSONL 每行一個物件',$('controls'))
  lineMode=el('input');lineMode.type='checkbox';lineMode.id='lineMode';lineLabel.prepend(lineMode)
  for(const input of [lineMode,jsonMode])input.onchange=()=>{
   if(input.checked)(input===lineMode?jsonMode:lineMode).checked=false
   privateFields.disabled=!jsonMode.checked&&!lineMode.checked;clear()
  }
  btn($('controls'),'載入 JSON 範例',()=>{
   reset(false);jsonMode.checked=true;privateFields.disabled=false;privateFields.value='customerId'
   inputs[0].value=JSON.stringify({event:217,customerId:5031,contact:{email:'qa@example.org',apiToken:'demo-value'},ok:true},null,2)
   marks[0]='範例';$('mark0').textContent='JSON 範例';run()
  }).id='jsonExample'
 }
 function loadExample(values){
  values.forEach((v,i)=>{inputs[i].value=v;marks[i]='範例';$('mark'+i).textContent='範例'})
  run(true)
 }
 if(mode==='metric'){
  const label=el('label','啟用歷年同月比較',$('controls'))
  const season=el('input');season.type='checkbox';season.id='seasonal';label.prepend(season)
  season.onchange=()=>clear()
  btn($('controls'),'試看七月旺季',()=>{
   reset(false);season.checked=true
   const hist=['group,period,value']
   for(const [year,n] of [[2023,95],[2024,100],[2025,105]]){
    hist.push('門市,'+year+'-07,'+n,'網購,'+year+'-07,'+n)
   }
   loadExample(['group,segment,value\n門市,本店,60\n網購,官網,40\n網購,平台,20',
    'group,segment,value,period\n門市,本店,102,2026-07\n網購,官網,45,2026-07\n網購,平台,100,2026-07',hist.join('\n')])
   $('seasonView')?.click()
  }).id='seasonExample'
 }
 if(trace)btn($('controls'),'試看中途變慢後恢復',()=>{
  reset(false);historyTool.kind.value='both'
  loadExample(historyTool.demo());$('showBreaches')?.click()
 }).id='trendExample'
 const mix=el('label','確認保留其餘範例資料一起試算',$('controls'))
 mix.id='mixed';mix.hidden=true
 const consent=el('input');consent.type='checkbox';consent.id='confirmMix';mix.prepend(consent)
 consent.onchange=()=>{if(!consent.checked)clear()}
 btn($('controls'),scrub?'產生遮罩稿':'執行分析',()=>run(true),'primary').id='run'
 reset(true)
 window.bindPortable?.({app,mode,inputs,options,marks,pending,jsonMode,lineMode,privateFields,reset,clear,run,download})
}
function readOptions(){
 const args=Object.fromEntries(Object.entries(options).map(([k,x])=>[k,x.value]))
 if(mode==='metric')args.seasonal=$('seasonal').checked
 return args
}
function run(jump=false){
 const confirmed=$('confirmMix').checked
 clear('')
 try{
 if(pending.size)throw Error('檔案仍在讀取，請稍候')
 if(!scrub&&marks.includes('範例')&&marks.includes('已匯入'))throw Error('尚有範例欄位。請替換所有範例再執行，避免混用。')
 if(!scrub&&marks.includes('範例')&&marks.includes('編輯中')){
  $('mixed').hidden=false;$('confirmMix').checked=confirmed
  if(!confirmed){$('error').textContent='部分欄位仍使用範例。請替換範例，或勾選確認後再執行。';$('confirmMix').focus();return}
 }
 if(inputs.some(a=>a.value.length>5242880))throw Error('輸入超過 5 MB 字元限制')
 const args=readOptions()
 const texts=inputs.map(a=>a.value)
 if(trace&&app.sanitizeInput)texts.forEach((s,i)=>{if(/^\s*\{/.test(s))inputs[i].value=texts[i]=app.sanitizeInput(s,historyTool.kind.value)})
 const structured=scrub&&(jsonMode.checked||lineMode.checked)
 const draft=(text,audit)=>structured?(lineMode.checked?app.jsonLines:app.jsonDraft)(text,texts[1],privateFields.value,audit):app.run([text,texts[1]],audit)
 const r=scrub?draft(texts[0],false):app.run(texts,args)
 if(trace)historyTool.attach(r,args,marks,texts)
 const root=$('result'),stats=el('div',undefined,root,'stats')
 for(const [label,value] of r.stats){const item=el('article',undefined,stats);el('small',label,item);el('strong',value,item)}
 if(confirmed)el('p','此結果包含部分範例資料，僅供試算。',root,'audit warn')
 if(scrub)el('p',r.note,root)
 if(scrub){
 el('h2','遮罩稿 · 僅此區內容會下載',root)
 const txt=el('textarea',undefined,root,'masked');txt.value=r.masked;txt.spellcheck=false;txt.setAttribute('aria-label','遮罩稿')
 const audit=el('p',undefined,root,'audit');audit.setAttribute('role','status')
 const review=el('div',undefined,root,'actions'),label=el('label','我已逐行覆核遮罩稿',review),check=el('input')
 check.type='checkbox';label.prepend(check)
 const save=btn(review,'下載遮罩稿',()=>{download(lineMode.checked?'reviewed.jsonl':structured?'reviewed.json':'reviewed.txt',txt.value);window.portableReviewed?.()},'primary')
 save.disabled=true;save.id='save'
 const receipt=btn(review,'下載覆核統計',()=>{
  if(!check.checked||check.disabled)return
  download('review-counts.json',JSON.stringify({version:'0.9',format:lineMode.checked?'jsonl':structured?'json':'text',
   initialMatches:r.rows.length,finalPlaceholderCount:(txt.value.match(/\[MASK-\d+\]/g)||[]).length,
   reviewerConfirmed:true,scope:'本次人工確認，代號數含原有標記，未保證無漏判'},null,2))
 })
 receipt.id='receipt';receipt.disabled=true
 if(!structured){
  el('small','可在遮罩稿選取漏掉的姓名或代號，再遮罩全文相同字詞。請核對同名誤判。',root)
  btn(review,'遮罩全部同詞',()=>{
   const word=txt.value.slice(txt.selectionStart,txt.selectionEnd).trim()
   try{
    const result=app.maskSelected(txt.value,word)
    txt.value=result;checkDraft()
   }catch(e){check.checked=false;check.disabled=true;save.disabled=receipt.disabled=true;audit.textContent=e.message;audit.classList.add('warn')}
  }).id='maskSelection'
 }
 function checkDraft(){
  check.checked=false;check.disabled=true;save.disabled=receipt.disabled=true
  try{
   const alerts=draft(txt.value,true).rows
   check.disabled=alerts.length>0
   audit.textContent=alerts.length?'仍有 '+alerts.length+' 處候選。請修改或重新遮罩。'+alerts.slice(0,5).map(x=>'第 '+x[2]+' 行 '+x[1]).join('、'):'複查未發現其他規則命中。仍請檢查姓名及未標示的敏感內容。'
   audit.classList.toggle('warn',!!alerts.length)
  }catch(err){audit.textContent=err.message;audit.classList.add('warn')}
 }
 check.onchange=()=>save.disabled=receipt.disabled=check.disabled||!check.checked
 txt.oninput=()=>{check.checked=false;check.disabled=true;save.disabled=receipt.disabled=true;audit.textContent='已修改，請按「重新檢查」後再覆核。'}
 btn(review,'重新檢查',checkDraft).id='audit'
 btn(review,'遮罩新增內容',()=>{
  try{txt.value=draft(txt.value,true).masked;checkDraft()}
  catch(err){checkDraft()}
 }).id='remask'
 checkDraft()
 const tests=el('details',undefined,root)
 el('summary','查看 12 個內建漏判與誤判案例',tests)
 const fixtures=app.benchmark()
 el('p',fixtures.map(x=>x.join(' · ')).join('　/　')+'。範例展示規則限制，不代表真實資料準確率。若需遮罩姓名，請加入自訂詞。',tests)
 el('h2','首次掃描記錄 · 手動修改後行號可能改變',root)
 }
 renderWorkspace(root,r,confirmed)
 if(jump)root.scrollIntoView({block:'start'})
 }catch(e){clear(e.message||'請檢查輸入格式');$('error').scrollIntoView({block:'nearest'})}
}
function renderWorkspace(root,report,confirmed){
 const views=[report,...(report.views||[])]
 const labels={metric:'群組差異',trace:'逐步比對',kit:'用料分配',reorder:'需求試算'}
 if(mode==='metric')window.metricDashboard(el('section',undefined,root,'importer'),{...report,confirmed},name=>{
   select(1,{title:name,match:row=>row[0]===name});tabs.scrollIntoView()
 })
 if(trace)historyTool.draw(root,report)
 const top=el('div',undefined,root,'overview')
 const tabs=el('div',undefined,root,'actions viewTabs')
 const pane=el('section',undefined,root,'dataPane')
 const buttons=[]
 function select(index,scope){
  buttons.forEach((b,i)=>b.setAttribute('aria-pressed',i===index?'true':'false'))
  pane.replaceChildren()
  const view=views[index]
  if(scope){
   const filter=el('div',undefined,pane,'actions')
   el('b',scope.title,filter);btn(filter,'解除限定',()=>select(index)).id='resetScope'
  }
  if(!scrub)el('p',view.note,pane)
  const drill=views.length>1&&((mode==='metric'&&views[1].title==='細分貢獻'&&!index)||(trace&&index===1))?(x)=>{
   const title=trace?x[0]+' '+x[1]:x[0]
   select(trace?0:1,{title,match:row=>trace?row[3]===x[0]&&row[4]===x[1]:row[0]===x[0]})
   tabs.scrollIntoView({block:'start'})
  }:null
  renderTable(pane,view,index,scope,drill)
 }
 if(views.length>1)views.forEach((v,i)=>{
  const b=btn(tabs,i?v.title:labels[mode],()=>select(i))
  b.id='view'+i;buttons.push(b)
 })
 for(const [title,id] of [['同月比較','seasonView']]){
  const idx=views.findIndex(v=>v.title===title)
  if(idx<0)continue
  const section=el('article',undefined,top,'insight')
  el('h2',title+' · '+views[idx].flags.filter(Boolean).length+' 列標記',section)
  el('p',views[idx].note,section)
  btn(section,'查看'+title,()=>{select(idx);tabs.scrollIntoView({block:'start'})}).id=id
 }
 const evidence=views.findIndex(v=>v.title==='歷史異常覆核'||v.title==='雙端核對')
 if(evidence>0){
  const v=views[evidence],n=v.flags.filter(Boolean).length
  const summary=el('article',undefined,top,'insight')
  el('h2',v.title+' · '+n+' 列標記',summary)
  el('p',trace?'核對首尾兩批。即使客戶端成功，伺服器也可能回報失敗。':'異常判定以各組歷史為準。參考範圍未校正季節性。',summary)
  btn(summary,'查看'+v.title,()=>{select(evidence);tabs.scrollIntoView({block:'start'})}).id='openEvidence'
 }
 if(report.summary){
  const data=views[1]
  if(data&&(trace||data.title==='細分貢獻')){
   const panel=el('article',undefined,top,'insight')
   const groups=new Map()
   if(!trace)for(const x of data.rows){
    const g=groups.get(x[0])||{name:x[0],pos:0,neg:0}
    g.pos+=Math.max(0,x[5]);g.neg+=Math.max(0,-x[5]);groups.set(g.name,g)
   }
   const list=trace?data.rows.map((x,i)=>({name:'#'+x[18]+' '+x[0]+' '+x[1],key:x,alert:data.flags[i],a:x[14],b:x[15]})).sort((x,y)=>Number(y.alert)-Number(x.alert)||((Number(y.b)||0)-(Number(y.a)||0))-((Number(x.b)||0)-(Number(x.a)||0))):[...groups.values()].sort((x,y)=>Math.min(y.pos,y.neg)-Math.min(x.pos,x.neg)||y.pos+y.neg-x.pos-x.neg)
   const shown=list.slice(0,5)
   el('h2',trace?'端點 P95 對照':'群組內的增減',panel)
   el('small',trace?'藍色為預期，橘色為實際（毫秒）。點列查看請求。':'綠色為細分增加，橘色為細分減少。點列查看來源。',panel)
   const max=Math.max(0.001,...shown.flatMap(g=>trace?[Number(g.a)||0,Number(g.b)||0]:[g.pos,g.neg]))
   for(const g of shown){
    const b=btn(panel,'',()=>{
     select(trace?0:1,{title:g.name,match:row=>trace?row[3]===g.key[0]&&row[4]===g.key[1]:row[0]===g.name})
     tabs.scrollIntoView({block:'start'})
    },'bars')
    el('span',g.name,b,'barTitle')
    const vals=trace?[g.a,g.b]:[g.pos,g.neg]
    vals.forEach((n,i)=>{
     const line=el('span',undefined,b,'barLine')
     const track=el('span',undefined,line,'barTrack')
     el('span',undefined,track,'fill').style.width=((Number(n)||0)/max*100)+'%'
     el('span',n==='—'?'無計時':(trace?'':i?'−':'+')+n.toLocaleString('zh-Hant',{maximumFractionDigits:3}),line)
    })
   }
   el('small',(trace?'優先顯示達門檻或增減的端點，少於 20 筆須重測。':'先列組內抵消最多者。')+'顯示 '+shown.length+' / '+list.length,panel)
  }
  const panel=el('article',undefined,top,'insight')
  const actions=el('div',undefined,panel,'actions')
  el('h2',trace?'回歸檢查摘要':mode==='metric'?'管理摘要與優先覆核項目':'試算摘要',actions)
  const reportText=(confirmed?'含部分範例資料，僅供試算。\n':'')+report.summary
  btn(actions,'下載完整摘要',()=>download(mode+'-summary.txt',reportText)).id='summary'
  const body=el('div',reportText,panel,'brief');body.tabIndex=0
  if(trace)el('small','文字摘要不含原始路徑。表格與 CSV 仍保留路徑。',panel)
 }
 select(0)
}
function renderTable(root,r,index,scope,drill){
 const bar=el('div',undefined,root,'actions'),q=el('input',undefined,bar)
 q.type='search';q.placeholder='搜尋結果';q.setAttribute('aria-label','搜尋結果')
 const l=el('label','只看標記列',bar),flag=el('input');flag.type='checkbox';l.prepend(flag);if(scrub)l.hidden=true
 const count=el('small','',bar)
 let filtered=[],page=0,sort=-1,asc=true
 const save=scrub?null:btn(bar,'匯出篩選結果 CSV',()=>{
 const safe=x=>typeof x==='string'&&/^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(x)?"'"+x:x
 download(mode+(index?'-details':'-report')+'.csv','\ufeff'+Papa.unparse([r.headers.map(h=>h==='催交'?'整箱前催交':h),...filtered.map(i=>r.rows[i].map(safe))]))
 },'primary')
 if(save)save.id='save'
 const compact=index>1?null:index?(trace?['端點編號','方法','路徑','判定','實際次數','預期P95','實際P95','錯誤率差(百分點)','樣本提醒']:r.title==='細分貢獻'?['群組','細分','前期','本期','細分差額','組內抵消額','覆核']:null):{
  reorder:['料號','建議處理','來源','採用日需求','手填採購','建議採購','採購變化','採購後仍缺'],
  metric:['群組','狀態','本期','差額','變動率','歷史中位數','偏離分數','歷史判定','覆核'],
  trace:['判定','方法','路徑','預期狀態','實際狀態','毫秒差','重試序號與狀態'],
  kit:['工單號','機種','可做台數','料號','狀態','每台用量','缺件','展開來源']
 }[document.body.dataset.mode]
 let columns=r.headers.map((_,i)=>i)
 if(compact){
  const summary=compact.map(h=>r.headers.indexOf(h)).filter(i=>i>=0)
  columns=summary
  const toggle=btn(bar,'所有欄位',()=>{
   columns=columns===summary?r.headers.map((_,i)=>i):summary
   toggle.textContent=columns===summary?'所有欄位':'重點欄位'
   sort=-1;drawHeader();filter();sc.scrollLeft=0
  })
  toggle.id='columns'
  el('small','搜尋與匯出涵蓋所有欄位。',bar)
 }
 const sc=el('div',undefined,root,'scroll'),table=el('table',undefined,sc),row=table.createTHead().insertRow(),body=table.createTBody()
 const nav=el('div',undefined,root,'actions')
 const prev=btn(nav,'上一頁',()=>{page--;paint()}),next=btn(nav,'下一頁',()=>{page++;paint()})
 const cmp=new Intl.Collator('zh-Hant',{numeric:true})
 function drawHeader(){
 row.replaceChildren()
 columns.forEach(j=>btn(el('th',undefined,row),r.headers[j],()=>{
 asc=sort!==j||!asc;sort=j;filter()
 }))
 }
 drawHeader()
 function paint(){
 body.replaceChildren()
 const start=page*50
 for(const i of filtered.slice(start,start+50)){
 const tr=body.insertRow();if(r.flags[i])tr.className='flag'
 for(const j of columns){
  const cell=tr.insertCell(),value=r.rows[i][j]??'—'
  if(drill&&j===(trace?1:0)){
   const link=btn(cell,value,()=>drill(r.rows[i]),'drill')
   link.title=trace?'查看此端點的逐步請求':'查看此群組的細分貢獻'
  }else cell.textContent=value
 }
 }
 count.textContent=filtered.length?(start+1)+'–'+Math.min(start+50,filtered.length)+' / '+filtered.length+' 筆':'沒有符合條件的列'
 nav.hidden=filtered.length<=50;prev.disabled=!page;next.disabled=start+50>=filtered.length
 if(save)save.disabled=!filtered.length
 }
 function filter(){
 page=0;const keyword=q.value.trim().toLowerCase()
 filtered=r.rows.flatMap((row,i)=>{
  if(scope&&!scope.match(row))return []
  if(flag.checked&&!r.flags[i])return []
  return !keyword||row.some(x=>String(x).toLowerCase().includes(keyword))?[i]:[]
 })
 if(sort>=0)filtered.sort((i,j)=>{
 const a=r.rows[i][sort],b=r.rows[j][sort],x=Number(String(a).replace(/[,％%]/g,'')),y=Number(String(b).replace(/[,％%]/g,''))
 return (asc?1:-1)*(Number.isFinite(x)&&Number.isFinite(y)?x-y:cmp.compare(String(a),String(b)))
 })
 Array.from(row.cells).forEach((c,k)=>{const j=columns[k];c.firstChild.textContent=(r.headers[j]==='催交'?'整箱前催交':r.headers[j])+(sort===j?asc?' ↑':' ↓':'');c.setAttribute('aria-sort',sort===j?asc?'ascending':'descending':'none')})
 paint()
 }
 q.oninput=filter;flag.onchange=filter;filter()
}
draw()
})()
