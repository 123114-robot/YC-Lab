'use strict'
window.bindWorkbook=function(host,apply,options=()=>({})){
 const box=document.createElement('details')
 box.className='importer'
 box.open=true
 box.innerHTML='<summary>從 Excel 選取多張工作表</summary><p>選擇同一本 .xlsx 的前期、本期與選填歷史表。首列需為範例表頭，請先將公式轉為值。限 5 MB、每表 20,000 筆，只處理可信來源的檔案。</p><div class="actions"><input aria-label="Excel 活頁簿" type="file" id="xlsx" accept=".xlsx"><a href="metric-example.xlsx" download>下載範本</a></div><div class="actions" id="mapping" hidden></div><p role="status" id="bookStatus"></p>'
 host.before(box)
 const picker=box.querySelector('#xlsx'),map=box.querySelector('#mapping'),status=box.querySelector('#bookStatus')
 let version=0
 const reset=()=>{version++;map.replaceChildren();map.hidden=true;status.textContent='';picker.value=''}
 picker.onchange=async()=>{
  const file=picker.files[0]
  if(!file)return
  reset()
  const stamp=version
  status.textContent='正在本機解析，尚未替換試算資料。'
  try{
   if(!/\.xlsx$/i.test(file.name)||file.size>5242880)throw Error('請選取 5 MB 以內的 XLSX')
   const book=new ExcelJS.Workbook()
   try{await book.xlsx.load(await file.arrayBuffer())}catch{throw Error('無法開啟此活頁簿，請確認為未加密的 XLSX')}
   if(stamp!==version)return
   const sheets=book.worksheets.filter(s=>s.state==='visible'||!s.state)
   if(sheets.length<2)throw Error('需有兩張以上可見工作表')
   const select=['前期','本期','歷史'].map((name,i)=>{
    const label=document.createElement('label'),x=document.createElement('select')
    label.textContent=name;x.id='sheet'+i
    x.add(new Option(i===2?'不使用':'請選取',''))
    sheets.forEach((s,j)=>x.add(new Option(s.name,j)))
    const rx=[/^(前期|before|previous)$/i,/^(本期|after|current)$/i,/^(歷史|歷史基準|history)$/i]
    const match=sheets.findIndex(s=>rx[i].test(s.name.trim()))
    if(match>=0)x.value=String(match)
    label.append(x);map.append(label);return x
   })
   const button=document.createElement('button')
   button.textContent='確認並分析';button.id='applyBook';button.className='primary'
   button.onclick=()=>{
    try{
     const ids=select.map(x=>x.value).filter(Boolean)
     if(!select[0].value||!select[1].value||new Set(ids).size!==ids.length)throw Error('請選擇不同的前期及本期表，歷史表不得重複。')
     const inputs=select.map(x=>{
      if(!x.value)return ''
      const sheet=sheets[Number(x.value)],rows=[]
      const width=sheet.columnCount
      if(sheet.rowCount>20001||width>64)throw Error('超過每表 20,000 筆或 64 欄上限')
      sheet.eachRow(row=>{
       const vals=Array.from({length:width},(_,idx)=>{
        const c=row.getCell(idx+1),v=c.value
        if(v==null)return ''
        if(v instanceof Date)return v.toISOString().slice(0,10)
        if(typeof v==='object')throw Error(sheet.name+' '+c.address+' 含公式或特殊值，請轉為純值')
        return String(v)
       })
       if(vals.some(v=>v.trim()))rows.push(vals)
      })
      if(rows.length<2)throw Error(sheet.name+' 沒有足夠的資料')
      const text=Papa.unparse(rows)
      if(text.length>5242880)throw Error('工作表轉換後超過 5 MB')
      return text
     })
     app.run(inputs,options())
     const names=select.map(x=>x.selectedOptions[0].text)
     apply(inputs,names)
     reset();status.textContent='已載入 '+names.filter(x=>x!=='不使用').join(' / ')+'。'
    }catch(e){status.textContent='未替換資料。'+e.message}
   }
   map.append(button);map.hidden=false
   status.textContent='已讀取 '+file.name+'，請核對工作表對應。'
  }catch(e){if(version===stamp)status.textContent='匯入失敗，保留原輸入。'+e.message}
 }
 return reset
}
