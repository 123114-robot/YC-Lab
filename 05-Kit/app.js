const app = {
  title: 'BOM Guardian',
  subtitle: '展開多層物料表、估算損耗，按工單優先級分倉鎖料並核對缺件成本。',
  inputs: [
    {
      label: '工單清單',
      hint: '每張工單一列。優先級從 0 起，小數字優先，同級依原列順序。',
      sample: `工單號,機種,台數,優先級
WO-601,ENV-A,20,1
WO-602,IO-B,15,2
RUSH-01,IO-B,5,0`
    },
    {
      label: '多層物料表',
      hint: '料號若也是機種，會繼續展開其用料。每層用量填正整數，同一父件與子件不可重複。限 32 層。',
      sample: `機種,料號,每台用量
ENV-A,PCB-A,1
ENV-A,LED-G,2
ENV-A,CORE,1
IO-B,PCB-B,1
IO-B,CORE,1
CORE,LED-G,1
CORE,MCU-01,1`
    },
    {
      label: '物料庫存',
      hint: '現貨包含外部預留。倉庫欄可略。同一料號按庫存列順序跨倉分配，各倉須能即時調用。',
      sample: `料號,現貨,預留,倉庫
PCB-A,24,2,主倉
PCB-B,18,0,主倉
LED-G,32,4,主倉
LED-G,20,0,備倉
MCU-01,34,3,主倉
MCU-01B,7,2,備倉`
    },
    {
      label: '核准替代料（選填）',
      optional: true,
      hint: '每列代表一組所有工單均可 1:1 換用的料號。替代料須專用，不能兼作主料。留空時只用主料。',
      sample: `主料,替代料
MCU-01,MCU-01B`
    },
    {
      label: '損耗與補料單價（選填）',
      optional: true,
      hint: '僅填末階主料，100 基點為 1%。損耗留空按 0 計，價格留空不估價。單價同幣別，最多兩位小數。',
      sample: `料號,損耗基點,補料單價
PCB-A,100,3.50
PCB-B,200,3.80
LED-G,0,0.06
MCU-01,,6.25`
    }
  ],
  options: [],
  run(texts) {
    const id = (value, name) => {
      if (!value || /[\x00-\x1f]/.test(value)) throw Error(name + ' 不可空白或含有控制字元')
      if (value.length > 120) throw Error(name + ' 長度限制為 120 字元')
      return value
    }
    const qty = (value, name, min = 0) => {
      if (!/^\d+$/.test(value)) throw Error(name + ' 請填整數')
      return num(value, name, min, 10000000, true)
    }
    const seen = new Set()
    const orders = csv(texts[0], {
      job: ['工單號', '工單', 'order', 'work_order'],
      model: ['機種', '產品', 'product'],
      units: ['台數', '數量', 'qty'],
      priority: ['優先級', '優先順序']
    }).map((r, i) => {
      const job = id(r.job, '工單號')
      if (seen.has(job)) throw Error('工單號重複：' + job)
      seen.add(job)
      return {
        job, model: id(r.model, job + ' 機種'),
        units: qty(r.units, job + ' 台數', 1),
        priority: qty(r.priority, job + ' 優先級'), i
      }
    }).sort((a, b) => a.priority - b.priority || a.i - b.i)
    if (!orders.length) throw Error('請至少提供一張工單')

    const stock = new Map()
    const stockFields = {
      sku: ['料號', 'part'], stock: ['現貨', '庫存', 'onhand'], reserved: ['預留', '已預留']
    }
    const warehouseAliases=['warehouse','倉庫','倉別','庫別','location']
    const header=Papa.parse(texts[2],{preview:1,skipEmptyLines:'greedy',delimitersToGuess:[',','\t',';']}).data[0]||[]
    const multi=header.some(x=>warehouseAliases.includes(x.trim().toLowerCase().replace(/[ _-]/g,'')))
    if(multi)stockFields.warehouse=warehouseAliases
    for (const r of csv(texts[2], stockFields)) {
      const sku = id(r.sku, '庫存料號')
      const location=multi?id(r.warehouse,sku+' 倉庫'):'預設倉'
      const part=stock.get(sku)||{total:0,held:0,free:0,shortage:0,sites:new Set(),lots:[],cursor:0}
      if(part.sites.has(location))throw Error('庫存料號重複：' + sku+' / '+location)
      const total = qty(r.stock, sku + ' 現貨')
      const held = qty(r.reserved, sku + ' 預留')
      if (held > total) throw Error(sku + ' 預留不可超過現貨')
      part.sites.add(location)
      part.lots.push({location,total,held,free:total-held})
      part.free+=total-held
      part.total+=total
      part.held+=held
      stock.set(sku,part)
    }

    const models = new Map()
    for (const r of csv(texts[1], {
      model: ['機種', '產品', 'product'], sku: ['料號', 'part'], per: ['每台用量', '用量', 'qty_per']
    })) {
      const model = id(r.model, 'BOM 機種')
      const sku = id(r.sku, model + ' 料號')
      if (!models.has(model)) models.set(model, new Map())
      const lines = models.get(model)
      if (lines.has(sku)) throw Error('BOM 重複：' + model + ' / ' + sku)
      lines.set(sku, qty(r.per, model + ' / ' + sku + ' 每台用量', 1))
    }

    // Subassemblies are always exploded. Do not silently allocate both their
    // inventory and their children, or confuse missing leaves with zero stock.
    for (const name of models.keys()) {
      if (stock.has(name)) throw Error(name + ' 同時是機種與庫存料號。請只保留末階零件庫存。')
    }
    const safe = (n, key) => {
      if (!Number.isSafeInteger(n)) throw Error(key + ' 需求超過整數安全範圍')
      return n
    }
    const cache = new Map(), stack = []
    let pathChars = 0
    function expand(name) {
      const cycle = stack.indexOf(name)
      if (cycle !== -1) throw Error('BOM 循環：' + stack.slice(cycle).concat(name).join(' → '))
      if (cache.has(name)) return cache.get(name)
      if (stack.length >= 32) throw Error('BOM 超過 32 層：' + name)
      stack.push(name)
      const leaves = new Map()
      function append(sku, per, depth, paths) {
        if (depth > 32) throw Error('BOM 超過 32 層：' + name)
        const line = leaves.get(sku) || {per:0, depth:0, paths:[], chars:0}
        line.per = safe(line.per + per, sku)
        line.depth = Math.max(line.depth, depth)
        for (const path of paths) {
          line.chars += path.length + 3
          pathChars += path.length + 3
          if (line.chars > 24000 || pathChars > 4000000)
            throw Error('BOM 路徑過多，請縮小規劃範圍。涉及 ' + name + ' / ' + sku)
          line.paths.push(path)
        }
        leaves.set(sku, line)
      }
      for (const [child, factor] of models.get(name)) {
        if (models.has(child)) {
          for (const [sku, nested] of expand(child)) {
            append(sku, safe(factor * nested.per, sku), nested.depth + 1,
              nested.paths.map(path => name + ' → ' + child + ' ×' + factor + path.slice(child.length)))
          }
        } else {
          if (!stock.has(child)) throw Error('庫存表缺少料號：' + child + '（' + name + '）。若無庫存請明填 0。')
          append(child, factor, 1, [name + ' → ' + child + ' ×' + factor])
        }
      }
      stack.pop()
      cache.set(name, leaves)
      return leaves
    }
    for (const model of models.keys()) expand(model)

    const alternates = new Map(), assigned = new Set()
    const leaves = new Set()
    for (const lines of models.values()) {
      for (const child of lines.keys()) if (!models.has(child)) leaves.add(child)
    }
    if (texts[3]?.trim()) {
      for (const r of csv(texts[3], {
        primary: ['主料', '主料號', 'sku'], alternate: ['替代料', '替代料號', 'alternative', 'substitute']
      })) {
        const main = id(r.primary, '主料'), alt = id(r.alternate, '替代料')
        if (main === alt) throw Error(main + ' 不可替代自己')
        if (alternates.has(main)) throw Error('主料重複：' + main)
        if (assigned.has(alt)) throw Error('替代料不得由多種主料共用：' + alt)
        if (!leaves.has(main)) throw Error('主料必須是 BOM 末階料號：' + main)
        if (leaves.has(alt) || models.has(alt)) throw Error('替代料不得兼作 BOM 用料或組件，請排除替代循環：' + alt)
        if (!stock.has(alt)) throw Error('庫存表缺少替代料：' + alt)
        alternates.set(main, alt)
        assigned.add(alt)
      }
    }
    const terms=new Map()
    if(texts[4]?.trim()){
      for(const r of csv(texts[4],{sku:['料號','主料'],lossbp:['損耗基點','損耗率基點'],price:['補料單價','單價','cost']})){
        if(!leaves.has(r.sku))throw Error('損耗與價格僅限 BOM 末階主料：'+r.sku)
        if(terms.has(r.sku))throw Error('損耗與價格重複：'+r.sku)
        const bp=num(r.lossbp||'0',r.sku+' 損耗基點',0,9999)
        if(r.price&&!/^\d+(?:\.\d{1,2})?$/.test(r.price))throw Error(r.sku+' 單價請填非負金額，最多兩位小數')
        const cents=r.price?Math.round(num(r.price,r.sku+' 單價',0,1e8,false)*100):null
        terms.set(r.sku,{bp,cents})
      }
    }
    const ledger=[]
    function reserve(part,amount,job,model,main,actual){
      part.free-=amount
      while(amount>0){
        const lot=part.lots[part.cursor]
        const take=Math.min(amount,lot.free)
        if(take&&multi)ledger.push([job,model,main,actual,lot.location,lot.total,lot.held,lot.free,take,lot.free-take])
        lot.free-=take
        amount-=take
        if(!lot.free)part.cursor++
      }
    }
    const picks = [], pickFlags = [], recovery=[]
    let alternateCount = 0, buildablePrimary = 0
    const rows = [], flags = [], missing = new Set()
    let planned = 0, buildable = 0, blocked = 0, exportedChars = 0
    for (const {job, model, units, priority} of orders) {
      const bom = cache.get(model)
      if (!bom) throw Error(job + ' 找不到機種 ' + model + ' 的物料表')
      if (rows.length + bom.size > 20000) throw Error('工單展開超過 20,000 列，請縮小單次規劃範圍')
      let ready = units, primaryReady = units
      const details = []
      for (const [sku, {per, depth, paths, chars}] of bom) {
        exportedChars += chars
        if (exportedChars > 8000000) throw Error('工單路徑資料過多，請減少單次工單數')
        const part = stock.get(sku)
        const alternate = alternates.get(sku)
        const substitute = alternate ? stock.get(alternate) : null
        const mainBefore = part.free, altBefore = substitute?.free ?? 0
        const before = mainBefore + altBefore
        const bp=terms.get(sku)?.bp||0
        const yieldBp=10000-bp
        const availableUnits=amount=>Math.floor(Math.floor(amount*yieldBp/10000)/per)
        primaryReady = Math.min(primaryReady, availableUnits(mainBefore))
        const capacity = availableUnits(before)
        const theoretical = safe(units * per, job + ' / ' + sku)
        // Integer arithmetic avoids rounding a fractional scrap item back to a whole unit.
        const need=bp?safe(Number((BigInt(theoretical)*10000n+BigInt(yieldBp-1))/BigInt(yieldBp)),sku):theoretical
        const mainQty = Math.min(mainBefore, need)
        const altQty = Math.min(altBefore, need - mainQty)
        const allocated = mainQty + altQty
        const short = need - allocated
        // Reserve for the full job, even when another component limits production.
        reserve(part,mainQty,job,model,sku,sku)
        if (substitute) {
          reserve(substitute,altQty,job,model,sku,alternate)
          alternateCount += altQty
          picks.push([job, model, priority, sku, need, mainBefore, mainQty, part.free,
            alternate, altBefore, altQty, substitute.free, short])
          pickFlags.push(altQty > 0 || short > 0)
        }
        part.shortage += short
        if (!Number.isSafeInteger(part.shortage)) throw Error(sku + ' 缺口總量超過安全範圍')
        if (short) missing.add(sku)
        ready = Math.min(ready, capacity)
        details.push({sku, per, part, before, capacity, need, allocated, short, depth, paths,
          substitute, alternate, mainQty, altQty, theoretical, bp})
      }
      planned += units
      buildable += ready
      buildablePrimary += primaryReady
      if (ready < units) blocked++
      details.sort((a, b) => a.capacity - b.capacity || b.short - a.short)
      if(ready<units){
        // Buy only enough to reach the next capacity bound. When several
        // leaves tie for minimum capacity, all must be restored together.
        const group=details.filter(x=>x.capacity===ready)
        const target=Math.min(units,details.find(x=>x.capacity>ready)?.capacity??units)
        const lines=group.map(x=>{
          const y=BigInt(10000-x.bp)
          const gross=Number((BigInt(target)*BigInt(x.per)*10000n+y-1n)/y)
          const required=gross-x.allocated
          const price=terms.get(x.sku)?.cents
          return {sku:x.sku,required,amount:price==null?null:price*required}
        })
        const cost=lines.some(x=>x.amount===null)?null:lines.reduce((s,x)=>s+x.amount,0)
        recovery.push({job,model,priority,ready,target,gain:target-ready,lines,cost,units})
      }
      for (const x of details) {
        const status = !x.short ? (x.altQty ? '替代後足夠' : '足夠') : x.capacity === ready ? '瓶頸' : '缺料'
        rows.push([job, model, priority, units, ready, x.sku, status, x.per, x.need,
          x.part.total + (x.substitute?.total ?? 0), x.part.held + (x.substitute?.held ?? 0),
          x.before, x.allocated, x.before - x.allocated, x.short, x.capacity,
          x.paths.join(' ｜ '), x.depth, x.mainQty, x.alternate ?? '—', x.altQty,
          x.theoretical,x.bp,x.need-x.theoretical])
        flags.push(x.short > 0)
      }
    }
    const top = [...missing].sort((a,b) => stock.get(b).shortage - stock.get(a).shortage)
      .slice(0, 5).map(sku => sku + ' 缺 ' + stock.get(sku).shortage + ' 件')
    const analyses=[]
    if(multi)analyses.push({title:'分倉鎖料',headers:['工單號','機種','主料','實際料號','倉庫','現貨','外部預留','鎖料前可用','鎖料件數','鎖料後餘量'],
      rows:ledger,flags:ledger.map(r=>r[2]!==r[3]||!r[9]),note:'只列實際鎖料的倉庫，標記替代料或鎖料後用盡的庫存。主料各倉先按輸入順序分配，再使用核准的替代料。未計運輸時間或費用。'})
    let recap=''
    if(terms.size){
      let total=0,unknown=0
      const costs=[...missing].map(sku=>{
        const need=stock.get(sku).shortage
        const cents=terms.get(sku)?.cents
        if(cents==null){
          unknown++
          return [sku,need,'—','—','待詢價']
        }
        const amount=need*cents
        total+=amount
        if(!Number.isSafeInteger(total)||total>4e15)throw Error('補料金額超出計算範圍')
        return [sku,need,cents/100,amount/100,'已估價']
      }).sort((a,b)=>(b[3]==='—'?Infinity:b[3])-(a[3]==='—'?Infinity:a[3]))
      recap='已知缺件補料小計 '+(total/100).toFixed(2)+'，另有 '+unknown+' 種缺料待詢價。'
      analyses.push({title:'缺料成本',headers:['料號','缺件','補料單價','補料小計','估價狀態'],rows:costs,flags:costs.map(r=>r[2]==='—'),
        note:recap+'只估算滿足原工單缺件所需的主料成本。未含運費、包裝進位、起訂量或停工損失。'})
    }
    if(recovery.length){
      recovery.sort((a,b)=>a.priority-b.priority||b.gain-a.gain)
      const actions=[]
      for(const [index,r] of recovery.entries()){
        for(const line of r.lines){
          actions.push([index+1,r.job,r.model,r.priority,r.ready,r.target,r.gain,r.units-r.target,
            r.lines.length,line.sku,line.required,line.amount===null?'待詢價':line.amount/100,
            r.cost===null?'待詢價':r.cost/100])
        }
      }
      analyses.push({title:'瓶頸補料順序',headers:['順位','工單號','機種','優先級','現可做','可恢復至','可多做','仍待排','需同補種類','主料','最少補件','本料成本','整組成本'],
        rows:actions,flags:actions.map(r=>r[8]>1||r[12]==='待詢價'),
        note:'依優先級排序，同級先列可多做台數較高者。保留各工單現有鎖料，新增補件須指定給該工單。每順位的所有瓶頸必須一起補至下一個產量限制，已計損耗。整組成本與台數按順位計一次，未計運費、交期及產能。標記需同補或缺單價者。'})
      const next=recovery[0]
      recap+=' 優先核對 '+next.job+'，補齊 '+next.lines.length+' 種瓶頸料可多做 '+next.gain+' 台。'
      const buyByPart=new Map()
      let unlocked=0,priced=0,unpriced=0
      for(const [index,r] of recovery.entries()){
        // Count each job's gain once, even if multiple leaves are co-bottlenecks.
        unlocked+=r.gain
        for(const {sku,required} of r.lines){
          const batch=buyByPart.get(sku)||{rank:index+1,required:0,orders:[],tied:0}
          batch.required+=required
          batch.orders.push(r.job+' × '+required)
          if(r.lines.length>1)batch.tied++
          buyByPart.set(sku,batch)
        }
      }
      const batchRows=Array.from(buyByPart,([sku,batch])=>{
        const price=terms.get(sku)?.cents
        if(price==null)unpriced++
        else priced+=price*batch.required
        const full=stock.get(sku).shortage
        const labels=batch.orders.slice(0,30).join('、')+(batch.orders.length>30?'…其餘請查瓶頸補料順序':'')
        return [sku,batch.rank,batch.orders.length,batch.required,price==null?'待詢價':price/100,
          price==null?'待詢價':price*batch.required/100,full,full-batch.required,batch.tied,labels]
      })
      const memo='本輪合併補料 '+batchRows.length+' 種，已知金額 '+(priced/100).toFixed(2)+'，'+unpriced+
        ' 種待詢價。全部到齊並指定分配後，可多做 '+unlocked+' 台，合計 '+(buildable+unlocked)+' / '+planned+' 台。'
      analyses.push({title:'瓶頸合併請購',headers:['主料','最早順位','工單數','本輪請購','單價','本輪金額','原缺件','本輪後仍缺','需同補工單數','指定工單與件數'],
        rows:batchRows,flags:batchRows.map(r=>r[4]==='待詢價'||r[8]>0),
        note:memo+'只彙總各單到下一個瓶頸所需的新增主料，不含仍未限制產量的缺件。保留原鎖料並按指定工單分發，勿再加上整組成本或全部缺料成本。標記同補及待詢價項目。每料最多列出 30 張工單，完整分配詳見瓶頸補料順序。'})
      recap+=' '+memo
    }
    return {
      stats: [['齊套可做', buildable + ' / ' + planned], ['受阻工單', blocked + ' / ' + orders.length],
        ['缺料種類', missing.size], ['待補台數', planned - buildable]],
      headers: ['工單號', '機種', '優先級', '計畫台數', '可做台數', '料號', '狀態', '每台用量',
        '需求件數', '現貨', '外部預留', '分配前可用', '本單鎖料', '分配後可用', '缺件', '該料可供台數',
        '展開來源', '層數', '主料鎖料', '替代料', '替代鎖料','理論用量','損耗基點','損耗備料'],
      rows, flags,
      summary: '共 ' + orders.length + ' 張工單、需求 ' + planned + ' 台。' +
        (alternates.size ? '僅主料可做 ' + buildablePrimary + ' 台。依整單需求鎖定替代料 ' +
          alternateCount + ' 件後，可做 ' + buildable + ' 台，增加 ' + (buildable - buildablePrimary) + ' 台。' :
          '未使用替代料，可做 ' + buildable + ' 台。') +
        (missing.size ? '尚缺 ' + missing.size + ' 種料，' + blocked + ' 張工單受阻。' : '全部齊套。')+recap,
      views: alternates.size ? [{
        title:'替代料鎖料明細',
        headers:['工單號', '機種', '優先級', '主料', '需求件數', '主料可用', '主料鎖料', '主料餘量',
          '替代料', '替代可用', '替代鎖料', '替代餘量', '缺件'],
        rows:picks, flags:pickFlags,
        note:'只列有替代規則的明細。標記列表示動用替代料或仍缺件。先用主料，餘量接續分給下張工單。鎖料量包含尚未齊套的需求，實際領料前請再次核准。'
      },...analyses] : analyses,
      note: (top.length ? '缺件最多的料號：' + top.join('、') + '。' : '全部工單皆已齊料。') +
        (alternates.size ? '現貨、外部預留及可用量含核准替代料，仍缺件數以主料表示。' : '') +
        '各路徑逐層相乘後加總，每張工單每料的理論用量除以良率後向上取整，未填損耗為零。依順序為整單鎖料，缺其他件也不釋出。同工單可做台數只計一次。未計半成品庫存、到貨或產線產能。'
    }
  }
}
if (typeof module !== 'undefined') module.exports = app
