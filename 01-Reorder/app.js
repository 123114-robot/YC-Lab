const app = {
  title: '補貨試算',
  subtitle: '比較整箱報價與到貨風險，再按預算選出能完整補足最多料號的採購組合。',
  inputs: [{
    label: '庫存與採購條件',
    hint: '每料號一列，最多一批已確認在途。無在途時數量與到貨日都填 0。以件為單位，日需求可填 3 位小數。第 0 天是今天，第 1 天起每日扣庫，到貨當天先收貨。',
    sample: [
      '料號,現貨,預留,在途,到貨日,日需求,交期,安全天數,每箱,最低採購量',
      'A12,20,0,10,2,8,5,2,12,0',
      'USB-C,100,20,120,12,15,6,2,25,50',
      'MCU-32,65,5,0,0,9,5,2,20,50',
      'FAN-24,135,15,20,4,7.5,8,2,10,20',
      'R-10K,310,10,500,5,100,9,1,100,100'
    ].join('\n')
  },{
    label:'逐日銷量（選填）',optional:true,
    hint:'每天每料號一列，銷量請填整數件，無銷售填 0。以全表最後日期回推，所列料號須填滿這段期間。未列的料號使用手填日需求。日期格式 YYYY-MM-DD。',
    sample:['料號,日期,銷量', ...[6,8,7,10,8,9,8].map((n,i)=>'A12,2026-11-0'+(i+1)+','+n),
      ...[6,7,8,7,6,7,8].map((n,i)=>'MCU-32,2026-11-0'+(i+1)+','+n)].join('\n')
  },{
    label:'供應商報價（選填）',optional:true,
    hint:'每料號與供應商一列。運費、訂購費每料號各收一次，同幣別最多兩位小數。訂購費欄可略，空白採預設。額外延遲也計入供貨天數。',
    sample:['料號,供應商,供貨天數,單價,運費,每箱,起訂量,訂購費','A12,北廠,3,4.50,12,12,24,4','A12,南廠,5,3.20,0,12,12,3','A12,東廠,3,4.00,15,10,20,2','USB-C,中廠,4,2.15,10,25,50,','R-10K,中廠,2,0.05,5,100,100,1','R-10K,南廠,3,0.04,1,500,300,2'].join('\n')
  }],
  options: [{key: 'extraDays', label: '新購額外延遲（天）', value: 0, min: 0, max: 365},
    {key:'windowDays',label:'平均銷量天數',value:7,min:1,max:90},
    {key:'budget',label:'報價預算（−1 不限）',value:-1,min:-1,max:1e10},
    {key:'orderFee',label:'預設每料訂購費',value:0,min:0,max:1e8}],
  run(texts, opts = {}) {
    const extra = num(opts.extraDays ?? 0, '額外延遲', 0, 365);
    const records = csv(texts[0], {
      sku: ['料號', '品號'], stock: ['現貨', '庫存', 'onhand'],
      reserved: ['預留', '已預留'], inbound: ['在途', '在途量'],
      eta: ['到貨日', '距到貨天數'], daily: ['日需求', '日耗'],
      lead: ['交期', '交期天數', 'leadtime'], buffer: ['安全天數'],
      pack: ['每箱', '每箱件數'], moq: ['最低採購量', '起訂量', '起訂']
    });
    if (!records.length) throw Error('請提供至少一筆物料。');
    const key = sku => sku.trim().normalize('NFKC').toUpperCase();
    const windowDays = num(opts.windowDays ?? 7, '平均銷量天數', 1, 90);
    const dailySales = new Map(), totals = new Map();
    const dayMs = 86400000;
    const dateLabel = day => new Date(day).toISOString().slice(0,10);
    let latest=-Infinity;
    if(texts[1]?.trim()){
      const skus = new Set(records.map(r=>key(r.sku)));
      const history=csv(texts[1],{sku:['料號','品號'],date:['日期'],sales:['銷量','銷售量','qty']});
      history.forEach((r,i)=>{
        const id=key(r.sku), where='銷量第 '+(i+2)+' 列 ';
        if(!id || !skus.has(id))throw Error(where+'料號未列入庫存。');
        const day=Date.parse(r.date+'T00:00:00Z');
        if(!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(r.date) || !Number.isFinite(day) || dateLabel(day)!==r.date)throw Error(where+'日期無效，請填 YYYY-MM-DD。');
        if(!dailySales.has(id))dailySales.set(id,new Map());
        const series=dailySales.get(id);
        if(series.has(day))throw Error(where+'同一料號與日期重複。');
        series.set(day,num(r.sales,where+'銷量',0,1e8));
        latest=Math.max(latest,day);
      });
      for(const [id,series] of dailySales){
        let sum=0;
        for(let i=0;i<windowDays;i++){
          const day=latest-i*dayMs;
          if(!series.has(day))throw Error(id+' 缺少 '+dateLabel(day)+' 銷量，請補齊日資料或縮短平均天數。');
          sum+=series.get(day);
        }
        totals.set(id,sum);
      }
    }
    const seen = new Set(), flags = [];
    let buying = 0, chasing = 0, earlyRisk = 0;
    const basis=new Map()
    const rows = records.map((r, i) => {
      const where = '第 ' + (i + 2) + ' 列 ';
      const sku = r.sku.trim();
      const id = key(sku);
      if (!sku || seen.has(id)) throw Error(where + '料號空白或重複，請核對 ' + sku);
      seen.add(id);
      const stock = num(r.stock, where + '現貨');
      const reserved = num(r.reserved, where + '預留', 0, stock);
      const inbound = num(r.inbound, where + '在途');
      const eta = num(r.eta, where + '到貨日', 0, 3650);
      const lead = num(r.lead, where + '交期', 0, 3650) + extra;
      const end = lead + num(r.buffer, where + '安全天數', 0, 3650);
      const pack = num(r.pack, where + '每箱', 1);
      const moq = num(r.moq, where + '最低採購量');
      if (!/^\d+(?:\.\d{1,3})?$/.test(r.daily)) throw Error(where + '日需求應為非負數，最多 3 位小數。');
      // Keep the historical mean as a ratio; never multiply the rounded display value.
      const manual = Math.round(num(r.daily, where + '日需求', 0, 1e8, false) * 1000);
      const history=totals.has(id);
      const rate = history?totals.get(id):manual;
      const denominator = history?windowDays:1000;
      const free = stock - reserved;
      const demand = day => Math.ceil(rate * day / denominator);
      const target = demand(end);
      // At most one confirmed receipt. Peak unmet demand occurs just before it or at horizon end.
      const peak = day => Math.max(0, demand(Math.min(day, Math.max(0, eta - 1))) - free, demand(day) - free - inbound);
      const early = peak(Math.max(0, lead - 1));
      const net = Math.max(0, target - free - inbound);
      const chase = peak(end) - net;
      const boxes = net ? Math.ceil(Math.max(net, moq) / pack) : 0;
      const buy = boxes * pack;
      basis.set(id,{sku,net,end,peak,earlyAt:day=>peak(Math.min(end,Math.max(0,day-1)))})
      const manualGap=Math.ceil(manual*end/1000)-free-inbound;
      const manualBuy=manualGap>0?Math.ceil(Math.max(manualGap,moq)/pack)*pack:0;
      // Ordered surplus can cover late receipts only from the new order's arrival day.
      const residual = Math.max(early, peak(end) - buy);
      const first = units => rate ? Math.floor(units * denominator / rate) + 1 : Infinity;
      const shortage = first(free) < eta ? first(free) : first(free + inbound);
      const actions = [];
      if (early) { earlyRisk++; actions.push('需加急'); }
      if (chase && residual) { chasing++; actions.push('催交'); }
      if (buy) { buying++; actions.push('採購'); }
      flags.push(actions.length > 0 || buy!==manualBuy);
      return [sku, actions.join('、') || '充足', buy, boxes, chase, early, free,
        target, net, buy - net, shortage <= end ? 'D+' + shortage : '—', residual,
        history?windowDays+' 日均':'手填',manual/1000,Number((rate/denominator).toFixed(3)),manualBuy,buy-manualBuy];
    });
    const views=[]
    let summary='共 '+rows.length+' 個料號，'+buying+' 個要新購，'+earlyRisk+' 個交期前有缺口。'
    if(texts[2]?.trim()){
      const spec={sku:['料號'],supplier:['供應商'],days:['供貨天數','lead'],price:['單價'],freight:['運費'],pack:['每箱'],moq:['起訂量','最低採購量']}
      const fees=['fee','訂購費','下單費','orderfee']
      const header=Papa.parse(texts[2],{preview:1,skipEmptyLines:'greedy',delimitersToGuess:[',','\t',';']}).data[0]||[]
      const hasFee=header.some(s=>fees.includes(s.trim().toLowerCase().replace(/[ _-]/g,'')))
      if(hasFee)spec.fee=fees
      const quotes=csv(texts[2],spec)
      const grouped=new Map()
      const cents=(x,name,max=1e8)=>{
        if(!/^\d+(?:\.\d{1,2})?$/.test(x))throw Error(name+' 須為非負金額，最多兩位小數')
        return Math.round(num(x,name,0,max,false)*100)
      }
      const feeDefault=cents(opts.orderFee??0,'預設每料訂購費')
      const budget=String(opts.budget??-1)==='-1'?Infinity:cents(opts.budget,'報價預算',1e10)
      quotes.forEach((q,i)=>{
        const id=key(q.sku),base=basis.get(id),at='報價第 '+(i+2)+' 列 '
        if(!base||!q.supplier)throw Error(at+'請確認料號及供應商')
        if(!grouped.has(id))grouped.set(id,new Map())
        const set=grouped.get(id),vendor=key(q.supplier)
        if(set.has(vendor))throw Error(at+'同一料號供應商重複')
        const arrival=num(q.days,at+'供貨天數',0,3650)+extra,pack=num(q.pack,at+'每箱',1),moq=num(q.moq,at+'起訂量')
        const price=cents(q.price,at+'單價'),freight=cents(q.freight,at+'運費')
        const qty=base.net?Math.ceil(Math.max(moq,base.net)/pack)*pack:0
        const fee=q.fee?cents(q.fee,at+'訂購費'):feeDefault
        const cost=qty?qty*price+freight+fee:0
        if(!Number.isSafeInteger(cost)||cost>4e15)throw Error(at+'總金額超出計算範圍')
        set.set(vendor,{base,name:q.supplier,arrival,qty,cost,risk:base.earlyAt(arrival),price,freight,fee,moq,pack})
      })
      const report=[],alerts=[],picks=[]
      for(const set of grouped.values()){
        const list=[...set.values()].sort((a,b)=>a.risk-b.risk||a.cost-b.cost||a.arrival-b.arrival)
        const best=list.find(x=>x.base.net&&x.arrival<=x.base.end)
        if(best)picks.push(best.base.sku+' → '+best.name+'（'+best.qty+' 件，含運 '+(best.cost/100).toFixed(2)+'，到貨前缺 '+best.risk+' 件）')
        for(const x of list){
          const status=!x.base.net?'無須新購':x.arrival>x.base.end?'晚於計畫':x===best?'優先洽詢':'備選'
          const line=[x.base.sku,x.name,status,x.base.end,x.arrival,x.risk,x.qty,x.price/100,x.freight/100,x.cost/100,x.qty-x.base.net]
          if(hasFee||feeDefault)line.push(x.fee/100)
          report.push(line)
          alerts.push(x.risk>0||status==='晚於計畫')
        }
      }
      views.push({title:'供應商比較',headers:['料號','供應商','判定','計畫天數','到貨日','到貨前缺口','購買件數','單價','報價運費','含運總額','多買件數',...(hasFee||feeDefault?['報價訂購費']:[])],rows:report,flags:alerts,note:'本表不套預算。限期內先比到貨前最大缺口，再比含運總額（含訂購費），到貨早者破同分。晚於計畫者僅試算。實際預算分配另見預算採購單。'})
      // One indivisible bid per SKU. Independent line fees and equal weight per
      // SKU allow a cheapest-feasible-bid prefix to maximize the count covered.
      const compareCost=(a,b)=>a.cost-b.cost || a.risk-b.risk || a.arrival-b.arrival
      const priced=[],unavailable=[]
      for(const [id,base] of basis){
        if(!base.net)continue
        const set=grouped.get(id)
        const bid=set&&[...set.values()].filter(x=>x.arrival<=base.end).sort(compareCost)[0]
        if(bid)priced.push(bid)
        else unavailable.push([base.sku,set?'全部逾期':'尚無報價','—',base.net,'—','—','—','—','—','—','—','—','—',0,0])
      }
      let spent=0,covered=0
      const plan=[],risks=[],funded=new Map()
      for(const x of priced.sort(compareCost)){
        const accept=x.cost<=budget-spent
        if(accept){
          funded.set(x.base,x)
          spent+=x.cost
          if(!Number.isSafeInteger(spent)||spent>4e15)throw Error('採購總額超出計算範圍，請縮小資料範圍')
          covered++
        }
        plan.push([x.base.sku,accept?'列入預算':'預算不足',x.name,x.base.net,x.arrival,x.risk,x.moq,x.pack,x.price/100,
          x.freight/100,x.fee/100,x.qty,x.cost/100,accept?x.qty:0,accept?x.cost/100:0])
        risks.push(!accept||x.risk>0)
      }
      plan.push(...unavailable)
      risks.push(...unavailable.map(()=>true))
      const recap='預算'+(Number.isFinite(budget)?(budget/100).toFixed(2)+'，可用餘額 '+((budget-spent)/100).toFixed(2):'不限')+'。列入 '+covered+' / '+buying+' 個待購料號，支出 '+(spent/100).toFixed(2)+'。'
      views.push({title:'預算採購單',headers:['料號','判定','候選供應商','淨缺','到貨日','到貨前缺口','起訂量','每箱','單價','運費','訂購費','候選件數','候選總額','列入件數','列入金額'],
        rows:plan,flags:risks,note:recap+'每種料號只選一筆能在原計畫內到貨的完整報價。按各料最低含費成本由小到大，先最大化覆蓋料號數，再最小化總額。同價先選到貨前缺口小者。無拆單、合併運費或優先級權重。標記未列入或到貨前仍有缺口的料號。'})
      summary+='\n'+recap+' 未列入或仍有到貨前缺口的料號請人工覆核。\n以下為未套預算、按交期風險優先的比較，並非採購單。可按期供應 '+picks.length+' 個待購料號。'+(picks.length?'\n'+picks.slice(0,8).join('\n'):'')
      const actions=[],decisionQueue=[]
      for(const [id,base] of basis){
        const selected=funded.get(base),offers=[...(grouped.get(id)?.values()||[])]
        // Largest shortfall observed up to a day, accounting for the actual
        // budget selection and for the confirmed receipt on its original day.
        const unmet=(bid,day)=>!bid||bid.arrival>day?base.peak(day):
          Math.max(bid.risk,base.peak(day)-bid.qty)
        const gap=unmet(selected,base.end)
        if(!gap)continue
        let first=1,last=base.end
        while(first<last){
          const mid=Math.floor((first+last)/2)
          if(unmet(selected,mid)>0)last=mid
          else first=mid+1
        }
        const currentCost=selected?.cost||0
        const alternatives=offers.filter(q=>q.qty&&q.arrival<=base.end)
          .map(q=>({q,remaining:unmet(q,base.end),add:Math.max(0,q.cost-currentCost-(budget-spent))}))
          .filter(x=>x.remaining<gap)
          .sort((a,b)=>Number(a.add>0)-Number(b.add>0)||a.remaining-b.remaining||a.q.cost-b.q.cost||a.q.arrival-b.q.arrival)
        const alt=alternatives[0]
        const action=alt?(alt.add?'申請追加預算':selected?'洽詢改單':'洽詢下單'):
          !base.net?'催交在途':!offers.length?'補詢報價':selected?'協調加急或借料':'詢問更早交期'
        decisionQueue.push({base,selected,alternatives,currentCost,action,gap,first})
        actions.push([base.sku,first,gap,selected?.name??'—',selected?.arrival??'—',action,
          alt?.q.name??'—',alt?.q.arrival??'—',alt?.q.qty??'—',alt?.remaining??'—',
          alt?(alt.q.cost-currentCost)/100:'—',alt?alt.add/100:'—'])
      }
      actions.sort((a,b)=>a[1]-b[1]||b[2]-a[2])
      views.push({title:'到貨缺口處置',headers:['料號','首次缺料日','最大缺口','預算供應商','預算到貨日','建議處置','改善報價','改善到貨日','改善購量','改善後仍缺','差額','另需預算'],
        rows:actions,flags:actions.map(()=>true),note:'只列依預算下單後仍缺的品項，含未列入者及晚到在途。天數自今天起算。單獨替換一筆時，先選不超預算的改善報價，再比剩餘缺口與成本。每列獨立試算，共用的預算餘額不可重複使用。加急或借料需另行確認。'})
      summary+='\n按預算選擇及在途原到貨日，'+actions.length+' 種料仍有缺口。'+(actions.length?'最早 D+'+actions[0][1]+'，請先核對 '+actions[0][0]+'。':'')
      // Replace at most one line per SKU. Later choices may only spend the
      // balance remaining after all earlier upgrades in this simulation.
      decisionQueue.sort((a,b)=>a.first-b.first||b.gap-a.gap)
      let adjusted=spent,changed=0,open=0
      const combined=decisionQueue.map(({base,selected,alternatives,currentCost,action,gap,first},i)=>{
        const better=alternatives.find(x=>x.q.cost-currentCost<=budget-adjusted)
        const decision=better?.q||selected
        const delta=(decision?.cost||0)-currentCost
        adjusted+=delta
        if(!Number.isSafeInteger(adjusted)||adjusted>4e15)throw Error('改單總額超出計算範圍')
        if(better)changed++
        const remaining=better?.remaining??gap
        if(remaining)open++
        const reason=better?'改用改善報價':alternatives.length?'餘額不足':action
        return [i+1,base.sku,first,gap,reason,selected?.name??'—',decision?.name??'—',
          decision?.arrival??'—',decision?.qty||0,delta/100,remaining,
          Number.isFinite(budget)?(budget-adjusted)/100:'不限']
      })
      const memo='共用餘額試算可調整 '+changed+' 筆，原採購單加改單共 '+(adjusted/100).toFixed(2)+'，仍有 '+open+' 種料存在缺口。'
      summary+='\n'+memo
      views.push({title:'共用餘額改單',headers:['順位','料號','原首次缺料日','原最大缺口','處置','原供應商','試算供應商','試算到貨日','試算件數','增支','仍缺件數','操作後餘額'],
        rows:combined,flags:combined.map(r=>r[10]>0),note:memo+'先保留預算採購單，再對有缺口的料號依首缺日由早到晚、同日先處理大缺口。每筆選當時餘額可負擔且剩餘缺口最小的改善報價，同等條件取低價。只列原先有缺口的料號；按順位扣款，請勿與單筆試算疊加。此為依序試算，未保證全局最佳，亦未送出訂單。'})
    }
    return {
      summary,views,
      stats: [['物料品項', rows.length], ['需採購', buying], ['需催交', chasing], ['交期前斷料', earlyRisk]],
      headers: ['料號','建議處理','建議採購','箱數','催交','交期前缺口','可用現貨','目標','淨缺','超買','首次缺料日','採購後仍缺','來源','手填日需求','採用日需求','手填採購','採購變化'],
      rows, flags,
      note: (totals.size?'銷量期間 '+dateLabel(latest-(windowDays-1)*dayMs)+' 至 '+dateLabel(latest)+'。日均顯示至小數三位，計算保留原精度。缺貨期間的實銷可能低估需求。':'')+'目標涵蓋交期、延遲及安全天數，淨缺已扣全部在途。催交為未考慮整箱超買的估量。採購後仍缺是新購按期到貨、在途不提前時的最大缺口，請以此確認加急量。各缺口不可相加。首次缺料日未計入新購。'
    };
  }
};
if (typeof module !== 'undefined') module.exports = app;
