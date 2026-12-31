const v=require('vscode'),assert=require('node:assert/strict'),fs=require('node:fs')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
exports.run=async()=>{
 const result=process.env.YC_TEST_LOG
 try{
 const ext=v.extensions.getExtension('local-yc-lab.yc-lab-privacy-guard')
 assert(ext)
 await ext.activate()
 const src=await v.workspace.openTextDocument({language:'plaintext',content:'owner=demo@example.org'})
 const ed=await v.window.showTextDocument(src)
 await v.commands.executeCommand('ycGuard.preview')
 const preview=v.workspace.textDocuments.find(x=>x.uri.scheme==='yc-guard')
 assert(preview&&preview.getText().includes('[MASK-1]'))
 assert(!preview.getText().includes('demo@example.org'))
 assert.equal(src.getText(),'owner=demo@example.org')
 let events=0
 const sub=v.workspace.onDidChangeTextDocument(e=>{if(e.document===preview)events++})
 for(let i=0;i<4;i++){
  assert(await ed.edit(e=>e.insert(src.positionAt(src.getText().length),'\n'+i+' token=fake-value-'+i)))
 }
 await wait(850)
 assert(preview.getText().includes('[MASK-5]'))
 assert(!preview.getText().includes('fake-value'))
 assert(src.getText().includes('fake-value-3'))
 const updates=events;sub.dispose()
 assert.equal(updates,1)
 assert(v.workspace.fs.isWritableFileSystem('yc-guard')!==true)
 await v.commands.executeCommand('ycGuard.stop')
 await wait(300)
 assert(preview.getText().includes('已清空'))
 fs.writeFileSync(result,JSON.stringify({ok:true,version:v.version,updates,sourceUnchangedByGuard:true,cleared:true}))
 }catch(e){fs.writeFileSync(result,JSON.stringify({ok:false,error:String(e),stack:e.stack}));throw e}
}
