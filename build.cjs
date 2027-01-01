const fs=require('node:fs')
const read=f=>fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'')
const write=(f,s)=>fs.writeFileSync(f,s)
const tools=[
 ['01-Reorder','Reorder Copilot','補貨與催交','Lark','lark-2','frappe/erpnext','ERPNext 整合庫存、採購和製造。本工具供採購逐項檢查交期、催交量與整箱多買量，每料號只計一批在途。','看供應商比較。運費按單一料號計，請用同幣別報價。以相同計畫期間比較到貨前缺口與總額。','#08776c'],
 ['02-Metric','Metric Detective','兩期指標差異','Databuddy','databuddy','simonw/csv-diff','csv-diff 能按鍵值比對表格。這裡先加總同組資料，再找出總額看不出的互相抵消。只適合可加總數值。','點南區長條，查看線上新增 4,000 與門市減少 4,000 如何互相抵消。兩期都要有細分欄才會顯示此功能。','#295ab0'],
 ['03-Scrub','Privacy Guard','交接記錄遮罩','OpenCrawl','opencrawl','data-privacy-stack/presidio','Presidio 支援多種辨識器和資料格式。這裡只做本機文字規則遮罩與人工覆核，可能漏判。請勿直接分享未覆核的結果。','先試用虛構資料。檢查可編輯的遮罩稿，必要時自行刪改，重新檢查後人工確認，只下載文字稿。','#864378'],
 ['04-Trace','Trace Inspector','API 流程比對','Rystic','rystic','keploy/keploy','Keploy 提供隔離測試環境。這裡只對齊兩份已匯出流程，不重送請求。匯入 HAR 前請先去除私密路徑。','點圖表查看端點的逐步記錄，切換端點彙總可看 P95、錯誤率及有效筆數。可按檔名排序插入中間批次。下載文字摘要不含路徑，CSV 仍含路徑。','#4758a9'],
 ['05-Kit','BOM Guardian','工單備料預檢','Organizely','organizely','inventree/InvenTree','InvenTree 支援庫存管理與工單分配。這裡依優先級保留整單用料，適合出庫前預檢。支援多層 BOM，以末階料號扣庫。','查看替代料鎖料明細。若仍有其他零件短缺，分配替代料未必增加可做台數。','#885211']
]
const head=title=>`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><title>${title}</title><style>${read('style.css')}
.hero small{color:var(--accent);font-weight:700;letter-spacing:.06em}#result{scroll-margin:18px}footer a{color:var(--accent)}footer{padding-bottom:30px}.actions small{overflow-wrap:anywhere;min-width:0}.home{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));gap:16px}.home .panel{border-top:4px solid var(--accent);padding:22px}.home a{color:var(--accent);font-weight:bold}.home p{font-size:1rem}.home small{color:var(--accent);font-weight:600}.home h2{font-size:1.35rem}.home a.go{display:block;background:var(--accent);color:white;padding:10px 16px;border-radius:7px;text-decoration:none;width:fit-content}.home .panel:last-child{background:#e3ebf0;border-color:#95aabb}textarea{resize:vertical}#result .scroll th button{white-space:nowrap}
</style>`
let home=head('YC Lab · 五個離線工具')+`<body><header><nav><b>YC Lab　/　獨立工具</b><span>LOCAL　·　05</span></nav></header><main><div class="hero"><small>v0.9　 /　本機工具箱</small><h1>選擇要處理的工作</h1><p>五個工具可分開使用。先試範例，再用自己的檔案。處理留在本機，重新整理會還原範例。</p></div><div class="home">`
for(const [dir,brand,label,yc,slug,repo,compare,tip,color] of tools){
 const app=require('./'+dir+'/app.js'),mode=dir.slice(3).toLowerCase(),idx=dir.slice(0,2)
 const links=`<a href="https://github.com/${repo}" target="_blank" rel="noreferrer">${repo}</a>　·　<a href="https://www.ycombinator.com/companies/${slug}" target="_blank" rel="noreferrer">YC / ${yc}</a>`
 home+=`<section class="panel" style="--accent:${color}"><small>${idx}　 /　${brand}</small><h2>${label}</h2><p>${app.subtitle}</p><a class="go" href="${dir}/index.html">開啟工具　→</a></section>`
 const help=mode==='scrub'?'JSON 模式可指定要整欄遮罩的欄位。請先用範例，修改後重新檢查。':('匯入 UTF-8 CSV 或貼上試算表內容，需包含表頭。'+(mode==='trace'?'建議以檔案匯入 HAR 或 OTLP JSON，貼上原文時執行前仍會顯示敏感資訊。':'')+'選填表可留空。置換主表時會清空選填範例。')
 const extras=mode==='metric'?['exceljs.min.js','workbook.js','dashboard.js']:mode==='trace'?['history.js']:[]
 const scripts=(mode==='scrub'?[]:['papaparse.min.js','runtime.js']).concat(dir+'/app.js',extras.map(x=>dir+'/'+x),['kit','reorder','scrub'].includes(mode)?['portable.js']:[],'ui.js')
 const html=head(brand)+`<body data-mode="${mode}" style="--accent:${color}"><header><nav><b>${brand}</b><span>YC LAB　/　${idx}　 ·　本機處理</span></nav></header><main id="main"><div class="hero"><small>${label}　 /　v0.9</small><h1 id="title"></h1><p id="desc"></p></div><div class="actions"><button id="example">還原範例</button><button id="empty">清空輸入</button><small>${help}　不自動儲存。</small></div><div class="inputs" id="inputs"></div><div class="actions" id="controls"></div><div id="error" role="alert"></div><div id="result" aria-live="polite"></div></main><footer><details><summary>試用方法與適用範圍</summary><p>${tip}</p><p>${compare}</p><p>${mode==='scrub'?'每次修改後請重新檢查。搜尋僅影響首次掃描記錄。':'點表頭排序。搜尋與勾選影響表格匯出範圍，摘要仍顯示全表數據。'}</p><p>${links}</p></details></footer>`+scripts.map(f=>'<script>\n'+read(f).replace(/<\/script/gi,'<\\/script')+'\n</script>').join('')+'</body></html>'
 write(dir+'/index.html',html)
 write(dir+'/README.md','# '+brand+' v0.9 ｜ '+label+'\n\n單獨開啟 index.html 即可使用，無需安裝或登入。'+help+'\n\n'+tip+'\n\n'+app.options.map(o=>'參數 '+o.label+'，預設 '+o.value+'。').join('\n')+'\n\n'+app.inputs.map(x=>'## '+x.label+'\n\n'+x.hint+'\n\n```\n'+x.sample+'\n```').join('\n\n')+'\n\n## GitHub 對照\n\n'+compare+' [原專案](https://github.com/'+repo+')。獨立實作，未對接 YC 公司。\n')
 app.inputs.forEach((x,i)=>write(dir+'/sample-'+(i+1)+(mode==='scrub'?'.txt':'.csv'),'\ufeff'+x.sample))
}
write('index.html',home+'<section class="panel"><small>使用前</small><h2>離線操作</h2><p>單獨複製任一工具的 index.html 即可帶走。每頁附範例、匯出功能和適用範圍。請自行保存結果。</p><p>靈感來自 YC 公開資料，未與相關公司合作或串接。</p></section></div></main></body></html>')

