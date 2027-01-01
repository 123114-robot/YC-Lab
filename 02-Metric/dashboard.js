'use strict';
(() => {
  const scale = new Intl.NumberFormat('zh-Hant',{maximumFractionDigits:3});
  const format = n=>n===null?'—':scale.format(n);
  const signed = n=>n>0?'+'+format(n):format(n);
  const note = '按已有期別等距排列，不推斷全表缺月，不補零。前期若已含在歷史表，不另加一筆。';
  const limit = 1000;

  function model(r,name) {
    const group=r.trends.groups.find(g=>g.name===name);
    if(!group)throw Error('找不到所選群組。');
    const observed=group.obs.slice(-24);
    const points=observed.map((x,i)=>({
      ...x, gap:i>0 && x.index!==observed[i-1].index+1
    }));
    if(!points.length && group.previous!==null)points.push({period:'前期',value:group.previous,gap:false});
    if(group.current!==null)points.push({period:'本期',value:group.current,gap:true,current:true});
    const evidence=[
      ['前期',format(group.previous)],['本期',format(group.current)],
      ['歷史中位數',format(group.baseline)],['本期與中位數差額',signed(group.vsBaseline)]
    ];
    const tables=[
      {title:'所選群組的歷史資料',headers:['期間','合計','原始筆數'],rows:group.obs.map(x=>[x.period,x.value,x.count])},
      {title:'群組差異',...r},
      ...r.views
    ].filter(t=>t.rows.length).map(t=>{
      // Keep the selected group visible in large printed reports.
      const rows=t.rows.length>limit && t.title!=='所選群組的歷史資料'?
        t.rows.filter(row=>row[0]===name).concat(t.rows.filter(row=>row[0]!==name)):t.rows;
      return {title:t.title,headers:t.headers,total:rows.length,
        rows:t.title==='所選群組的歷史資料'?rows.slice(-limit):rows.slice(0,limit)};
    });
    return {group,points,evidence,tables};
  }
  function add(parent,tag,text){
    const node=parent.ownerDocument.createElement(tag);
    if(text!==undefined)node.textContent=String(text);
    parent.append(node);
    return node;
  }
  function graph(parent,data){
    const {group,points}=data;
    const shape=(tag,attrs,text,into=svg)=>{
      const node=parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
      if(text!==undefined)node.textContent=String(text);
      into.append(node);
      return node;
    };
    const strip=add(parent,'div');
    strip.style.cssText='overflow:auto;min-width:0';
    const width=730;
    const svg=shape('svg',{xmlns:'http://www.w3.org/2000/svg',viewBox:'0 0 730 182',role:'img',
      'aria-label':group.name+' 指標走勢 '+points.map(p=>p.period+' '+format(p.value)).join('，'),
      style:'display:block;width:100%;max-width:1000px;min-width:540px;margin:auto;font-family:system-ui,sans-serif;font-size:12px'},undefined,strip);
    const values=points.map(p=>p.value);
    if(group.baseline!==null)values.push(group.baseline);
    const low=Math.min(...values),high=Math.max(...values);
    const pad=low===high?Math.max(0.01,Math.abs(high)*0.05):(high-low)*0.12;
    const floor=low-pad,ceil=high+pad;
    const X=i=>points.length===1?404:105+i*(width-161)/(points.length-1);
    const Y=v=>14+125*(ceil-v)/(ceil-floor);
    for(const val of low===high?[low]:[high,(low+high)/2,low]){
      const y=Y(val);
      shape('line',{x1:102,x2:695,y1:y,y2:y,stroke:'#d7e1ec'});
      const label=format(val);
      shape('text',{x:96,y:y+4,'text-anchor':'end',fill:'#475a71'},label.length>13?val.toExponential(3):label);
    }
    if(group.baseline!==null){
      shape('line',{x1:102,x2:695,y1:Y(group.baseline),y2:Y(group.baseline),stroke:'#945413','stroke-dasharray':'5 4','stroke-width':2});
    }
    const last=points.length-1;
    for(const [i,v] of points.entries()){
      const x=X(i),y=Y(v.value);
      if(i&&!v.gap)shape('line',{x1:X(i-1),x2:x,y1:Y(points[i-1].value),y2:y,stroke:'#1769a0','stroke-width':2});
      const point=shape('circle',{cx:x,cy:y,r:v.current?6:4,fill:v.current?'#006758':'#1769a0',
        'data-period':v.period,'data-value':v.value,stroke:'white','stroke-width':1.5});
      shape('title',{},v.period+' · '+format(v.value),point);
      if(i===0||i===last||(i%Math.ceil(points.length/5)===0 && X(last)-x>110)){
        const short=v.period.length>11?v.period.slice(0,10)+'…':v.period;
        shape('text',{x,y:165,'text-anchor':'middle',fill:'#334c62'},short);
      }
    }
  }
  function trendInfo(parent,data) {
    const {group,evidence}=data;
    const info=add(parent,'div');
    info.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(145px,100%),1fr));gap:8px;margin:8px 0 12px';
    for(const [label,v] of evidence){
      const cell=add(info,'div');
      cell.style.cssText='border-left:3px solid #6d98bb;padding-left:10px;min-width:0';
      add(cell,'small',label);
      add(cell,'b',v).style.cssText='display:block;font-size:1.12em';
    }
    add(parent,'p',group.status+' · '+group.obs.length+' 期歷史資料'+(group.offset?' · 組內抵消 '+format(group.offset):''));
    graph(parent,data);
    const text=group.obs.length ?
      (group.obs.length>24?'圖示最近 24 筆。':'')+note+' 藍點為歷史，'+(group.current===null?'本期缺席。':'綠點為本期。')+
      (group.baseline!==null?'虛線為全部歷史中位數。':'') :
      '沒有歷史觀測值。圖中僅呈現有資料的比較期別。';
    add(parent,'small',text);
  }
  function tabulate(parent,t) {
    const table=add(parent,'table');
    const tr=add(add(table,'thead'),'tr');
    for(const label of t.headers)add(tr,'th',label).scope='col';
    const body=add(table,'tbody');
    for(const row of t.rows){
      const line=add(body,'tr');
      for(const value of row)add(line,'td',value);
    }
  }
  function html(r,data) {
    const doc=document.implementation.createHTMLDocument('指標覆核報告');
    doc.documentElement.lang='zh-Hant';
    const charset=add(doc.head,'meta');
    charset.setAttribute('charset','utf-8');
    const policy=add(doc.head,'meta');
    policy.httpEquiv='Content-Security-Policy';
    policy.content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
    add(doc.head,'style',`
      @page{size:A4 landscape;margin:12mm}
      body{margin:2em auto;padding:0 1em;max-width:1230px;color:#172c41;font:15px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
      h1,h2{break-after:avoid}h1{border-bottom:3px solid #1b6589;padding-bottom:12px}
      pre{white-space:pre-wrap;font:inherit;background:#f0f5fa;padding:14px;border-left:4px solid #1b6589}
      table{border-collapse:collapse;width:100%;font-size:12px;table-layout:fixed}
      th,td{text-align:right;border-bottom:1px solid #cfd8df;padding:5px 3px}
      th{color:#14395d;background:#e4eef6}tr,section{break-inside:avoid}
      th:first-child,td:first-child{text-align:left}
      @media print{body{margin:0;padding:0;font-size:10pt}table{font-size:8pt}svg{max-height:44mm}}
    `);
    const root=doc.body;
    add(root,'h1','Metric Detective ｜ 指標覆核報告');
    add(root,'p','產生時間 '+new Date().toISOString()+' · 未套用頁面搜尋與篩選。');
    if(r.confirmed)add(root,'b','含部分範例資料，僅供試算。');
    const {minDelta,minPct,limit}=r.trends.thresholds;
    add(root,'p','差額門檻 '+minDelta+' · 幅度門檻 '+minPct+'%'+(limit===null?'':' · 歷史偏離門檻 '+limit));
    add(root,'pre',r.summary);
    const chart=add(root,'section');
    add(chart,'h2','所選群組 · '+data.group.name);
    trendInfo(chart,data);
    add(root,'p',r.note);
    for(const t of data.tables){
      add(root,'h2',t.title+'（'+t.rows.length+' / '+t.total+'）');
      if(t.total>t.rows.length)add(root,'p','本表顯示上限 1,000 列。歷史表保留最近期別，其餘表優先保留所選群組。完整內容請參考原始資料或匯出完整 CSV。');
      tabulate(root,t);
    }
    return '<!doctype html>\n'+doc.documentElement.outerHTML;
  }

  // Each pair is evaluated only on its own shared, observed periods.
  function pearson(values){
    // Shift and rescale before computing moments to preserve small deviations.
    const center=col=>{
      const d=values.map(v=>v[col]-values[0][col]);
      const m=Math.max(...d.map(Math.abs));
      if(!m)return null;
      const avg=d.reduce((s,v)=>s+v/m,0)/d.length;
      return d.map(v=>v/m-avg);
    };
    const u=center(0),v=center(1);
    if(!u||!v)return null;
    const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
    const raw=dot(u,v)/Math.sqrt(dot(u,u)*dot(v,v));
    return Number(Math.max(-1,Math.min(1,raw)).toFixed(6));
  }
  function shiftSeries(series){
    const labels=new Map();
    let format;
    const metrics=Array.from(series,([name,values])=>{
      const aligned=new Map();
      for(const [period,value] of values){
        let unit,index;
        if(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(period)){
          unit='月';index=12*Number(period.slice(0,4))+Number(period.slice(5))-1;
        }else if(/^[1-9]\d{3}-\d{2}-\d{2}$/.test(period)){
          unit='日';const time=Date.parse(period+'T00:00:00Z');
          if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==period)throw Error('請檢查實際日期。');
          index=time/86400000;
        }else if(/^[WP]?\d{1,9}$/.test(period)){
          unit=period.match(/^[WP]/)?.[0]||'序號';index=Number(period.replace(/^[WP]/,''));
        }else throw Error('位移比較需要 YYYY-MM、YYYY-MM-DD、W1、P1 或整數期號。');
        if(format&&unit!==format)throw Error('位移比較只能使用一種期別格式。');
        format=unit;
        if(labels.has(index)&&labels.get(index)!==period)throw Error('同一期號有不同寫法，請統一前置零。');
        labels.set(index,period);
        aligned.set(index,value);
      }
      return [name,aligned];
    });
    return {metrics,format};
  }
  function lagged(series,lag){
    const {metrics,format}=shiftSeries(series),out=[];
    for(let i=0;i<metrics.length;i++)for(let j=i+1;j<metrics.length;j++){
      const [a,x]=metrics[i],[b,y]=metrics[j];
      const index=[...x.keys(),...y.keys()];
      const possible=Math.max(0,Math.max(...index)-Math.min(...index)+1-Math.abs(lag));
      const shared=[],shifted=[];
      // Both r values use the same A dates and require B(t) and B(t+k).
      for(const [t,v] of x){
        if(v==null||y.get(t)==null||y.get(t+lag)==null)continue;
        shared.push([v,y.get(t)]);shifted.push([v,y.get(t+lag)]);
      }
      const n=shared.length,coverage=possible?n/possible:0;
      let current=null,delayed=null;
      const issues=[];
      if(n<3)issues.push('共同期別不足 3 期');
      if(coverage<0.7)issues.push('覆蓋率不足 70%');
      if(!issues.length){
        current=pearson(shared);delayed=pearson(shifted);
        if(current===null||delayed===null)issues.push('有常數序列，部分無法計算');
        if(n<10)issues.push('小樣本');
      }
      if(n<possible)issues.push('有缺值或缺期');
      const change=current===null||delayed===null?'—':Number((Math.abs(delayed)-Math.abs(current)).toFixed(6));
      out.push([a,b,delayed??'—',n,possible-n,issues.join('、')||'完整',lag,current??'—',change,
        Number((100*coverage).toFixed(coverage<0.7 && coverage>=0.69995 ? 8 : 2)),format]);
    }
    const strength=x=>typeof x[2]==='number'?Math.abs(x[2]):-1;
    out.sort((a,b)=>strength(b)-strength(a)||b[3]-a[3]);
    return {lag,headers:['指標 A','指標 B','位移 r','共同期數','排除期數','提醒','B 位移期數','同期 r','絕對相關增減','覆蓋率 %','期別格式'],rows:out};
  }
  function correlations(text,selectedLag=0) {
    if(text.length>5242880)throw Error('指標表上限 5 MB。');
    const series=new Map();
    const rows=csv(text,{metric:['指標','指標名稱'],period:['期間','日期','期別'],value:['數值','金額']});
    for(const [i,{metric,period,value}] of rows.entries()){
      if(!metric||!period||metric.length>120||period.length>120)throw Error('第 '+(i+2)+' 列缺少指標或期間，或名稱超過 120 字元。');
      if(!series.has(metric))series.set(metric,new Map());
      if(series.size>30)throw Error('最多同時比較 30 個指標。');
      const s=series.get(metric);
      if(s.has(period))throw Error('第 '+(i+2)+' 列指標與期間重複，請先彙總。');
      s.set(period,value===''?null:num(value,'第 '+(i+2)+' 列數值',-1e12,1e12,false));
    }
    if(series.size<2)throw Error('至少需要兩個不同指標。');
    const lag=num(selectedLag,'B 位移期數',-24,24);
    if(lag!==0)return lagged(series,lag);
    const metrics=[...series],out=[];
    for(let i=0;i<metrics.length;i++)for(let j=i+1;j<metrics.length;j++){
      const [a,x]=metrics[i],[b,y]=metrics[j];
      const keys=new Set([...x.keys(),...y.keys()]);
      const values=[];
      for(const k of keys)if(x.get(k)!=null&&y.get(k)!=null)values.push([x.get(k),y.get(k)]);
      const n=values.length,skipped=keys.size-n;
      const cautions=[];
      let coefficient=null;
      if(n<3)cautions.push('共同期別不足 3 期');
      else {
        coefficient=pearson(values);
        if(coefficient===null)cautions.push('共同期別中有常數序列');
        if(n<10)cautions.push('小樣本');
      }
      if(skipped)cautions.push('有缺值或期別不一致');
      out.push([a,b,coefficient??'—',n,skipped,cautions.join('、')||'完整']);
    }
    const strength=x=>typeof x[2]==='number'?Math.abs(x[2]):-1;
    out.sort((a,b)=>strength(b)-strength(a)||b[3]-a[3]);
    return {headers:['指標 A','指標 B','Pearson r','共同期數','排除期數','提醒'],rows:out};
  }
  const states=['待覆核','調查中','已確認','已排除'];
  function cases(r){
    const segments=new Map();
    for(const [name,part,,before,after] of r.views.find(v=>v.title==='細分貢獻')?.rows??[]){
      if(!segments.has(name))segments.set(name,[]);
      segments.get(name).push([part,before,after]);
    }
    const seasonal=r.views.find(v=>v.title==='同月比較');
    const seasonalNames=new Map(seasonal?.rows.map(row=>[row[0],row.slice(1,8)]));
    const history=r.views.find(v=>v.title==='歷史異常覆核');
    const histNames=new Map(history?.rows.map(row=>[row[0],row[1]]));
    return r.rows.flatMap((row,i)=>{
      if(!r.flags[i])return [];
      const name=row[0],season=seasonalNames.get(name);
      const reason=[row[1],histNames.get(name),season?.[0],r.trends.groups[i].offset?'組內抵消':''].filter(Boolean).join(' · ');
      return [{name,reason,delta:row[4],basis:[row,season??null,r.trends.groups[i].offset,r.trends.thresholds,r.trends.groups[i].obs,segments.get(name)??[]],status:states[0],note:''}];
    });
  }
  function saveCases(items){
    return JSON.stringify({type:'metric-review-1',items:items.map(({name,basis,status,note})=>({name,basis,status,note}))});
  }
  function restoreCases(items,text){
    let data;
    try{data=JSON.parse(text);}catch{throw Error('無法解析覆核 JSON。');}
    if(data?.type!=='metric-review-1'||!Array.isArray(data.items)||data.items.length>40000)throw Error('請選擇此工具匯出的覆核 JSON。');
    const index=new Map();
    for(const v of data.items){
      if(!v||typeof v.name!=='string'||!Array.isArray(v.basis)||index.has(v.name)||!states.includes(v.status)||
        typeof v.note!=='string'||v.note.length>300)throw Error('覆核清單有重複、無效欄位或過長備註。');
      index.set(v.name,v);
    }
    let matched=0;
    const next=items.map(x=>{
      const v=index.get(x.name);
      if(!v||JSON.stringify(v.basis)!==JSON.stringify(x.basis))return x;
      matched++;
      return {...x,status:v.status,note:v.note};
    });
    return {next,matched,ignored:index.size-matched};
  }
  function weekly(r,items,stamp,comparison){
    const open=items.filter(x=>x.status===states[0]||x.status===states[1]);
    const lines=['指標週報 · 產生日期 '+stamp,
      '以下比較依匯入的前期與本期資料，請確認兩份報表均涵蓋完整可比的一週。',
      ...(r.confirmed?['含部分範例資料，僅供試算。']:[]),r.summary,'',
      '覆核追蹤 · '+states.map(s=>s+' '+items.filter(x=>x.status===s).length).join(' / ')];
    open.slice(0,10).forEach(x=>lines.push('• '+x.name.replace(/[\r\n]/g,' ')+' · '+x.reason+' · 差額 '+signed(x.delta)+' · '+x.status));
    if(open.length>10)lines.push('另有 '+(open.length-10)+' 組尚待處理。');
    lines.push('此週報不包含人工備註。');
    if(comparison){
      const good=comparison.rows.filter(x=>typeof x[2]==='number');
      lines.push('','另附指標表 · '+good.length+' / '+comparison.rows.length+' 組可計算相關，按絕對值列出前 3 組。');
      for(const [a,b,r,n,,warn] of good.slice(0,3))lines.push([a,b].map(x=>x.replace(/[\r\n]/g,' ')).join(' × ')+' · r='+r+' · '+n+' 期 · '+warn);
      lines.push(comparison.lag?'比較 A(t) 與 B(t'+(comparison.lag>0?'+':'')+comparison.lag+')，共同期數至少 3、覆蓋率至少 70%。同期對照與完整數字見相關 CSV。相關性不能推斷因果。':'期別按文字完全相符配對。相關性不能推斷因果。');
    }
    return lines.join('\n');
  }
  function tools(root,r) {
    const button=(node,id,label,click)=>{
      const b=add(node,'button',label);b.id=id;b.type='button';b.onclick=click;return b;
    };
    const dl=(name,text,type)=>{
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([text],{type:type+';charset=utf-8'}));
      link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
    };
    const bar=add(root,'div');bar.className='actions';
    let tracker=cases(r),comparison=null,example=false,page=0;
    const count=add(bar,'b');
    button(bar,'metricWeekly','下載本次週報',()=>dl('metrics-weekly.txt',weekly(r,tracker,new Date().toISOString().slice(0,10),example?null:comparison),'text/plain'));
    add(root,'small','週報按兩期資料自動整理，請先確認期間。重算或離開前請匯出覆核狀態。');
    const audit=add(root,'details');audit.id='metricAudit';
    add(audit,'summary','追蹤標記群組 · 覆核與備註');
    add(audit,'p','狀態 JSON 含群組、當期數值與備註，含細分值、歷史觀測和門檻，請妥善保存。匯入僅覆蓋同名且比較數據相符的項目，請核對期別。');
    const controls=add(audit,'div');controls.className='actions';
    button(controls,'auditSave','匯出狀態 JSON',()=>dl('review-status.json',saveCases(tracker),'application/json'));
    const loader=add(add(controls,'label','匯入狀態'),'input');loader.type='file';loader.accept='.json';loader.id='auditLoad';
    const message=add(audit,'p');message.setAttribute('role','status');
    const list=add(audit,'div');list.className='scroll';list.id='auditList';
    const nav=add(audit,'div');nav.className='actions';
    const prev=button(nav,'auditPrev','上一頁',()=>{page--;paint();});
    const next=button(nav,'auditNext','下一頁',()=>{page++;paint();});
    const pageLabel=add(nav,'small');
    function counts(){
      const remain=tracker.filter(x=>states.indexOf(x.status)<2).length;
      count.textContent='待處理 '+remain+' / '+tracker.length+' 組';
    }
    function paint(){
      counts();list.replaceChildren();nav.hidden=tracker.length<=30;
      prev.disabled=!page;next.disabled=(page+1)*30>=tracker.length;
      pageLabel.textContent='第 '+(page+1)+' 頁，共 '+Math.ceil(tracker.length/30)+' 頁';
      if(!tracker.length){add(list,'p','此批資料沒有標記群組。');return;}
      const table=add(list,'table'),head=add(add(table,'thead'),'tr');
      for(const label of ['群組','判定','差額','狀態','備註'])add(head,'th',label).scope='col';
      const body=add(table,'tbody');
      for(const x of tracker.slice(page*30,(page+1)*30)){
        const row=add(body,'tr');
        for(const v of [x.name,x.reason,x.delta])add(row,'td',v);
        const select=add(add(row,'td'),'select');
        select.setAttribute('aria-label',x.name+' 狀態');select.style.minWidth='110px';
        for(const state of states)add(select,'option',state);
        select.value=x.status;select.onchange=()=>{x.status=select.value;counts()};
        const note=add(add(row,'td'),'input');note.value=x.note;note.maxLength=300;note.style.minWidth='180px';
        note.setAttribute('aria-label',x.name+' 備註');note.oninput=()=>x.note=note.value;
      }
    }
    paint();
    let auditRequest=0;
    list.addEventListener('input',()=>auditRequest++);
    loader.onchange=async()=>{
      const f=loader.files[0];if(!f)return;loader.value='';const stamp=++auditRequest;
      try{
        if(f.size>64*1024*1024)throw Error('檔案超過 64 MB。');
        const raw=await f.arrayBuffer();
        if(stamp!==auditRequest)return;
        const {next,matched,ignored}=restoreCases(tracker,new TextDecoder('utf-8',{fatal:true}).decode(raw));
        tracker=next;page=0;paint();message.textContent='套用 '+matched+' 組，略過 '+ignored+' 組。';
      }catch(e){if(stamp!==auditRequest)return;message.textContent='未變更狀態。'+e.message;}
    };
    const panel=add(root,'details');panel.id='metricCorr';add(panel,'summary','選填 · 多指標同期與位移相關');
    add(panel,'p','貼入獨立表 metric,period,value 或 指標,期間,數值。每指標每期一筆，空值略過，最多 30 個指標。不套用上方群組篩選。');
    const text=add(panel,'textarea');text.id='corrText';text.setAttribute('aria-label','多指標資料');text.spellcheck=false;
    const actions=add(panel,'div');actions.className='actions';
    const lag=add(add(actions,'label','B 位移期數'),'input');
    lag.type='number';lag.min=-24;lag.max=24;lag.step=1;lag.value=0;lag.id='corrLag';
    add(panel,'small','0 為同期。按檔案中首次出現順序分 A、B。正 1 比較 A 本期與 B 下一期，負 1 比較 A 本期與 B 上一期。依 YYYY-MM、YYYY-MM-DD、W1、P1 或整數期號計算，請統一格式。');
    const file=add(actions,'input');file.type='file';file.accept='.csv,.tsv,.txt';file.id='corrFile';file.setAttribute('aria-label','匯入多指標 CSV');
    const hint=add(panel,'p');hint.setAttribute('role','status');hint.id='corrStatus';
    const result=add(panel,'div');result.id='corrTable';result.className='scroll';
    let corrRequest=0;
    function reset(){corrRequest++;comparison=null;example=false;hint.textContent='';result.replaceChildren();save.disabled=true;}
    function run(){
      corrRequest++;comparison=null;result.replaceChildren();save.disabled=true;
      try{
        comparison=correlations(text.value,lag.value);tabulate(result,comparison);save.disabled=false;
        hint.textContent=(example?'範例資料，不加入週報。':'此比較將加入週報。')+(comparison.lag?
          '位移 '+comparison.lag+' 期。兩個 r 共用同一批 A 日期，須同時有 B 同期和位移值。覆蓋率以兩指標首末期跨度扣除位移長度計算。至少三期且覆蓋率達 70% 才計算，缺期不壓縮。':
          '依期別完全相符配對，少於三期或常數列不計算。')+'Pearson r 不代表因果。';
      }catch(e){hint.textContent=e.message;}
    }
    button(actions,'corrLagDemo','載入位移範例',()=>{
      const visits=[12,32,19,25,47,20,18,36,21,35,51,28];
      text.value='metric,period,value\n'+visits.flatMap((v,i)=>['訪客,W'+(i+1)+','+v,'訂單,W'+(i+1)+','+(i?visits[i-1]*2:20)]).join('\n');
      lag.value=1;example=true;run();
    });
    button(actions,'corrDemo','載入相關範例',()=>{
      lag.value=0;
      text.value='metric,period,value\n'+['訪客','訂單','退貨','固定費'].flatMap((x,j)=>[1,2,3,4,5].map(i=>[x,'W'+i,[100*i,4*i,i===4?'':10-i,300][j]].join(','))).join('\n');
      example=true;run();
    });
    button(actions,'corrRun','計算相關',run);
    const save=button(actions,'corrSave','匯出相關 CSV',()=>{
      if(!comparison)return;
      const rows=comparison.rows.map(row=>row.map(x=>typeof x==='string'&&/^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(x)?"'"+x:x));
      dl('correlations.csv','\ufeff'+Papa.unparse([comparison.headers,...rows]),'text/csv');
    });save.disabled=true;
    text.oninput=reset;
    lag.oninput=()=>{const demo=example;reset();example=demo;};
    file.onchange=async()=>{
      const f=file.files[0];if(!f)return;file.value='';reset();const stamp=corrRequest;
      try{
        if(f.size>5242880)throw Error('上限 5 MB');
        const raw=await f.arrayBuffer();
        if(stamp!==corrRequest)return;
        text.value=new TextDecoder('utf-8',{fatal:true}).decode(raw);run();
      }catch(e){if(stamp!==corrRequest)return;hint.textContent='未匯入。'+e.message;}
    };
  }
  function render(container,r,onGroup){
    const groups=r.trends.groups;
    const root=add(container,'section');
    root.style.cssText='grid-column:1/-1;min-width:0;padding:15px;background:white;border:1px solid #d4dfe7;border-radius:12px;margin:10px 0';
    const bar=add(root,'div');bar.className='actions';
    add(bar,'h2','群組走勢');
    const label=add(bar,'label','選擇群組');
    const select=add(label,'select');select.id='metricGroup';select.style.maxWidth='min(55vw,245px)';
    for(const g of groups)add(select,'option',g.name).value=g.name;
    const pick=groups.find(g=>g.obs.length>=5)||groups.find(g=>g.obs.length)||groups[0];
    select.value=pick.name;
    if(r.views.some(t=>t.title==='細分貢獻')&&onGroup){
      const drill=add(bar,'button','查看該組細分');drill.id='metricDetail';drill.type='button';
      drill.onclick=()=>onGroup(select.value);
    }
    const save=add(bar,'button','下載列印報告 HTML');save.id='metricPrint';save.type='button';
    const body=add(root,'div');
    let chosen;
    function draw(){
      body.replaceChildren();
      chosen=model(r,select.value);
      trendInfo(body,chosen);
      if(chosen.group.obs.length){
        const details=add(body,'details');
        add(details,'summary','查看歷史數值與筆數');
        const sc=add(details,'div');sc.className='scroll';
        details.ontoggle=()=>{if(details.open&&!sc.hasChildNodes())tabulate(sc,chosen.tables[0]);};
      }
    }
    select.onchange=draw;draw();tools(root,r);
    add(root,'small','報告含全案摘要及所選群組走勢，未套用搜尋。每表最多 1,000 列。下載後可用瀏覽器列印或另存 PDF。');
    save.onclick=()=>{
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([html(r,chosen)],{type:'text/html;charset=utf-8'}));
      link.download='metric-review.html';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
    };
  }
  if(typeof window!=='undefined')window.metricDashboard=render;
  if(typeof module!=='undefined')module.exports={model,correlations,cases,saveCases,restoreCases,weekly};
})();
