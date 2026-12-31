'use strict'
const mask=require('./app.js')
function render(doc){
 try{
  const raw=doc.getText()
  if(!raw.trim())return '(空白文件)'
  const result=doc.languageId==='json'?mask.jsonDraft(raw):mask.run([raw])
  return '僅供覆核 · '+result.rows.length+' 處遮罩，可能漏判，分享前請逐行檢查。\n\n'+result.masked
 }catch{return '無法遮罩。請檢查 JSON 格式與文件大小，未顯示原文。'}
}
function register(v,context){
 const changed=new v.EventEmitter()
 const target=v.Uri.parse('yc-guard:/masked-preview.txt')
 let source=null,timer
 const clear=()=>{clearTimeout(timer);source=null;changed.fire(target)}
 const provider={onDidChange:changed.event,provideTextDocumentContent(){return source?render(source):'預覽已清空。'}}
 const open=async()=>{
  const doc=v.window.activeTextEditor?.document
  if(!doc||!['file','untitled'].includes(doc.uri.scheme)||!v.workspace.isTrusted){
   v.window.showWarningMessage('請在受信任工作區開啟本機文件。');return
  }
  source=doc
  const preview=await v.workspace.openTextDocument(target)
  changed.fire(target)
  await v.window.showTextDocument(preview,{viewColumn:v.ViewColumn.Beside,preserveFocus:true,preview:true})
 }
 context.subscriptions.push(changed,v.workspace.registerTextDocumentContentProvider('yc-guard',provider),
 v.commands.registerCommand('ycGuard.preview',open),v.commands.registerCommand('ycGuard.stop',clear),
 v.workspace.onDidChangeTextDocument(({document})=>{
  if(document!==source)return
  clearTimeout(timer);timer=setTimeout(()=>changed.fire(target),250)
 }),
 v.workspace.onDidCloseTextDocument(doc=>{
  if(doc===source||doc.uri.toString()===target.toString())clear()
 }),{dispose(){clearTimeout(timer);source=null}})
}
module.exports={activate:context=>register(require('vscode'),context),register,render}