for(const [i,label] of ['before','after'].entries()){
 const rows=['method,path,status,time']
 for(let n=1;n<=100;n++){
  const failed=i&&n>95
  rows.push('GET,/catalog,'+(failed?503:200)+','+(failed?310:n+210*i))
 }
 write('04-Trace/perf-'+label+'.csv','\ufeff'+rows.join('\r\n'))
}
fs.appendFileSync('04-Trace/README.md','\n## 一百筆請求驗收\n\n清空後，將 perf-before.csv 載入預期流程，perf-after.csv 載入實際流程。預設門檻下 P95 為 95 → 305 毫秒，錯誤率 0% → 5%。端點彙總會同時標示兩項。\n')
fs.appendFileSync('03-Scrub/README.md','\n## JSON 覆核\n\n按載入 JSON 範例。自訂欄位以逗號分隔、忽略大小寫及底線，會套用到所有層級。命中欄位會連同整個值替換成字串，資料型別可能改變。不接受重複鍵。未命中的數字保留原文。工具只能協助篩查，請勿將確認鈕視為安全保證。\n')
fs.appendFileSync('02-Metric/README.md','\n## 細分核對\n\n範例中兩期合計 41,100，南區門市減少 4,000，線上增加 4,000。點圖表或群組名稱會限定細分來源，匯出只包含符合條件的列。完整摘要仍以全表計算。\n')
const updates={
 '01-Reorder':'含下單費與包裝、最低訂購量。預算 -1 表示不限。預算頁以期限內可完整補足的 SKU 數為目標，優先採用低總成本方案，未衡量停線成本。',
 '02-Metric':'用 metric-example.xlsx 試選前期、本期、歷史表。可信任 XLSX 限 5 MB，每表 20,000 筆、64 欄，公式請先轉值。選群組後可深入明細或下載靜態報表。趨勢圖最多 24 個觀測點，缺期不補零，列印表每表最多 1,000 列。',
 '03-Scrub':'選用 privacy-guard.vsix 可在 VS Code 安裝唯讀預覽，詳見 vscode/README.md。規則可能漏判，分享前請人工覆核。',
 '04-Trace':'先選 OTLP 範圍再匯入。可加入最多十份中間批次，依檔名自然排序。回歸只比較首尾。CLI 使用方式見 CI.md。',
 '05-Kit':'可依倉庫檢視存量。選填 sku,lossbp,price，其中 100 基點為 1%。缺價料件另外列出，請勿把已知成本視為全部採購預算。'
}
for(const [folder,note] of Object.entries(updates))fs.appendFileSync(folder+'/README.md','\n## v0.8\n\n'+note+'\n')
const newFeatures={
 '01-Reorder':'在「到貨缺口處置」找 A12。範例換供應商多花 18.80 可消除缺口。每列單獨估算，多筆改單不能重複動用餘額。',
 '02-Metric':'按「查看歷史異常覆核」或切換同名分頁，逐組對照中位數、MAD、參考上下限與查核建議。MAD 為零時僅標示超出歷史範圍的值。歷史異常與兩期變動分開標記，未校正季節性。報告可能含其他群組，對外分享前請覆核。',
 '03-Scrub':'網頁勾選 JSONL 可處理每行一個物件的日誌。最多 10,000 行、30 萬字元，仍適用 JSON 掃描限制。錯誤將阻止整批輸出。選用 VS Code 外掛維持 v0.5，只提供原有預覽功能。',
 '04-Trace':'點「試看雙端狀態衝突」，核對客戶端 200、伺服器端 503 的模擬記錄。使用真實 OTLP 時先選配對去重。雙端核對表僅涵蓋首尾兩批，沒有路徑及識別碼。CLI 選用 --kind paired --fail-pairs。詳見 CI.md。',
 '05-Kit':'在「瓶頸補料順序」找 WO-601。範例指定補 LED-G 17 件可多做 6 台。同一順位必須一起補，整組成本只計一次。試算保留鎖料，不含交期與設備限制。'
}
for(const [folder,note] of Object.entries(newFeatures))fs.appendFileSync(folder+'/README.md','\n## 新功能試用\n\n'+note+'\n')
const notes7={
 '01-Reorder':'在「共用餘額改單」依首次缺料日試算多筆調整，按序扣款。只在原採購單上改一次，不要再疊加逐筆建議。此排序不保證全局最佳。',
 '02-Metric':'按「試看七月旺季」再下載列印報告。自訂資料請勾選「啟用歷年同月比較」，歷史期間填 YYYY-MM 文字。本期可加 period 欄，須逐列填相同年月，省略則推算歷史最後月份的下個月。每組至少三個不同年度同月，未補零。主要細分取前後兩期絕對變動最大者，無法據此確定因果。',
 '03-Scrub':'在純文字遮罩稿中選取漏遮的字詞，按「遮罩全部同詞」。大小寫須相同，代號逐次分配，請檢查同名誤判。重新覆核後可下載不含原文的統計 JSON。代號數包含原有標記，不能證明已徹底去識別。',
 '04-Trace':'按「試看中途變慢後恢復」。回歸定位將各批與同一基準比較，首尾另行判定。檔名請按時間編號。CLI 和手動 GitHub Actions 範例見 CI.md，未在雲端啟用。',
 '05-Kit':'在「瓶頸合併請購」核對 LED-G 合併 28 件。分配給 WO-601 和 WO-602 各 17、11 件，保留現有鎖料。這一輪只補到下一個瓶頸。'
}
for(const [folder,note] of Object.entries(notes7))fs.appendFileSync(folder+'/README.md','\n## v0.8 操作\n\n'+note+'\n')
const notes8={
 '01-Reorder':'儲存專案會包含輸入與參數。可只存參數，或批次分析最多 20 份同工具專案，合計 30 MB。報告包含檔名。',
 '02-Metric':'展開多指標同期相關，貼入 metric,period,value。Pearson 依共同期別計算，至少三期且兩列皆有變化。追蹤標記群組時可選狀態、填備註，重算前請匯出。狀態 JSON 含群組、細分、歷史觀測與備註。週報依兩期資料按需產生，排除人工備註，不自動寄送。',
 '03-Scrub':'格式設定只保存文字、JSON 或 JSONL 選擇。選取最多 20 份檔案做批次掃描，佇列只顯示編號和掃描結果。逐一開啟覆核後才能下載，請在離開前清空原稿和佇列。',
 '04-Trace':'試看中途變慢後恢復，下載歷史檔後再匯入，將對照版本選 v03。歷史檔可保存 2 至 12 版，路徑以檔案內的代號取代。標籤請勿填個資，切換後可查看共同端點達標比例。',
 '05-Kit':'完整專案含五份輸入。可另存替代與成本規則，套用後請核對工單與庫存。批次接受最多 20 份同工具專案，檔名會出現在批次報告。'
}
for(const [folder,note] of Object.entries(notes8))fs.appendFileSync(folder+'/README.md','\n## v0.8 使用方式\n\n'+note+'\n')
