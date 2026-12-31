#!/usr/bin/env node
'use strict'
// No network or third-party package installation. Only emit counters and the
// path-free summary. Do not echo filenames or parsing exceptions into CI logs.
const fs=require('node:fs')
const path=require('node:path')
function main(args){
  if(args.length===1&&args[0]==='--help'){
    console.log('node cli.cjs EXPECTED ACTUAL [--kind both|paired|client|server] [--slow-ms 200] [--p95-ms 200] [--error-points 5] [--normalize-ids] [--fail-on all|gates|none] [--fail-pairs]')
    return
  }
  let stage='usage'
  try{
    const files=args.slice(0,2)
    if(files.length!==2||files.some(f=>f.startsWith('--')))throw Error()
    const opts={kind:'both',slowMs:200,p95Ms:200,errorPoints:5,normalizeIds:0}
    let failOn='all'
    const switches=new Map([['--slow-ms','slowMs'],['--p95-ms','p95Ms'],['--error-points','errorPoints']])
    const seen=new Set()
    for(let i=2;i<args.length;i++){
      const name=args[i]
      if(seen.has(name))throw Error()
      seen.add(name)
      if(name==='--fail-pairs')continue
      if(name==='--normalize-ids'){opts.normalizeIds=1;continue}
      const value=args[++i]
      if(name==='--kind'&&['client','server','both','paired'].includes(value))opts.kind=value
      else if(name==='--fail-on'&&['all','gates','none'].includes(value))failOn=value
      else if(switches.has(name)&&/^\d+$/.test(value)){
        const n=Number(value)
        if(n<1 || n>(name==='--error-points'?100:1e9))throw Error()
        opts[switches.get(name)]=n
      }else throw Error()
    }
    const failPairs=seen.has('--fail-pairs')
    if(failPairs&&(opts.kind!=='paired'||failOn==='none'))throw Error()
    stage='dependencies'
    require(fs.existsSync(path.join(__dirname,'runtime.js'))?'./runtime.js':'../runtime.js')
    const app=require('./app.js')
    const texts=files.map((f,i)=>{
      stage=i?'actual':'expected'
      const stat=fs.statSync(f)
      if(!stat.isFile()||stat.size>5*1024*1024)throw Error()
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(f))
      if(!raw.trim()||raw.includes('\0'))throw Error()
      if(i===1&&failPairs&&!raw.trim().startsWith('{'))throw Error()
      return app.sanitizeInput(raw,opts.kind)
    })
    stage='comparison'
    const {counts,summary,pairAudit}=app.run(texts,opts)
    if(failPairs&&!pairAudit?.actual){stage='actual';throw Error()}
    const issue=!!(pairAudit?.actual?.unpaired||pairAudit?.actual?.statusMismatches)
    const regression=counts.endpointRegressions>0||counts.differences>0
    const failed=(failPairs&&issue)||(failOn==='all'?regression:failOn==='gates'?counts.endpointRegressions>0:false)
    console.log(JSON.stringify({version:'0.7',failOn,failPairs,failed,regression,options:opts,counts,pairAudit,summary}))
    process.exitCode=failed?1:0
  }catch{
    console.log(JSON.stringify({version:'0.7',failed:true,error:stage,help:'node cli.cjs --help'}))
    process.exitCode=2
  }
}
main(process.argv.slice(2))

