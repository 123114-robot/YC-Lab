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
    select.onchange=draw;draw();
    add(root,'small','報告含全案摘要及所選群組走勢，未套用搜尋。每表最多 1,000 列。下載後可用瀏覽器列印或另存 PDF。');
    save.onclick=()=>{
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([html(r,chosen)],{type:'text/html;charset=utf-8'}));
      link.download='metric-review.html';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
    };
  }
  if(typeof window!=='undefined')window.metricDashboard=render;
  if(typeof module!=='undefined')module.exports={model};
})();
