const app = (() => {
  const limit = 1200;
  const hint = '可匯入 CSV、HAR 或 OTLP JSON。CSV 依序填方法、路徑、狀態碼、耗時毫秒（可空白）。OTLP 會合併客戶端與伺服器端的 HTTP 事件，建議先選單側資料。路徑仍可能含個資，請先去識別。';
  const header = '方法,路徑,狀態碼';
  const writes = new Set(['POST','PUT','PATCH','DELETE']);
  // Retain 64-bit nanoseconds until after subtraction. Never infer elapsed time
  // from an already-rounded epoch number on an older JSON parser.
  function parseJSON(raw){
    try{
      return JSON.parse(raw,(key,value,context)=>{
        if((key==='startTimeUnixNano'||key==='endTimeUnixNano') && typeof value==='number'){
          return context?.source??(Number.isSafeInteger(value)?String(value):null);
        }
        return value;
      });
    }catch{throw Error('HAR 或 OTLP JSON 格式錯誤。');}
  }
  function httpSpans(resources,kind){
    if(!Array.isArray(resources))throw Error('OTLP 缺少 resourceSpans 陣列。');
    const result=[];
    let position=0;
    function nanos(value){
      if(typeof value!=='string'||!/^\d{1,20}$/.test(value)||BigInt(value)>18446744073709551615n){
        throw Error('OTLP 第 '+position+' 個 span 時間無效。請用十進位奈秒字串。');
      }
      return BigInt(value);
    }
    for(const resource of resources){
      const scopes=resource?.scopeSpans??resource?.instrumentationLibrarySpans;
      if(!Array.isArray(scopes))throw Error('OTLP 缺少 scopeSpans 陣列。');
      for(const scope of scopes){
        if(!Array.isArray(scope?.spans))throw Error('OTLP 缺少 spans 陣列。');
        for(const span of scope.spans){
          position++;
          const k=String(span?.kind??'').toUpperCase().replace(/^SPAN_KIND_/,'');
          const side=k==='3'||k==='CLIENT'?'client':k==='2'||k==='SERVER'?'server':null;
          if(!side || kind!=='both'&&kind!=='paired'&&kind!==side)continue;
          const attrs=span.attributes??[];
          if(!Array.isArray(attrs))throw Error('OTLP attributes 應為陣列。');
          const fields=new Map();
          for(const attr of attrs){
            if(!['http.request.method','http.method','http.route','url.path','http.target','url.full','http.url','http.response.status_code','http.status_code'].includes(attr?.key))continue;
            if(fields.has(attr.key))throw Error('OTLP 第 '+position+' 個 span 的 HTTP 屬性重複。');
            fields.set(attr.key,attr.value?.stringValue??attr.value?.intValue);
          }
          const method=fields.get('http.request.method')??fields.get('http.method');
          if(![...fields.keys()].some(k=>k.startsWith('http.')))continue;
          const path=fields.get('http.route')||fields.get('url.path')||fields.get('http.target')||fields.get('url.full')||fields.get('http.url');
          if(!method||!path)throw Error('OTLP 第 '+position+' 個 HTTP span 缺少方法或路徑。');
          let status=fields.get('http.response.status_code')??fields.get('http.status_code');
          if(status==null){
            if(!['2','STATUS_CODE_ERROR','ERROR'].includes(String(span.status?.code)))throw Error('OTLP 第 '+position+' 個 span 無 HTTP 狀態碼，且未標示失敗。');
            status=0;
          }
          const start=nanos(span.startTimeUnixNano),elapsed=nanos(span.endTimeUnixNano)-start;
          if(elapsed<0n||elapsed>1000000000000000n)throw Error('OTLP 第 '+position+' 個 span 起訖時間不合理。');
          const id=side==='client'?span.spanId:span.parentSpanId;
          const key=typeof span.traceId==='string'&&typeof id==='string'&&
            /^(?!0+$)[a-f0-9]{32}$/i.test(span.traceId)&&/^(?!0+$)[a-f0-9]{16}$/i.test(id)
            ? (span.traceId+id).toLowerCase():null;
          result.push({key,side,method,path,status,start,elapsedMs:Number(elapsed)/1e6});
          if(result.length>limit)throw Error('OTLP HTTP 步驟超過 '+limit+'。');
        }
      }
    }
    if(!result.length)throw Error('OTLP 找不到符合條件的 HTTP 客戶端或伺服器 span。');
    if(kind==='paired'){
      const pairs=new Map();
      for(const row of result){
        row.auditSide=row.side;
        row.peerStatus='';
        if(!row.key)continue;
        if(!pairs.has(row.key))pairs.set(row.key,{client:[],server:[]});
        pairs.get(row.key)[row.side].push(row);
      }
      for(const {client,server} of pairs.values()){
        if(client.length===1&&server.length===1&&client[0].method===server[0].method){
          client[0].peerStatus=server[0].status;
          server[0].duplicate=true;
        }
      }
    }
    return result.sort((a,b)=>a.start<b.start?-1:a.start>b.start?1:0);
  }
  function load(text, normalize = false, kind='both') {
    const raw = text.trim();
    let inputs;
    if (raw.startsWith('{')) {
      const data=parseJSON(raw);
      if(Object.hasOwn(data,'resourceSpans'))inputs=httpSpans(data.resourceSpans,kind);
      else{
        const entries = data?.log?.entries;
        if (Array.isArray(entries) && entries.length <= limit) {
          inputs = entries.map(e => ({
            method:e?.request?.method, path:e?.request?.url, status:e?.response?.status,
            elapsedMs:e?.time===-1?null:e?.time
          }));
        } else if (Array.isArray(entries)) inputs = entries;
      }
      if (!inputs) throw Error('缺少 HAR log.entries 或 OTLP resourceSpans 陣列。');
    } else {
      const spec={method:['方法','請求方法'],path:['路徑','網址','url'],status:['狀態碼','狀態','statuscode']};
      const aliases=['耗時毫秒','耗時','elapsedms','durationms','time'];
      const cols=Papa.parse(raw,{preview:1,skipEmptyLines:'greedy',delimitersToGuess:[',','\t',';']}).data[0]||[];
      if(cols.some(c=>aliases.includes(c.trim().toLowerCase().replace(/[ _-]/g,''))))spec.elapsedMs=aliases;
      if(cols.some(c=>['otlp側','對端狀態','auditside','peerstatus'].includes(c.trim().toLowerCase().replace(/[ _-]/g,'')))){
        spec.auditSide=['OTLP側'];spec.peerStatus=['對端狀態'];
      }
      inputs=csv(raw,spec);
    }
    if (!inputs.length || inputs.length > limit) throw Error('每份流程需有 1 至 ' + limit + ' 步。');
    const records=[];
    inputs.forEach((r,i) => {
      const prefix = '第 ' + (i+1) + ' 步';
      const method = typeof r.method==='string' ? r.method.trim().toUpperCase() : '';
      if (!/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|TRACE|CONNECT)$/.test(method)) throw Error(prefix + '的 HTTP 方法無效。');
      let path;
      try {
        if (typeof r.path !== 'string' || !/^(https?:\/\/|\/(?!\/))/i.test(r.path) || /[\s\\]/u.test(r.path)) throw Error();
        path = new URL(r.path,'https://trace.invalid/').pathname;
      } catch { throw Error(prefix + '需要 HTTP(S) 網址或以 / 開頭的路徑。'); }
      if (normalize) path = path.split('/').map(s => /^(?:\d+|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(s) ? ':id' : s).join('/');
      if (!['number','string'].includes(typeof r.status) || !/^(?:0|[1-5]\d\d)$/.test(String(r.status))) throw Error(prefix + '的狀態碼需為 100–599，網路失敗可填 0。');
      let ms=null;
      if(r.elapsedMs!=null && r.elapsedMs!==''){
        const x=r.elapsedMs;
        if(typeof x==='number'){
          if(!Number.isFinite(x)||x<0||x>1e9)throw Error(prefix+'耗時毫秒無效。');
          ms=x;
        }else if(typeof x==='string')ms=num(x,prefix+'耗時毫秒',0,1e9,false);
        else throw Error(prefix+'耗時毫秒無效。');
        ms=Math.round(ms*1e6)/1e6;
      }
      if(r.duplicate)return;
      const auditSide=r.auditSide,peerStatus=r.peerStatus===''||r.peerStatus==null?null:Number(r.peerStatus);
      if(auditSide!==undefined){
        if(!['client','server'].includes(auditSide))throw Error(prefix+' OTLP 側別無效。');
        if(peerStatus!==null&&(auditSide!=='client'||!/^(?:0|[1-5]\d\d)$/.test(String(r.peerStatus))))throw Error(prefix+' 對端狀態無效。');
      }
      records.push({method,path,ms,status:Number(r.status),key:method+' '+path,index:records.length+1,auditSide,peerStatus});
    });
    return records;
  }

  function sanitizeInput(text,kind='both') {
    const records=load(text,false,kind),timed=records.some(r=>r.ms!=null);
    const audit=!!records[0].auditSide;
    return [header+(timed?',耗時毫秒':'')+(audit?',OTLP側,對端狀態':''),
      ...records.map(r => r.method + ',"' + (r.path.startsWith('//')?'https://trace.invalid'+r.path:r.path).replaceAll('"','""') + '",' + r.status+(timed?','+(r.ms??''):'')+(audit?','+r.auditSide+','+(r.peerStatus??''):''))].join('\n');
  }

  function auditPairs(a,b){
    const rows=[],flags=[],lines=[];
    const bad=status=>status===0||status>=400;
    function measure(steps,label){
      if(!steps[0].auditSide)return null;
      const totals={matched:0,unpaired:0,clientOnly:0,serverOnly:0,statusMismatches:0,errorDifferences:0,clientErrors:0,serverErrors:0};
      for(const step of steps){
        const client=step.auditSide==='client'?step.status:null;
        const server=step.auditSide==='server'?step.status:step.peerStatus;
        const paired=client!==null&&server!==null;
        let reason='一致';
        if(paired){
          totals.matched++;
          if(bad(client))totals.clientErrors++;
          if(bad(server))totals.serverErrors++;
          if(client!==server){
            totals.statusMismatches++;
            reason='狀態碼不同';
            if(bad(client)!==bad(server)){
              totals.errorDifferences++;
              reason=bad(client)?'僅客戶端失敗':'僅伺服器端失敗';
            }
          }
        }else{
          totals.unpaired++;
          if(client===null){totals.serverOnly++;reason='伺服器端未配對';}
          else{totals.clientOnly++;reason='客戶端未配對';}
        }
        rows.push([label,step.index,step.method,client??'—',server??'—',reason]);
        flags.push(!paired||client!==server);
      }
      lines.push(label+'流程配對 '+totals.matched+' 組，未配對 '+totals.unpaired+' 筆，狀態碼不同 '+totals.statusMismatches+' 組，其中僅一側失敗 '+totals.errorDifferences+' 組。');
      return totals;
    }
    const expected=measure(a,'預期'),actual=measure(b,'實際');
    return {expected,actual,lines,view:{title:'雙端核對',headers:['流程','去重序號','方法','客戶端狀態','伺服器端狀態','判定'],rows,flags,
      note:'依流程序號對照原表。只對同一追蹤中方法相同且父子識別碼唯一吻合的兩端配對。未配對可能因採樣、缺識別碼或多重匹配。失敗指狀態 0 或 4xx、5xx。未列原始識別碼與路徑。'}};
  }

  // Maximize the number of matching operations, then the number of matching statuses.
  function align(a,b) {
    const n = a.length, m = b.length, stride=m+1;
    const dp = new Uint32Array((n+1)*stride);
    const reward = (i,j) => limit+1 + Number(a[i].status===b[j].status);
    for (let i=n-1;i>=0;i--) for (let j=m-1;j>=0;j--) {
      const k=i*stride+j;
      const diag=a[i].key===b[j].key?reward(i,j)+dp[k+stride+1]:0;
      dp[k]=Math.max(diag,dp[k+1],dp[k+stride]);
    }
    const pairs=[];
    let i=0,j=0;
    while (i<n || j<m) {
      const k=i*stride+j;
      if (i<n && j<m && a[i].key===b[j].key && dp[k]===reward(i,j)+dp[k+stride+1]) {
        pairs.push([a[i++],b[j++]]);
      } else if (j<m && (i===n || dp[k+1]>dp[k+stride])) pairs.push([null,b[j++]]);
      else pairs.push([a[i++],null]);
    }
    // A moved operation is not an extra write. Pair unmatched occurrences
    // one-to-one, preferring exact statuses before assigning changed statuses.
    const missing=pairs.filter(pair=>!pair[1]);
    const added=pairs.filter(pair=>!pair[0]);
    for(const exact of [true,false]) for(const pair of added){
      if(pair[0]) continue;
      const r=pair[1];
      const moved=missing.find(([l])=>l && l.key===r.key && (!exact || l.status===r.status));
      if(moved){
        pair[0]=moved[0];
        pair[2]=true;
        moved[0]=null;
      }
    }
    return pairs.filter(([l,r])=>l||r);
  }
  function endpoints(a,b,p95Ms,errorPoints) {
    const grouped=new Map();
    const fresh=()=>({count:0,errors:0,times:[]});
    for(const [side,steps] of [a,b].entries())for(const step of steps){
      if(!grouped.has(step.key))grouped.set(step.key,{method:step.method,path:step.path,sides:[fresh(),fresh()]});
      const metrics=grouped.get(step.key).sides[side];
      metrics.count++;
      if(step.status===0 || step.status>=400)metrics.errors++;
      if(step.ms!==null)metrics.times.push(step.ms);
    }
    const missing='—';
    const percentile=(x,p)=>x.times.length?x.times[Math.ceil(x.times.length*p/100)-1]:missing;
    const rate=x=>x.count?Number((100*x.errors/x.count).toFixed(3)):missing;
    const rows=[],flags=[],alerts=[];
    let small=0,changes=0,unmeasured=0,comparable=0;
    for(const {method,path,sides:[l,r]} of grouped.values()){
      l.times.sort((x,y)=>x-y);r.times.sort((x,y)=>x-y);
      const a95=percentile(l,95),b95=percentile(r,95);
      const pDiff=a95===missing||b95===missing?missing:Math.round((b95-a95)*1e6)/1e6;
      const paired=l.count>0 && r.count>0;
      const errorDelta=100*(r.errors*l.count-l.errors*r.count);
      const points=paired?Number((errorDelta/(l.count*r.count)).toFixed(3)):missing;
      const reasons=[],cautions=[];
      if(!paired){changes++;reasons.push(r.count?'新增端點':'缺少端點');}
      if(pDiff!==missing){
        comparable++;
        if(pDiff>=p95Ms)reasons.push('P95 變慢');
      }else if(paired){unmeasured++;cautions.push('無法比較耗時');}
      // Compare exact ratios; rounded percentages are display-only.
      if(paired&&errorDelta>=errorPoints*l.count*r.count)reasons.push('錯誤率上升');
      if([l,r].some(x=>x.times.length<x.count))cautions.push('有耗時缺值');
      if([l,r].some(x=>x.count>0&&(x.count<20||x.times.length<20))){
        small++;cautions.push('小樣本');
      }
      const reason=reasons.join('、') || (pDiff===missing?'僅比較錯誤率':'未達門檻');
      rows.push([method,path,reason,l.count,r.count,l.errors,r.errors,rate(l),rate(r),points,l.times.length,r.times.length,
        percentile(l,50),percentile(r,50),a95,b95,pDiff,cautions.join('、')||'—']);
      flags.push(reasons.length>0);
      // Share row numbers only. Paths can include private customer identifiers.
      if(paired&&reasons.length){
        const detail=['端點 #'+rows.length+' '+method,reason,'錯誤 '+l.errors+'/'+l.count+' → '+r.errors+'/'+r.count];
        if(pDiff!==missing)detail.push('P95 '+a95+' → '+b95+' 毫秒');
        if(cautions.length)detail.push(cautions.join('、'));
        alerts.push(detail.join('，'));
      }
    }
    const view={
      title:'端點彙總',
      headers:['方法','路徑','判定','預期次數','實際次數','預期錯誤','實際錯誤','預期錯誤率%','實際錯誤率%','錯誤率差(百分點)','預期計時','實際計時','預期P50','實際P50','預期P95','實際P95','P95差(毫秒)','樣本提醒','端點編號'],
      rows:rows.map((row,i)=>[...row,i+1]),flags,
      note:'依方法、路徑分組，含重試。錯誤含狀態 0 與 4xx、5xx。耗時單位為毫秒，略過缺值，排序後按樣本數乘百分位向上取整選值。任一側請求或有效計時不足 20 筆時，請保守解讀。標記包含新增、缺少與達回歸門檻的端點。'
    };
    return {view,alerts,small,changes,unmeasured,comparable};
  }
  function run(texts,opts={}) {
    const normalize = !!num(opts.normalizeIds ?? 0,'合併動態 ID',0,1);
    const threshold=num(opts.slowMs??200,'變慢門檻',1,1e9);
    const p95Ms=num(opts.p95Ms??200,'P95 增幅',1,1e9);
    const errorPoints=num(opts.errorPoints??5,'錯誤率增幅',1,100);
    const kind=opts.kind??'both';
    if(!['both','paired','client','server'].includes(kind))throw Error('OTLP 類型無效。');
    const [a,b]=[0,1].map(i=>{
      try {return load(texts[i],normalize,kind);}
      catch(e){throw Error((i?'實際':'預期')+'流程：'+ e.message);}
    });
    const pairs=align(a,b);
    const matched=new Set(pairs.filter(([l,r])=>l&&r).map(([,r])=>r.index));
    const retryCandidates=new Map(),previous=new Map();
    for(const step of b){
      const prior=previous.get(step.key);
      if(prior && (prior.status===0 || prior.status>=400)){
        const edge='#'+prior.index+' ('+prior.status+') → #'+step.index+' ('+step.status+')';
        if(!matched.has(prior.index))retryCandidates.set(prior.index,edge);
        else if(!matched.has(step.index))retryCandidates.set(step.index,edge);
      }
      previous.set(step.key,step);
    }
    const flags=[];
    let extraWrites=0, retries=0, diff=0, slow=0, timed=0;
    const rows=pairs.map(([left,right,moved])=>{
      const step=left||right;
      const delta=left?.ms!=null&&right?.ms!=null ? Math.round((right.ms-left.ms)*1e6)/1e6:null;
      if(delta!==null)timed++;
      const slower=delta!==null&&delta>=threshold;
      if(slower)slow++;
      const changed=!!moved||!left||!right||left.status!==right.status||slower;
      if (changed) diff++;
      flags.push(changed);
      const reasons=[];
      if(!right) reasons.push('缺少步驟');
      else if(!left){
        if(writes.has(step.method)){reasons.push('額外寫入');extraWrites++;}
        else reasons.push('額外步驟');
        if(retryCandidates.has(step.index)){reasons.push('疑似重試');retries++;}
      } else {
        if(moved) reasons.push('順序改變');
        if(left.status!==right.status) reasons.push('狀態改變');
        if(slower)reasons.push('耗時增加');
        if(!changed) reasons.push('一致');
      }
      return [reasons.join('、'),left?.index??'—',right?.index??'—',step.method,step.path,left?.status??'—',right?.status??'—',
        left?.ms??'—',right?.ms??'—',delta??'—',retryCandidates.get(right?.index)??'—'];
    });
    const {view,alerts,small,changes,unmeasured,comparable}=endpoints(a,b,p95Ms,errorPoints);
    const audit=auditPairs(a,b);
    const summary=[
      'API 流程回歸檢查｜'+alerts.length+' 個端點達門檻，'+changes+' 個端點新增或缺少。',
      '預期 '+a.length+' 步，實際 '+b.length+' 步，差異 '+diff+' 步。額外寫入請求 '+extraWrites+' 次，疑似重試 '+retries+' 次。',
      ...audit.lines,
      '單步變慢至少 '+threshold+' 毫秒有 '+slow+' 步。端點門檻為 P95 增加至少 '+p95Ms+' 毫秒或錯誤率上升至少 '+errorPoints+' 個百分點。',
      '依方法與路徑彙總，忽略主機及查詢'+(normalize?'，已合併數字與 UUID 路徑段':'')+'。'+comparable+' 個端點可比較 P95，'+unmeasured+' 個前後皆有請求但計時不足。',
      ...alerts.slice(0,10),
      ...(alerts.length>10?['其餘 '+(alerts.length-10)+' 個請見端點彙總。']:[]),
      ...(small?[small+' 個端點屬小樣本（少於 20 筆），P95 可能等於最大值，請重測。']:[]),
      '建議按端點編號核對請求量與錯誤碼，確認是否有合法重試。報告未列出原始路徑。'
    ].join('\n');
    return {
      views:audit.lines.length?[view,audit.view]:[view],summary,
      ...(audit.lines.length?{pairAudit:{expected:audit.expected,actual:audit.actual}}:{}),
      counts:{expected:a.length,actual:b.length,differences:diff,extraWrites,retries,slowSteps:slow,
        endpointRegressions:alerts.length,changedEndpoints:changes,smallSamples:small,untimedEndpoints:unmeasured},
      stats:[['實際步驟',b.length],['差異',diff],['額外寫入',extraWrites],['疑似重試',retries]],
      headers:['判定','預期序號','實際序號','方法','路徑','預期狀態','實際狀態','預期毫秒','實際毫秒','毫秒差','重試序號與狀態'],rows,flags,
      note:'可比較耗時 '+timed+' 步，變慢至少 '+threshold+' 毫秒的有 '+slow+' 步。缺少耗時不判定變慢。額外寫入只計 POST、PUT、PATCH、DELETE 的多出請求，未確認資料變更。疑似重試依網路錯誤或 4xx、5xx 後的同端點重複呼叫推定。忽略主機、查詢、標頭與內容，平行請求可能因順序不同而誤報。'+(normalize?'已合併純數字與 UUID 路徑片段，可能隱藏資源差異。':'')
    };
  }
  return {
    title:'API 流程比對',
    subtitle:'比對請求與重試，按端點檢查 P50、P95 及錯誤率變化。每份最多 1,200 步。',
    inputs:[
      {label:'預期流程',hint,sample:[header+',耗時毫秒','GET,/cart,200,65','POST,/orders,201,102','GET,/orders/82,200,48','POST,/notify,202,75','GET,/cart,200,74'].join('\n')},
      {label:'實際流程',hint,sample:[header+',耗時毫秒','GET,/cart,200,364','POST,/orders,503,421','POST,/orders,201,104','GET,/orders/82,500,50','POST,/notify,202,76','GET,/cart,200,90'].join('\n')}
    ],
    options:[{key:'normalizeIds',label:'合併數字與 UUID 路徑段（0 關，1 開）',value:0,min:0,max:1},
      {key:'slowMs',label:'單步變慢（毫秒）',value:200,min:1,max:1e9},
      {key:'p95Ms',label:'P95 增幅（毫秒）',value:200,min:1,max:1e9},
      {key:'errorPoints',label:'錯誤率增幅（百分點）',value:5,min:1,max:100}],
    run,sanitizeInput
  };
})();
if(typeof module!=='undefined') module.exports=app;
