'use strict'
const app={
 title:'交接記錄遮罩',subtitle:'可選擇保留 JSON 結構、指定敏感欄位，或遮罩一般日誌。修改後須重新掃描。',options:[],
 inputs:[{label:'原始記錄',hint:'純文字、日誌或 JSON 文字。最多 300,000 字元。請先用虛構資料測試。',sample:'[10:42] owner=demo@example.org\nAuthorization: Bearer demo-only-123\n{"password":"sample value","team":"柏木組"}\n電話 +886 912-345-678\n✅ batch 128 finished'},
 {optional:true,label:'額外遮罩詞（選填）',hint:'每行一個詞，區分大小寫，最多 50 個。可填姓名、專案代號。',sample:'柏木組'}],
 audit(text,extra=''){
  return app.run([text,extra],true).rows
 },
 benchmark(){
  const cases=[
   ['電子郵件','demo@sample.org','demo@sample.org'],
   ['電話','電話 0912-111-222','0912-111-222'],
   ['帶密碼網址','https://demo:fake-pass@example.test/api','fake-pass'],
   ['查詢簽名','GET /x?sig=fake-signature&v=2','fake-signature'],
   ['多行欄位','password: |\n  demo-value','demo-value'],
   ['格式化憑證','eyJaaaaaaa.abcdefghijk.fake-signature','fake-signature'],
   ['未標示姓名','聯絡人 王小明','王小明'],
   ['一般文字','basic salary'],
   ['狀態碼','GET /health 200'],
   ['日期','2026-12-01'],
   ['一般欄名','secret_count=7'],
   ['金額','總計 123456']
  ]
  return cases.map(([label,text,secret])=>{
   const result=app.run([text]).masked
   return [label,secret?(result.includes(secret)?'漏判':'已遮罩'):(text===result?'保留':'誤判')]
  })
 },
 run([raw,extra=''],audit=false){
 if(!raw.trim()||raw.length>300000)throw Error('請輸入 1 至 300,000 字元的記錄')
 raw=raw.replace(/\r\n?|\u2028|\u2029/g,'\n')
 const words=[...new Set(extra.split(/\r\n?|\n/).map(x=>x.trim()).filter(Boolean))].sort((a,b)=>b.length-a.length)
 if(words.length>50||words.some(x=>x.length>128))throw Error('額外遮罩詞限 50 個，每個最多 128 字元')
 const found=[]
 const markers=new Uint8Array(raw.length)
 if(audit)for(const m of raw.matchAll(/\[MASK-\d+\]/g))markers.fill(1,m.index,m.index+m[0].length)
 function add(type,start,end){
  if(audit&&/^\[MASK-\d+\]$/.test(raw.slice(start,end)))return
  if(end>start)found.push({type,start,end})
  if(found.length>25000)throw Error('候選超過 25,000，請分段處理')
 }
 function collect(type,re){
  for(const m of raw.matchAll(re))add(type,m.index,m.index+m[0].length)
 }
 collect('私鑰區塊',/-----BEGIN [A-Z0-9 ]{0,36}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]{0,36}PRIVATE KEY-----|$)/g)
 collect('授權資料',/\bbearer[ \t]+[^\s"',;]+/gi)
 for(const m of raw.matchAll(/\bbasic[ \t]+([\w+/-]{6,}={0,2})(?=[\s"',;]|$)/gi)){
  const token=m[1]
  if(/[=+/_0-9-]/.test(token)||(/[A-Z]/.test(token)&&/[a-z]/.test(token))||token.length>=16)
   add('授權資料',m.index,m.index+m[0].length)
 }
 collect('網址帳密',/\b[a-z][a-z0-9+.-]{0,20}:\/\/[^/\s?#@]{1,512}@/gi)
 collect('分段憑證',/\beyJ[\w-]{5,}\.[\w-]{6,}\.[\w-]{4,}/g)
 for(const m of raw.matchAll(/[?&](?:sig|signature|x-amz-signature|x-goog-signature|key|access_key|auth)=([^\s&#"']+)/gi)){
  add('網址參數',m.index+m[0].length-m[1].length,m.index+m[0].length)
 }
 // Search keys independently so unquoted fields don't hide multiline values later on the same line.
 const keys=/["']?(?:password|passwd|pwd|api[ _-]?key|client[ _-]?secret|secret|(?:access|refresh|id|auth)[ _-]?token|token|authorization|cookie|set-cookie|密碼|金鑰|密钥|密码|權杖|令牌)(?:\\?["'])?\s*(?:[:=：]|,\s*(?=["']))\s*/gi
 let through=0
 for(const key of raw.matchAll(keys)){
  const start=key.index+key[0].length
  if(start<through)continue
  if(audit&&raw.startsWith('[MASK-',start)&&/^\[MASK-\d+\](?=[ \t]*(?:[,}\]\n]|$))/.test(raw.slice(start,start+100)))continue
  let end=start
  const q=raw[start]
  if((q==='"'||q==="'")&&raw.startsWith(q.repeat(3),start)){
   const close=raw.indexOf(q.repeat(3),start+3)
   end=close<0?raw.length:close+3
   through=end
  }else if(q==='"'||q==="'"){
   end++
   while(end<raw.length){
    if(raw[end]==='\\'){end=Math.min(raw.length,end+2);continue}
    if(raw[end++]===q){
     if(raw[end]===q){end++;continue}
     break
    }
   }
   through=end
  }else{
   end=raw.indexOf('\n',start)
   if(end<0)end=raw.length
   if((q==='|'||q==='>')&&/^[|>][+-]?\s*(?:#.*)?$/.test(raw.slice(start,end))){
    while(end<raw.length&&/[ \t\n]/.test(raw[end+1]||'')){
     end=raw.indexOf('\n',end+1)
     if(end<0)end=raw.length
    }
   }
  }
  add('憑證欄位',start,end)
 }
 collect('常見金鑰',/\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-)[\w-]{8,}/g)
 collect('電子郵件',/[\w.+-]{1,96}@[\w.-]{1,190}\.[A-Za-z]{2,24}\b/g)
 collect('電話候選',/(?:\+\d[\d ()-]{7,20}\d|\b09\d{2}[- ]?\d{3}[- ]?\d{3}\b)/g)
 // Combine overlapping literal terms without leaking suffixes.
 for(const word of words){
  for(let pos=raw.indexOf(word);pos!==-1;pos=raw.indexOf(word,pos+1)){
   if(!markers[pos]||!markers[pos+word.length-1])add('自訂詞',pos,pos+word.length)
  }
 }
 const ranges=[]
 for(const f of found.sort((a,b)=>a.start-b.start||b.end-a.end)){
  const last=ranges.at(-1)
  if(last&&last.end>f.start)last.end=Math.max(last.end,f.end)
  else ranges.push(f)
 }
 const occupied=new Set(Array.from(raw.matchAll(/\[MASK-\d+\]/g),m=>m[0]))
 let serial=0
 let masked='',pos=0,line=1
 const rows=ranges.map(({type,start,end},i)=>{
 const prefix=raw.slice(pos,start),span=raw.slice(start,end)
 line+=prefix.split('\n').length-1
 let id;do{id='[MASK-'+(++serial)+']'}while(occupied.has(id))
 const at=line
 line+=span.split('\n').length-1
 masked+=prefix+id+'\n'.repeat(line-at)
 pos=end
 return [id,type,at,line]
 })
 masked+=raw.slice(pos)
 return {masked,stats:[['遮罩區段',rows.length],['辨識類別',new Set(rows.map(r=>r[1])).size],['總行數',raw.split('\n').length]],headers:['代號','類別','起始行','結束行'],rows,flags:rows.map(()=>true),note:'僅依規則辨識，可能漏掉姓名、未標示的金鑰及特殊格式。未加引號的機密欄位會遮到行尾。輸出為純文字，可能改變 JSON 結構。'}
 }
}
if(typeof module!=='undefined')module.exports=app

// Process validated JSON tokens directly so numeric literals keep their original precision.
// Sensitive properties are masked as a unit, including object and array values.
app.jsonDraft=function(raw,extra='',fields='',audit=false){
 if(!raw.trim()||raw.length>300000)throw Error('JSON 限 1 至 300,000 字元')
 try{JSON.parse(raw)}catch{throw Error('JSON 格式錯誤，請檢查括號、引號和逗號。')}
 const normalize=k=>k.toLowerCase().replace(/[_\s.-]/g,'')
 const secret=new Set('password passwd pwd secret token accesstoken refreshtoken idtoken authtoken clientsecret apikey authorization cookie setcookie apikey privatekey passphrase authheader sessionid 密碼 密钥 金鑰 密码 權杖 令牌'.split(' '))
 const custom=fields.split(/[,，\n]+/).map(normalize).filter(Boolean)
 if(custom.length>100)throw Error('自訂欄位最多 100 個')
 custom.forEach(k=>secret.add(k))
 let pos=0,line=1,cursor=0,serial=0,output='',scanned=0
 const rows=[],reserved=new Set(raw.match(/\[MASK-\d+\]/g)||[])
 for(const match of raw.matchAll(/"(?:\\[\s\S]|[^"\\])*"/g)){
  if(match[0].includes('\\'))for(const id of JSON.parse(match[0]).match(/\[MASK-\d+\]/g)||[])reserved.add(id)
 }
 const token=/\s*("(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,"]+)/gy
 function next(){
  token.lastIndex=pos
  const m=token.exec(raw)
  if(!m||++scanned>80000)throw Error('JSON 過大，請分檔處理')
  pos=token.lastIndex
  line+=m[0].split('\n').length-1
  return {s:m[1],start:pos-m[1].length,line}
 }
 function mask(type,t){
  if(rows.length>=10000)throw Error('遮罩欄位超過 10,000，請縮小檔案')
  let id
  do{id='[MASK-'+(++serial)+']'}while(reserved.has(id))
  output+=raw.slice(cursor,t.start)+JSON.stringify(id)
  cursor=pos
  rows.push([id,type,t.line,line])
 }
 function value(t,depth,privateKey=false,skip=false){
  if(depth>64)throw Error('JSON 超過 64 層')
  const obj=t.s==='{',array=t.s==='['
  if(obj||array){
   const end=obj?'}':']',names=new Set()
   let item=next()
   while(item.s!==end){
    let hide=false
    if(obj){
     const name=JSON.parse(item.s)
     if(names.has(name))throw Error('JSON 同一物件有重複欄位，請先整理。')
     names.add(name)
     hide=secret.has(normalize(name))||/(?:token|password|apikey|secret|privatekey|sessionid|passphrase)$/.test(normalize(name))
     if(!privateKey&&!skip&&name.trim()&&app.run([name,extra],true).rows.length)throw Error('欄位名稱本身疑似敏感，請先改名。')
     next();item=next()
    }
    value(item,depth+1,hide,skip||privateKey)
    item=next()
    if(item.s===',')item=next()
   }
  }
  if(skip)return
  const text=t.s.startsWith('"')?JSON.parse(t.s):t.s
  if(audit&&/^\[MASK-\d+\]$/.test(text))return
  if(privateKey)mask('指定欄位',t)
  else if(!obj&&!array&&text.trim()&&app.run([text,extra],audit).rows.length)mask('內容命中',t)
 }
 value(next(),0)
 const masked=output+raw.slice(cursor)
 JSON.parse(masked)
 return {masked,stats:[['遮罩值',rows.length],['指定欄位',rows.filter(r=>r[1]==='指定欄位').length],['內容命中',rows.filter(r=>r[1]==='內容命中').length]],headers:['代號','類別','起始行','結束行'],rows,flags:rows.map(()=>true),note:'命中的值整個改為遮罩字串，包含指定欄位下的物件或陣列。未命中數字保留原精度。請覆核欄位名稱和未標示的識別資訊。'}
}
function parseJsonLines(raw,extra,fields,audit){
 if(!raw.trim()||raw.length>300000)throw Error('JSONL 限 1 至 300,000 字元')
 const lines=raw.split(/\r\n?|\n/)
 if(lines.length>10001)throw Error('JSONL 最多 10,000 行及末尾換行')
 const slots=[],items=[]
 lines.forEach((line,i)=>{
  if(!line.trim())return
  if(i>=10000)throw Error('JSONL 最多 10,000 行')
  try{
   const obj=JSON.parse(line)
   if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error()
  }catch{throw Error('JSONL 第 '+(i+1)+' 行須為完整 JSON 物件，未輸出任何資料。')}
  slots.push(i);items.push(line.trim())
 })
 // Scan in one pass so placeholder IDs are unique even across records.
 const result=app.jsonDraft('['+items.join(',\n')+']',extra,fields,audit)
 result.masked.slice(1,-1).split(',\n').forEach((value,i)=>{lines[slots[i]]=value})
 result.masked=lines.join('\n')
 for(const row of result.rows){row[2]=slots[row[2]-1]+1;row[3]=slots[row[3]-1]+1}
 result.stats.push(['記錄數',items.length])
 result.note='JSONL 每行一個物件，保留空行，統一使用 LF 換行。'+result.note
 return result
}
app.jsonLines=parseJsonLines
app.maskSelected=function(text,word){
 if(!word||word.length>128||/[\r\n]/.test(word)||word.includes('[MASK-'))throw Error('請選取同一行的 1 至 128 字元，避開既有遮罩代號。')
 const ids=new Set(text.match(/\[MASK-\d+\]/g)||[])
 let serial=0,n=0
 const result=text.split(/(\[MASK-\d+\])/g).map((part,i)=>i%2?part:part.replaceAll(word,()=>{
  if(++n>10000)throw Error('命中超過一萬處，請縮小範圍。')
  let id
  do{id='[MASK-'+(++serial)+']'}while(ids.has(id))
  return id
 })).join('')
 if(!n||result.length>300000)throw Error('沒有可替換內容或結果超過 30 萬字元。')
 return result
}
