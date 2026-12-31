'use strict'
if(typeof module!=='undefined')globalThis.Papa=require('./papaparse.min.js')
function num(value,label,min=0,max=1e9,integer=true){
 const s=String(value??'').trim(),n=Number(s)
 if(!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)||!Number.isFinite(n)||n<min||n>max||(integer&&!Number.isSafeInteger(n)))throw Error(label+' 請填 '+min+' 至 '+max+' 的'+(integer?'整數':'數值'))
 return n
}
function csv(text,fields){
 if(!text.trim())throw Error('請提供 CSV 表頭及至少一列資料')
 const {data,errors}=Papa.parse(text.replace(/^\uFEFF/,''),{skipEmptyLines:'greedy',delimitersToGuess:[',','\t',';']})
 if(errors.length)throw Error('CSV 格式錯誤，請檢查引號和分隔符號')
 if(data.length<2||data.length>20001)throw Error('每表限 1 至 20,000 筆')
 const norm=x=>x.trim().toLowerCase().replace(/[ _-]/g,'')
 const head=data.shift().map(norm)
 if(head.includes('')||new Set(head).size!==head.length)throw Error('表頭空白或重複')
 const cols=Object.entries(fields).map(([key,aliases])=>{
 const match=[key,...aliases].map(norm)
 const indices=head.flatMap((s,i)=>match.includes(s)?[i]:[])
 if(indices.length!==1)throw Error((indices.length?'重複':'缺少')+'欄位 '+(aliases[0]||key)+' ('+key+')')
 return [key,indices[0]]
 })
 return data.map((r,j)=>{
 if(r.length!==head.length)throw Error('第 '+(j+2)+' 列欄數與表頭不同')
 return Object.fromEntries(cols.map(([k,i])=>[k,r[i].trim()]))
 })
}
if(typeof module!=='undefined')Object.assign(globalThis,{csv,num})
if(typeof module!=='undefined')module.exports={csv,num}
