'use strict'
;(()=>{
 const schema='yc-lab-portable-1'
 const cap=5*1024*1024
 const modes=['reorder','kit','scrub']
 const formats=['text','json','jsonl']
 function check(ok,message='專案格式不符，請檢查檔案及工具版本。'){
  if(!ok)throw Error(message)
 }
 function strictKeys(value,keys){
  check(value&&typeof value==='object'&&!Array.isArray(value))
  check(Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k)))
 }
 function strings(xs,n){
  check(Array.isArray(xs)&&xs.length===n&&xs.every(x=>typeof x==='string'&&x.length<=cap&&!x.includes('\0')))
  return xs
 }
 function settings(app,values){
  strictKeys(values,app.options.map(o=>o.key))
  return Object.fromEntries(app.options.map(o=>{
   const v=values[o.key]
   check(['number','string'].includes(typeof v)&&/^-?(?:\d+\.?\d*|\.\d+)$/.test(String(v))&&Number.isFinite(Number(v))&&Number(v)>=o.min&&Number(v)<=o.max,o.label+' 超出範圍')
   if(['extraDays','windowDays'].includes(o.key))check(Number.isInteger(Number(v)),o.label+' 需填整數')
   if(['budget','orderFee'].includes(o.key))check((o.key==='budget'&&String(v)==='-1')||/^\d+(\.\d{1,2})?$/.test(String(v)),o.label+' 最多兩位小數')
   return [o.key,Number(v)]
  }))
 }
 function validate(app,mode,obj){
  check(modes.includes(mode)&&obj?.schema===schema&&obj.mode===mode,'請選擇此工具匯出的 JSON 檔。')
  check(['profile','project'].includes(obj.kind))
  const base=['schema','mode','kind']
  if(mode==='scrub'){
   check(obj.kind==='profile'&&formats.includes(obj.format))
   strictKeys(obj,[...base,'format'])
  }else if(obj.kind==='project'){
   strictKeys(obj,[...base,'inputs','settings','example'])
   check(typeof obj.example==='boolean')
   strings(obj.inputs,app.inputs.length)
   obj={...obj,settings:settings(app,obj.settings)}
   app.run(obj.inputs,obj.settings)
  }else if(mode==='kit'){
   strictKeys(obj,[...base,'rules'])
   strings(obj.rules,2)
  }else{
   strictKeys(obj,[...base,'settings'])
   obj={...obj,settings:settings(app,obj.settings)}
  }
  return obj
 }
 function pack(app,mode,kind,values,params,format,example=false){
  const out={schema,mode,kind}
  if(mode==='scrub')out.format=format
  else if(kind==='project')Object.assign(out,{inputs:values,settings:settings(app,params),example})
  else if(mode==='kit')out.rules=values.slice(3)
  else out.settings=settings(app,params)
  return validate(app,mode,out)
 }
 function batchMask(app,src,format,words,fields){
  check(formats.includes(format))
  const output=format==='text'?app.run([src,words]):(format==='json'?app.jsonDraft:app.jsonLines)(src,words,fields)
  // Do not retain raw text, filenames, excerpts or drafts in batch results.
  return output.rows.length
 }
 function metrics(stats){
  const result={}
  for(const [name,value] of stats){
   if(typeof value==='number')result[name]=value
   else{
    const pair=/^(\d+) \/ (\d+)$/.exec(value)
    check(pair&&['齊套可做','受阻工單'].includes(name))
    result[name]=Number(pair[1])
    result[name==='齊套可做'?'計畫台數':'工單總數']=Number(pair[2])
   }
  }
  return result
 }
 function compare(reports,index){
  const base=reports[index]
  check(base?.ok&&base.metrics)
  return reports.map((r,i)=>{
   if(!r.ok)return {...r}
   const delta=Object.fromEntries(Object.entries(r.metrics).map(([k,n])=>[k,n-base.metrics[k]]))
   return {...r,baseline:index+1,delta,mixedExample:r.example!==base.example}
  })
 }
 function progress(){
  const reviewed=new Set()
  let active=null
  return {
   open(i){active=i},
   detach(){active=null},
   confirm(){if(active!==null)reviewed.add(active)},
   snapshot(){return [...reviewed].sort((a,b)=>a-b).map(i=>i+1)}
  }
 }
 if(typeof module!=='undefined')module.exports={validate,pack,batchMask,metrics,compare,progress}
 if(typeof window==='undefined')return
 window.bindPortable=({app,mode,inputs,options,marks,pending,jsonMode,lineMode,privateFields,reset,clear,run,download})=>{
  if(!modes.includes(mode))return
  const scrub=mode==='scrub',kit=mode==='kit'
  const $=id=>document.getElementById(id)
  const create=(parent,tag,id='',text='')=>{
   const n=document.createElement(tag)
   if(id)n.id=id
   n.textContent=text
   if(parent)parent.append(n)
   return n
  }
  const root=create(null,'details','portable')
  root.className='importer'
  root.style.cssText='padding:12px;margin:12px 0;border:1px solid var(--line);border-radius:10px;background:white;min-width:0'
  $('controls').after(root)
  create(root,'summary','',scrub?'格式設定與批次遮罩':'專案、設定與批次分析')
  create(root,'p','',scrub?'只儲存文字、JSON 或 JSONL 格式選擇，不儲存原稿、遮罩詞或自訂欄位。批次使用目前格式和自訂規則。逐檔開啟後須另行覆核才能下載。':
   '專案 JSON 包含完整輸入與設定，請妥善保管。'+(kit?'規則檔只包含替代料與損耗單價兩張選填表。':'設定檔只含數值參數。')+'載入會取代對應欄位。')
  const bar=create(root,'div');bar.className='actions'
  const status=create(root,'p','portableStatus');status.setAttribute('role','status')
  const msg=t=>status.textContent=t
  let seq=0
  const rowHost=create(root,'div','batchRows')
  const btn=(parent,id,title,fn)=>{
   const b=create(parent,'button',id,title);b.type='button'
   b.onclick=async()=>{
    try{check(!pending.size,'請等候目前的匯入完成。');await fn()}
    catch(e){msg(e.message)}
   }
   return b
  }
  const format=()=>lineMode?.checked?'jsonl':jsonMode?.checked?'json':'text'
  const params=()=>Object.fromEntries(Object.entries(options).map(([k,x])=>[k,x.value]))
  const values=()=>inputs.map(x=>x.value)
  const mixed=()=>marks.includes('範例')&&marks.some(m=>m==='已匯入'||m==='編輯中')
  function save(kind){
   if(kind==='project')check(!mixed(),'請先移除混用的範例，或換成自己的完整資料。')
   const data=pack(app,mode,kind,values(),params(),format(),marks.includes('範例'))
   const text=JSON.stringify(data,null,2)
   check(new Blob([text]).size<=6*cap,'專案超過 30 MB，請分開儲存。')
   download(mode+'-'+kind+'.json',text)
   msg('已產生本機 JSON 檔。')
  }
  if(!scrub)btn(bar,'saveProject','儲存專案',()=>save('project'))
  btn(bar,'saveProfile',kit?'儲存替代與成本規則':scrub?'儲存格式設定':'儲存參數',()=>save('profile'))
  const picker=(id,label,multiple,accept,handler)=>{
   const input=create(bar,'input',id);input.type='file';input.hidden=true;input.multiple=multiple;input.accept=accept
   btn(bar,id+'Button',label,()=>input.click())
   input.onchange=async()=>{
    const files=Array.from(input.files)
    input.value=''
    if(!files.length)return
    const version=++seq
    try{
     check(!pending.size,'請等候目前的匯入完成。')
     await handler(files,version)
    }catch(e){if(version===seq)msg(e.message)}
   }
  }
  async function read(file,limit){
   check(file.size<=limit,'檔案過大，請縮小資料範圍。')
   try{return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())}
   catch{throw Error('無法讀取，請確認 UTF-8 編碼。')}
  }
  function decode(text){
   let obj
   try{obj=JSON.parse(text)}catch{throw Error('JSON 格式不符。')}
   return validate(app,mode,obj)
  }
  function assign(i,value,example=false){
   inputs[i].value=value
   marks[i]=value?(example?'範例':'已匯入'):'空白'
   $('mark'+i).textContent=marks[i]
  }
  function apply(obj){
   if(scrub){
    jsonMode.checked=obj.format==='json';lineMode.checked=obj.format==='jsonl'
    privateFields.disabled=obj.format==='text'
    clear('格式已套用，請重新執行。')
   }else if(obj.kind==='project'){
    reset(false)
    obj.inputs.forEach((s,i)=>assign(i,s,obj.example))
    for(const [k,v] of Object.entries(obj.settings))options[k].value=v
    run()
   }else if(kit){
    const next=values().slice(0,3).concat(obj.rules)
    app.run(next)
    obj.rules.forEach((s,i)=>{
     if(marks.slice(0,3).includes('範例')&&s&&s!==app.inputs[i+3].sample){
      inputs[i+3].value=s;marks[i+3]='編輯中';$('mark'+(i+3)).textContent='自訂規則'
     }else assign(i+3,s,marks.slice(0,3).includes('範例'))
    })
    clear('規則已套用，請核對並重新執行。')
   }else{
    for(const [k,v] of Object.entries(obj.settings))options[k].value=v
    clear('設定已套用，請重新執行。')
   }
  }
  picker('openPortable',scrub?'載入格式設定':'載入專案或設定',false,'.json',async([file],version)=>{
   const obj=decode(await read(file,6*cap))
   if(version!==seq)return
   detach();apply(obj)
   msg(obj.kind==='project'?'已載入專案。':'已套用設定。')
  })
  let tracking=progress(),opening=0,refresh=()=>{}
  if(scrub)window.portableReviewed=()=>{tracking.confirm();refresh()}
  const detach=()=>{opening++;tracking.detach()}
  const clearProgress=()=>{detach();tracking=progress();refresh=()=>{}}
  const resetList=()=>{clearProgress();seq++;rowHost.replaceChildren();msg('')}
  const batchButton=scrub?'批次掃描檔案':'批次分析專案'
  picker('batchFiles',batchButton,true,scrub?'.txt,.log,.json,.jsonl,.csv':'.json',async(files,version)=>{
   clearProgress();rowHost.replaceChildren()
   check(files.length<=20&&files.reduce((n,f)=>n+f.size,0)<=6*cap,'批次上限 20 檔，共 30 MB。')
   const reports=[],kind=format()
   const words=scrub&&marks[1]!=='範例'?inputs[1].value:''
   const fields=scrub?privateFields.value:''
   const labels=[],deltas=[]
   let valid=0
   for(const [i,file] of files.entries()){
    if(version!==seq)return
    msg('正在處理 '+(i+1)+' / '+files.length)
    const label=scrub?'第 '+(i+1)+' 檔':file.name
    let message,ok=false,details={}
    try{
     const text=await read(file,scrub?cap:6*cap)
     if(version!==seq)return
     if(scrub){
      check(!text.includes('\0'))
      message='命中 '+batchMask(app,text,kind,words,fields)+' 處，待人工覆核'
     }else{
      const obj=decode(text)
      check(obj.kind==='project','需選取完整專案。')
      const result=app.run(obj.inputs,obj.settings)
      details={metrics:metrics(result.stats),example:obj.example}
      message=(obj.example?'範例 · ':'')+result.stats.map(([k,v])=>k+' '+v).join(' / ')
     }
     valid++;ok=true
    }catch{message=scrub?'無法掃描，請核對格式與大小':'無法分析，請確認為同工具的完整專案。'}
    if(version!==seq)return
    const line=create(rowHost,'div');line.className='actions'
    labels.push(create(line,'span','',label+' · '+message))
    if(!scrub)deltas.push(create(line,'span'))
    reports.push({label,ok,message,...details})
    if(ok)btn(line,'batchOpen'+i,scrub?'開啟原稿並覆核':'開啟專案',async()=>{
     const token=seq,request=++opening
     const text=await read(file,scrub?cap:6*cap)
     if(token!==seq||request!==opening)return
     if(scrub){
      reset(false);assign(0,text);assign(1,words)
      privateFields.value=fields
      apply({format:kind});run(true);tracking.open(i)
     }else{apply(decode(text));$('result').scrollIntoView({block:'start'})}
     msg('已開啟 '+label+'。'+(scrub?'下載前請逐行覆核。':''))
    })
   }
   if(version!==seq)return
   if(scrub){
    const counter=create(rowHost,'p','batchProgress')
    refresh=()=>{
     const done=tracking.snapshot()
     counter.textContent='已覆核並請求下載 '+done.length+' / '+valid+' 檔，掃描失敗 '+(files.length-valid)+' 檔。請另確認瀏覽器是否完成下載。'
     reports.forEach((r,i)=>{
      if(done.includes(i+1))labels[i].textContent=r.label+' · '+r.message.split('，')[0]+'，已覆核並請求下載'
     })
    }
    refresh()
   }else if(valid){
    const title=create(rowHost,'label','','比較基準 ')
    const select=create(title,'select','batchBaseline')
    reports.forEach((r,i)=>{if(r.ok)create(select,'option','',(i+1)+' · '+r.label).value=i})
    create(rowHost,'p','','差異為各專案減基準，正數表示數量增加。請先核對不同專案的訂單範圍與參數。')
    const compared=()=>compare(reports,Number(select.value))
    select.onchange=()=>compared().forEach((r,i)=>{
     if(r.ok)deltas[i].textContent=i===r.baseline-1?'比較基準':(r.mixedExample?'含範例與自有資料 · ':'')+'差異 '+Object.entries(r.delta).map(([k,v])=>k+' '+(v>0?'+':'')+v).join(' / ')
    })
    select.onchange()
    btn(rowHost,'batchReport','下載批次統計 JSON',()=>download(mode+'-batch.json',JSON.stringify(compared(),null,2)))
   }
   msg('已處理 '+files.length+' 檔，成功 '+valid+' 檔。'+(scrub?'清單只顯示檔案順序及筆數。':''))
  })
  btn(bar,'clearBatch','清除批次',resetList)
  create(root,'small','',scrub?'每批 1–20 個同格式 UTF-8 檔案，每檔最多 30 萬字元。清除批次後，請另按「清空輸入」移除已開啟的原稿。':'每批 1–20 個專案，總計最多 30 MB。每個專案沿用自己的參數，開啟專案會取代當前輸入。')
  for(const id of ['empty','example','jsonExample'])$(id)?.addEventListener('click',resetList)
  const cancel=()=>{detach();seq++}
  for(const host of [$('inputs'),$('controls')]){
   host.addEventListener('input',cancel);host.addEventListener('change',cancel)
  }
 }
})()
