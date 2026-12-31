// Compare additive metrics. Keep sums in hundredths so that offsets cancel exactly.
const app = (() => {
  const hint = '表頭 group,value 或 群組,數值。兩期均可加 segment（細分）欄。同名加總，英文區分大小寫。負數可用，最多兩位小數。';
  const columns = {
    group: ['群組', '分組', '地區', '項目', '區域', '品類', '類別', '部門', 'region', 'category'],
    value: ['數值', '金額', '營收', '銷售額', '數量', 'amount', 'revenue', 'sales', 'metric']
  };
  function safe(n) {
    if (!Number.isSafeInteger(n)) throw Error('數據合計過大，請換用較大的計量單位。');
    return n;
  }
  function headerOf(text) {
    // Preserve the older segment,value shorthand when no group column is present.
    const norm = s=>s.trim().toLowerCase().replace(/[ _-]/g,'');
    const header = (Papa.parse(text, {preview:1,skipEmptyLines:'greedy',delimitersToGuess:[',','\t',';']}).data[0]||[]).map(norm);
    return header;
  }
  function layout(text) {
    const header=headerOf(text);
    const hasGroup = ['group',...columns.group].some(key=>header.includes(key));
    const aliases = ['細分','通路','子群組','渠道','channel'];
    if(!hasGroup && header.includes('segment') && aliases.some(key=>header.includes(key)))throw Error('segment 與通路欄同時存在，請把代表群組的欄位改名為 group。')
    if (!hasGroup) return {...columns,group:[...columns.group,'segment']};
    return ['segment',...aliases].some(key=>header.includes(key)) ? {...columns,segment:aliases} : columns;
  }
  const monthAliases=['期間','期別','月份','日期','month','date'];
  function read(text, label, historical = false, fields = layout(text)) {
    const byGroup = new Map();
    let records;
    try {
      records = csv(text, historical ? {...fields, period:monthAliases} : fields);
    } catch (error) {
      throw Error(label + '：' + error.message);
    }
    if (!records.length) throw Error(label + '沒有資料列。');
    records.forEach(({group, value, period,segment}, i) => {
      const where = label + '第 ' + (i + 2) + ' 列';
      if (!group) throw Error(where + '缺少群組名稱。');
      if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value))
        throw Error(where + '請填入數值，最多兩位小數，不含幣別或百分號。');
      const amount = Number(value.replace(/,/g, ''));
      if (Math.abs(amount) > 1e12) throw Error(where + '數值超過一兆，請換用較大的計量單位。');
      let table = byGroup, key = group;
      if (historical) {
        if (!period) throw Error(where + '缺少期間。');
        if (!byGroup.has(group)) byGroup.set(group, new Map());
        table = byGroup.get(group);
        key = period;
      }
      const entry = table.get(key) || {sum: 0, count: 0};
      const cents = Math.round(amount * 100);
      entry.sum = safe(entry.sum + cents);
      entry.count++;
      if (fields.segment && !historical) {
        if (!segment) throw Error(where + '缺少細分名稱。');
        entry.segments ??= new Map();
        const detail = entry.segments.get(segment) || {sum:0,count:0};
        detail.sum = safe(detail.sum+cents);
        detail.count++;
        entry.segments.set(segment,detail);
      }
      table.set(key, entry);
    });
    return byGroup;
  }
  const money = cents => cents / 100;
  const pct = p => Number(p.toFixed(2)) + '%';
  const signed = x => (x>0?'+':'')+money(x);
  const tag = x => '「'+x.replace(/[\u0000-\u001f\u007f]/g,' ')+'」';
  function splitGroup(p,c,delta) {
    const a = p?.segments ?? new Map(), b = c?.segments ?? new Map();
    const keys = new Set([...a.keys(), ...b.keys()]);
    let up = 0, down = 0;
    const changes = Array.from(keys,name=>{
      const prev = a.get(name), curr = b.get(name);
      const diff = safe((curr?.sum ?? 0)-(prev?.sum ?? 0));
      if (diff>0) up = safe(up+diff);
      if (diff<0) down = safe(down-diff);
      const status = !prev ? '新增' : !curr ? '消失' : !diff ? '持平' : diff>0 ? '增加' : '減少';
      return {name,prev,curr,diff,status};
    }).sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff));
    if (up-down !== delta) throw Error('細分差額加總與群組不符，請確認數值範圍。');
    return {changes,gross:safe(up+down),offset:Math.min(up,down)};
  }
  function drilldown(items) {
    const rows=[], flags=[];
    for (const x of items) {
      for (const v of x.split.changes) {
        const flag = (!v.prev || !v.curr || (v.diff!==0 && x.flag));
        flags.push(flag);
        rows.push([x.name,v.name,v.status,v.prev?money(v.prev.sum):'—',v.curr?money(v.curr.sum):'—',
          money(v.diff),x.split.gross ? pct(100*Math.abs(v.diff)/x.split.gross) : '—',
          money(x.delta),money(x.split.offset),v.prev?.count??0,v.curr?.count??0,flag?'是':'否',!v.diff?'無變動':!x.delta?'組內互抵':Math.sign(v.diff)===Math.sign(x.delta)?'同向貢獻':'反向抵消']);
      }
    }
    return {title:'細分貢獻',headers:['群組','細分','細分狀態','前期','本期','細分差額','組內絕對變動占比','群組淨變動','組內抵消額','前期筆數','本期筆數','覆核','貢獻方向'],
      rows,flags,note:'逐組加總「細分差額」即可對回群組差額。群組淨變動及組內抵消額在同組每列重複，請勿跨列相加。占比按該組所有細分差額的絕對值計算。標記新增、消失及需覆核群組中有變動的細分。'};
  }
  function report(items,before,after,net,offset,hasHistory) {
    const lines = ['兩期指標覆核',
      '前期 '+money(before)+'，本期 '+money(after)+'，淨變動 '+signed(net)+'。不同群組的增加與減少各抵消 '+money(offset)+'。'];
    const hidden = items.filter(x=>x.split?.offset).sort((a,b)=>b.split.offset-a.split.offset);
    const unusual = items.filter(x=>x.baseline?.flagged);
    const priority = [...new Set([...hidden,...unusual,...items.filter(x=>x.flag)])];
    if (hidden.length) lines.push('有 '+hidden.length+' 個群組出現組內抵消。先核對抵消金額較大的群組。');
    if (hasHistory) {
      const small = items.filter(x=>x.c && x.baseline.cells[0]<5).length;
      lines.push('歷史基準標記 '+unusual.length+' 組。另有 '+small+' 組的本期數值缺少五期歷史，未評估。');
    }
    if (!priority.length) lines.push('目前沒有群組達到覆核條件。');
    priority.slice(0,5).forEach((x,i)=>{
      const details = [(i+1)+'. '+tag(x.name)+' '+x.status+'，淨變動 '+signed(x.delta)+'。'];
      if (x.split?.offset) {
        const pos=x.split.changes.find(d=>d.diff>0), neg=x.split.changes.find(d=>d.diff<0);
        details.push('組內抵消 '+money(x.split.offset)+'，最大增減為 '+tag(pos.name)+' '+signed(pos.diff)+' 與 '+tag(neg.name)+' '+signed(neg.diff)+'。');
      } else if(x.split?.gross) {
        const part=x.split.changes[0];
        details.push('最大細分變動為 '+tag(part.name)+' '+signed(part.diff)+'。');
      }
      if(x.baseline?.flagged) {
        const [count,center,,score,status]=x.baseline.cells;
        details.push('本期 '+money(x.b)+' 相對 '+count+' 期中位數 '+center+'，'+status+(score==='—'?'':'，偏離分數 '+score)+'。');
      }
      details.push(!x.p||!x.c?'先確認兩期是否使用相同群組名稱及篩選條件。':
        x.split?.offset?'請核對兩期細分歸類與原始明細。':'請比對原始筆數、單位及期間涵蓋範圍。');
      lines.push(details.join(''));
    });
    if(priority.length>5)lines.push('另有 '+(priority.length-5)+' 組待覆核，請查看標記列。');
    lines.push('以上僅描述數值變化。需查閱原始紀錄才能判斷原因。');
    return lines.join('\n');
  }

  function driver(x) {
    if(!x.split)return '未提供細分';
    if(!x.split.gross)return '細分持平';
    const top=x.split.changes[0];
    const opposite=x.split.changes.find(v=>v.diff*top.diff<0);
    const label=v=>tag(v.name)+' '+signed(v.diff)+'（'+pct(100*Math.abs(v.diff)/x.split.gross)+'）';
    return label(top)+(opposite?'、'+label(opposite):'');
  }
  function seasonalReview(items,history,currentText,minDelta,minPct) {
    if(!history)throw Error('同月比較需要歷史基準表。');
    const valid=/^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
    let latest='';
    for(const series of history.values())for(const month of series.keys()){
      if(!valid.test(month))throw Error('同月比較的歷史期間須為 YYYY-MM，例如 2025-07。');
      if(month>latest)latest=month;
    }
    const aliases=monthAliases;
    const explicit=headerOf(currentText).some(s=>s==='period'||aliases.includes(s));
    let target;
    if(explicit){
      const vals=new Set(csv(currentText,{period:aliases}).map(x=>x.period));
      target=vals.values().next().value;
      if(vals.size!==1||!valid.test(target))throw Error('本期 period 欄須逐列填寫相同的 YYYY-MM。');
      if(target<=latest)throw Error('歷史資料不可包含本期或未來期間。');
    } else {
      const [year,m]=latest.split('-').map(Number);
      target=m===12?(year+1)+'-01':year+'-'+String(m+1).padStart(2,'0');
      if(!valid.test(target))throw Error('歷史期間超出可推算範圍。');
    }
    const entries=items.map(x=>{
      const prior=Array.from(history.get(x.name)??[]).filter(([p])=>p.slice(5)===target.slice(5)).sort(([a],[b])=>a.localeCompare(b));
      const n=prior.length;
      const center=n>=3?median(prior.map(([,v])=>v.sum)):null;
      const diff=x.c&&center!==null?x.b-center:null;
      const rate=diff!==null&&center?diff*100/Math.abs(center):null;
      const flag=diff!==null&&diff!==0&&money(Math.abs(diff))>=minDelta&&(rate===null||Math.abs(rate)>=minPct);
      const status=!x.c?'本期缺席':n<3?'不足三年':flag?(diff>0?'同月偏高':'同月偏低'):'未達門檻';
      const action=!x.c?'核對本期是否有漏匯':n<3?'再補 '+(3-n)+' 個不同年度的同月資料':
        !flag?'觀察下一期':x.split?.gross?'核對細分明細及歷年同月口徑':'核對歷年同月範圍、天數與單位';
      if(flag)x.flag=true;
      return {x,diff,flag,status,row:[x.name,status,target,x.c?money(x.b):'—',n,
        center===null?'—':money(center),diff===null?'—':money(diff),rate===null?'—':pct(rate),
        driver(x),action,prior.map(([p])=>p.slice(0,4)).join('、')||'—',flag?'是':'否']};
    }).sort((a,b)=>Number(b.flag)-Number(a.flag)||Math.abs(b.diff??0)-Math.abs(a.diff??0));
    const shown=entries.filter(x=>x.flag);
    const period=target+(explicit?'（本期指定）':'（依歷史末月 '+latest+' 推算，請核對）');
    const method='以至少三個年度的同月合計中位數比較。差額達 '+minDelta+' 且幅度達 '+minPct+'% 才標記，基準為零只看差額。細分占比來自前後兩期的絕對變動，不能直接解釋同月差距。';
    const summary=[
      '管理摘要 · 同月比較 '+period,
      shown.length+' 組達門檻，'+entries.filter(v=>v.diff===null).length+' 組因資料不足或本期缺席未判定。',
      ...shown.slice(0,3).map(({x,diff,status})=>tag(x.name)+status+'，與同月中位數差 '+signed(diff)+'。兩期主要變動為 '+driver(x)+'。'),
      method
    ].join('\n');
    const view={title:'同月比較',
      headers:['群組','同月判定','目標月份','本期','同月年數','同月中位數','同月差額','同月變動率','兩期主要細分變動','覆核建議','歷史年度','覆核'],
      rows:entries.map(x=>x.row),flags:entries.map(x=>x.flag),note:period+'。'+method};
    return {view,summary};
  }
  function median(xs) {
    xs.sort((x,y)=>x-y);
    const k = Math.floor(xs.length/2);
    return xs.length % 2 ? xs[k] : xs[k-1]/2 + xs[k]/2;
  }
  function evaluateHistory(periods, current, limit) {
    const values = Array.from(periods?.values() ?? [], r => r.sum);
    const count = values.length;
    const absent = status => ({cells:[count,'—','—','—',status], flagged:false});
    if (!current) return absent('本期缺席');
    if (count < 5) return absent(count ? '不足五期' : '無歷史');
    const center = median(values);
    const mad = median(values.map(x => Math.abs(x-center)));
    const score = mad ? (current.sum-center)/(1.4826*mad) : null;
    const low = values[0], high = values[count-1];
    const flagged = mad ? Math.abs(score) >= limit : current.sum < low || current.sum > high;
    const status = mad ? (flagged ? (score > 0 ? '異常偏高' : '異常偏低') : '門檻內')
      : low === high ? (flagged ? '偏離固定值' : '維持固定值')
      : (flagged ? '超出歷史範圍' : '歷史範圍內');
    return {
      cells:[count, money(center), money(mad), score === null ? '—' : Number(score.toFixed(3)), status],
      lower:money(mad ? center-limit*1.4826*mad : low),
      upper:money(mad ? center+limit*1.4826*mad : high),
      distance:(current.sum-center)/100,
      flagged
    };
  }
  function historicalReview(items,limit) {
    const out = [...items].sort((a,b) =>
      Number(b.baseline.flagged)-Number(a.baseline.flagged) ||
      Math.abs(b.baseline.distance??0)-Math.abs(a.baseline.distance??0));
    const rows=out.map(x=>{
      const {cells:[count,center,mad,score,status],flagged,lower,upper,distance}=x.baseline;
      let action,reason;
      if (!x.c) {
        action='先核對本期是否漏匯或更名';
        reason='缺少本期數值，不以零替代';
      } else if(count<5) {
        action='補齊至少 '+(5-count)+' 個不同期別';
        reason='不足五期，暫不判異常';
      } else {
        reason=mad>0?'偏離分數絕對值 ≥ '+limit:
          lower===upper?'歷史固定，核對是否變值':'MAD 為零，核對是否超出歷史範圍';
        action=!flagged?'保留觀察，按一般週期覆核':
          !x.p?'核對群組更名、歸類或前期漏匯':
          x.split?.offset?'先核對細分歸類與反向變動':
          distance>0?'核對重複入帳、單位與涵蓋期間':'核對漏列、沖銷與截止時間';
      }
      const bound=v=>v==null?'—':Number(v.toFixed(6));
      return [x.name,status,x.c?money(x.b):'—',center,distance??'—',action,count,mad,score,
        bound(lower),bound(upper),reason,flagged?'是':'否'];
    });
    return {title:'歷史異常覆核',
      headers:['群組','歷史判定','本期','歷史中位數','差距','覆核建議','歷史期數','MAD','偏離分數','參考下限','參考上限','判斷依據','覆核'],
      rows,flags:out.map(x=>x.baseline.flagged),
      note:'先列歷史異常，再按與中位數的絕對差距排序。標記只看歷史判定，不套用兩期變動門檻。MAD 大於零時，觸及或超出界線即標記。MAD 為零時，只標記超出歷史最小至最大值的數據。分數與界線顯示已四捨五入，判定使用完整精度。未校正季節性。'};
  }
  // Store only actual observations. A dense group × period matrix would be
  // quadratic for long-form CSVs in which different groups cover different dates.
  function trends(items,history,thresholds) {
    const collator = new Intl.Collator('zh-Hant',{numeric:true});
    const labels = new Set();
    for (const item of items) {
      const series = history?.get(item.name);
      if (series) for(const key of series.keys()) labels.add(key);
    }
    const periods = [...labels].sort(collator.compare);
    const positions = new Map(periods.map((s,i)=>[s,i]));
    const groups = items.map(x=>{
      const obs = Array.from(history?.get(x.name) ?? [], ([period,v])=>
        ({period,index:positions.get(period),value:money(v.sum),count:v.count})
      ).sort((a,b)=>a.index-b.index);
      const center = x.baseline?.cells[1];
      const baseline = typeof center==='number' ? center : null;
      return {
        name:x.name,obs,previous:x.p?money(x.a):null,current:x.c?money(x.b):null,
        baseline,offset:money(x.split?.offset ?? 0),
        vsBaseline:baseline!==null && x.c ? Number((money(x.b)-baseline).toFixed(3)) : null,
        status:x.baseline?.cells[4] ?? '未提供歷史基準'
      };
    });
    return {groups,periods,thresholds};
  }
  return {
    title: 'Metric Detective',
    subtitle: '從總額追到各群組與細分的增減，查看互相抵消的變化與歷史異常。',
    inputs: [
      {label: '前期報表', hint, sample: 'group,segment,value\n北區,門市,18000\n中區,門市,10000\n南區,門市,9000\n南區,線上,3000\n快閃店,展售,2000\n其他,批發,0\n退貨,門市,-900'},
      {label: '本期報表', hint:hint+'同月模式可用 period 指定 YYYY-MM，省略時取歷史末月的下一個月。', sample: 'group,segment,value\n北區,門市,13000\n中區,門市,12000\n中區,門市,3000\n南區,門市,5000\n南區,線上,7000\n官網,線上,2000\n其他,批發,300\n退貨,門市,-1200'},
      {label:'歷史基準（選填）', optional:true,
        hint:'表頭 group,period,value 或 群組,期間,數值。同組同一期加總。請排除本期，每組至少五期才評估。',
        sample:'group,period,value\n' + [
          ['北區',17100,18200,17500,18400,18000,17600],
          ['中區',11000,9800,11400,9700,10200,10000],
          ['南區',9000,9000,9000,9000,9000,9000],
          ['退貨',-800,-750,-1000,-900]
        ].flatMap(([name,...xs])=>xs.map((x,i)=>name+',2026-0'+(i+1)+','+x)).join('\n')}
    ],
    options: [
      {key: 'minDelta', label: '最小絕對差額', value: 1, min: 0, max: 1e12},
      {key: 'minPct', label: '最小變動幅度 (%)', value: 10, min: 0, max: 100000},
      {key:'zLimit',label:'歷史偏離門檻',value:3.5,min:0.1,max:1000}
    ],
    run(texts, opts = {}) {
      const minDelta = num(opts.minDelta ?? 1, '最小絕對差額', 0, 1e12, false);
      const minPct = num(opts.minPct ?? 10, '最小變動幅度', 0, 100000, false);
      const aFields = layout(texts[0]), bFields = layout(texts[1]);
      const segmented = !!aFields.segment;
      const prev = read(texts[0], '前期',false,aFields), curr = read(texts[1], '本期',false,bFields);
      if (segmented !== !!bFields.segment) throw Error('兩期都要填入細分欄，或同時移除該欄。');
      const history = texts[2]?.trim() ? read(texts[2], '歷史基準', true) : null;
      const limit = history ? num(opts.zLimit ?? 3.5,'歷史偏離門檻',0.1,1000,false) : null;
      const groups = new Set([...prev.keys(), ...curr.keys()]);
      let before = 0, after = 0, magnitude = 0, merged = 0;
      const items = Array.from(groups, name => {
        const p = prev.get(name), c = curr.get(name);
        const a = p?.sum ?? 0, b = c?.sum ?? 0, delta = safe(b - a);
        before = safe(before + a);
        after = safe(after + b);
        magnitude = safe(magnitude + Math.abs(delta));
        if (p?.count > 1 || c?.count > 1) merged++;
        const rate = a && c ? delta * 100 / Math.abs(a) : null;
        const status = !p ? '新增' : !c ? '消失' : !delta ? '持平' : !a ? '零基期' : delta > 0 ? '增加' : '減少';
        const baseline = history ? evaluateHistory(history.get(name),c,limit) : null;
        const split = segmented ? splitGroup(p,c,delta) : null;
        const flag = !!split?.offset || !!baseline?.flagged || !p || !c || (delta !== 0 && money(Math.abs(delta)) >= minDelta &&
                   (rate === null || Math.abs(rate) >= minPct));
        return {name, p, c, a, b, delta, rate, status, flag,baseline,split};
      });
      items.sort((x,y) => Math.abs(y.delta) - Math.abs(x.delta) || x.name.localeCompare(y.name, 'zh-Hant'));
      const net = safe(after - before);
      const offset = (magnitude - Math.abs(net)) / 2;
      const seasonal=[true,1,'1'].includes(opts.seasonal)?seasonalReview(items,history,texts[1],minDelta,minPct):null;
      return {
        trends:trends(items,history,{minDelta,minPct,limit}),
        summary:(seasonal ? seasonal.summary+'\n\n' : '')+report(items,before,after,net,offset,!!history),
        views:[...(segmented?[drilldown(items)]:[]),...(history?[historicalReview(items,limit)]:[]),...(seasonal?[seasonal.view]:[])],
        stats: [['前期合計', money(before)], ['本期合計', money(after)], ['淨變動', money(net)], ['絕對變動合計', money(magnitude)],
          ...(history ? [['歷史異常群組',items.filter(x=>x.baseline.flagged).length]] : [])],
        headers: ['群組', '狀態', '前期', '本期', '差額', '變動率', '絕對變動占比', '前期筆數', '本期筆數', '覆核',
          ...(history ? ['歷史期數','歷史中位數','MAD','偏離分數','歷史判定'] : [])],
        rows: items.map(({name,p,c,a,b,delta,rate,status,flag,baseline}) => [
          name, status, p ? money(a) : '—', c ? money(b) : '—', money(delta),
          rate === null ? '—' : pct(rate), magnitude ? pct(Math.abs(delta)*100/magnitude) : '—',
          p?.count ?? 0, c?.count ?? 0, flag ? '是' : '否', ...(baseline?.cells ?? [])
        ]),
        flags: items.map(x => x.flag),
        note: '正負變動各有 ' + money(offset) + ' 互相抵消。' + merged + ' 個群組含同一期多筆資料，已加總。' +
          '新增或消失一律覆核，缺席按零計差額。其他變動須同時達兩門檻。變動率以差額除以前期絕對值，零基期只看差額。' +
          '請確認各期單位和涵蓋範圍一致。平均值、比例不適合直接加總。' +
          (segmented ? '同組細分有增有減時另行標記，請查看細分貢獻。' : '') +
          (history ? '歷史異常另行標記，即使兩期持平也會覆核。偏離分數為（本期 − 中位數）÷（1.4826 × 中位絕對偏差 MAD），絕對值達 '
            + limit + ' 即標記。MAD 為零時改看是否超出歷史最小及最大值。此歷史判定未調整季節性，啟用同月比較後會另列同月判定。' : '')
      };
    }
  };
})();
if (typeof module !== 'undefined') module.exports = app;
