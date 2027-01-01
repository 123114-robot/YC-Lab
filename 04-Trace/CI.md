# API 流程比對 v0.8 ｜ CI 與 OTLP 操作

在本資料夾使用 Node.js 24 執行，不需要 npm 安裝、連接追蹤伺服器或啟動網頁。保留 app.js、cli.cjs、runtime.js 和 papaparse.min.js，後兩者亦可位於上一層 YC-Lab 根目錄。

## 五分鐘內核對

```sh
node cli.cjs otlp-before.json otlp-before.json --kind client
node cli.cjs otlp-before.json otlp-after.json --kind client --fail-on none
node cli.cjs otlp-before.json otlp-after.json --kind client
```

第一條應回傳 0。第二條只列差異，回傳 0。第三條應回傳 1，合成案例的一次 POST 從 201 改為 503，耗時從 20.000001 ms 增至 220.000001 ms，達到兩種門檻，同一端點只算一次。若只看伺服器，改用 --kind server。

## CI 設定

下列是已取出程式碼、準備好 Node 24 並產生兩份測試輸出後的單一步驟範例。實際工作流程需調整目錄及檔名。未建立任何遠端排程。

```yaml
- name: Check API regression
  working-directory: 04-Trace
  run: node cli.cjs baseline.json current.json --kind client --p95-ms 200 --error-points 5 --fail-on gates
```

- 輸入為 UTF-8 CSV、HAR 或 OTLP JSON，兩份格式可不同。每份最多 5 MiB、1,200 個 HTTP 步驟。
- --slow-ms 200 是單步耗時增加門檻。--p95-ms 200 與 --error-points 5 分別是端點 P95 增加毫秒數、錯誤率上升百分點。均為正整數，達門檻即計入。
- --fail-on all 是預設。任何步驟差異或端點回歸回傳 1。--fail-on gates 只在可比較端點的 P95 或錯誤率達門檻時回傳 1，新增或消失的端點本身不會攔截。--fail-on none 僅報告。輸入、相依檔案或參數錯誤一律回傳 2。其餘回傳 0。
- --normalize-ids 合併路徑中的數字和 UUID 片段。只有確認它們代表同類資源時才啟用。
- 標準輸出是一行 JSON。failed 對應本次是否失敗，regression 表示是否有任何差異，可能含改善或順序變化。counts 含統計，summary 為中文摘要。錯誤時 error 指示 usage、dependencies、expected、actual 或 comparison。命令列報告不列檔名、完整路徑、標頭或請求本文。原始資料可能含敏感資訊，請勿提交或分享原始紀錄。
- 小樣本仍會套用門檻。計時缺失只檢查錯誤率。建議先使用 none 檢查資料品質，確認每個端點測試量足夠再開啟攔截。

## OTLP JSON 細節

讀取 resourceSpans → scopeSpans → spans，依 startTimeUnixNano 排序，相同時間保留檔案順序。只取 HTTP 客戶端（kind 3）與伺服器端（kind 2），亦接受 SPAN_KIND_CLIENT、SPAN_KIND_SERVER。--kind client、--kind server 用於選擇單側，預設 both。雙側可能重複計入同一次呼叫，多條 trace 也會合併，請在匯入前分流。

方法依序取 http.request.method、http.method。路徑依序取 http.route、url.path、http.target、url.full、http.url，優先使用路由範本，去除查詢、片段及主機。狀態依序取 http.response.status_code、http.status_code。無 HTTP 回應且 span 標為 ERROR 時以 0 計，其他無狀態情形會報錯。路徑仍可能含個資，瀏覽器檢視或 CSV 匯出前請覆核。

起迄奈秒請使用十進位字串。整數相減後才換算毫秒，保留六位小數。舊版 JSON 剖析器可能無法提供未取整的原始數值，此時拒收不安全的數值時間戳。只支援單一 JSON 物件，未支援二進位 Protobuf、壓縮封包或逐行 JSON。

參考 [OTLP JSON](https://opentelemetry.io/docs/specs/otlp/)、[HTTP spans](https://opentelemetry.io/docs/specs/semconv/http/http-spans/) 與 [trace.proto](https://github.com/open-telemetry/opentelemetry-proto/blob/main/opentelemetry/proto/trace/v1/trace.proto)。
## 配對去重

預設 both 保留兩端。指定 --kind paired，僅當同一有效非零 traceId 中 Client 的 spanId 對上 Server 的 parentSpanId，兩側唯一且 HTTP 方法一致，才保留 Client 並略過該 Server。缺識別碼或配對不明時兩端皆保留。主流程使用客戶端狀態，另外輸出雙端核對。1,200 筆限制在去重前套用。

### 雙端核對與 CI

瀏覽器以配對模式匯入後，保留去重序號、OTLP 側別和配對的伺服器狀態，移除 traceId、spanId、parentSpanId。雙端核對表不含請求路徑。HTTP 狀態 0、4xx 和 5xx 均算失敗。兩端分別是 400、503 時計為狀態碼不同，兩端皆失敗，故不計為單側失敗。

命令列 JSON 的 pairAudit.expected 與 pairAudit.actual 分別列出配對組數 matched、未配對筆數 unpaired（clientOnly、serverOnly）、狀態不同組數 statusMismatches、僅一側失敗組數 errorDifferences，以及配對內客戶端和伺服器各自的失敗組數 clientErrors、serverErrors。沒有配對資料的那份輸入為 null。

```sh
node cli.cjs otlp-before.json otlp-before.json --kind paired --fail-pairs
```

上例兩次輸入一致，但範例未附配對識別碼，所以三筆皆未配對，預期回傳 1。--fail-pairs 會額外要求實際輸入為 OTLP JSON，實際資料中任一筆未配對或任一組狀態碼不同就會令 failed 為 true，regression 仍只表示跨檔差異。此選項需搭配 --kind paired，不可搭配 --fail-on none。資料採樣不完整時建議先省略這項額外門檻。

## v0.7 多批次定位

網頁的「歷次趨勢」保留各批原始統計。加入中間檔後可開啟「回歸定位」，每一批都與同一預期批次比較，依檔名自然排序尋找首次達門檻的批次，並分別找出 P95 與錯誤率最大增幅。沒有請求或計時不會補零。檔名和路徑可能含個資，只在本機表格與匯出檔顯示。命令列仍比對兩份檔案。

內建案例每批 100 個 GET /catalog，P95 依序為 95、110、345、95 毫秒，錯誤率為 0%、0%、8%、0%。預設門檻下，第二個中間批次出現兩種回歸，末批已回到基準。這只是合成資料，請依實際環境重測。可用 node test-history.cjs 驗證本機演算法。

## 手動執行 GitHub Actions 的範例

trace-ci.yml.example 是未啟用的示例。假設儲存庫根目錄下有完整 04-Trace 目錄，runtime.js 和 papaparse.min.js 位於根目錄或 04-Trace 內。審查後可將示例複製至 .github/workflows/trace-ci.yml，在可信任的分支手動執行。範例不接受外部輸入、不使用密鑰、不上傳工件，僅授予原始碼讀取權限。GitHub Actions 和取出原始碼需網路，後續執行器利用預裝 Node 與本地合成資料離線比對。

第一條比較相同檔案，必須回傳 0。第二條刻意比較回歸案例，必須回傳 1。範例因此驗證攔截機制，不是正式發版門檻。正式應只執行待檢測的比對命令，直接採用退出碼，不應把 1 當作成功。

## v0.8 本機代號化歷史檔

網頁執行比對後，確認每個版本只使用非敏感的版本號，按「下載代號化歷史檔」。JSON 包含 2–12 個版本和比較門檻，大小上限 2 MiB。原始路徑會替換為本檔專用的端點代號，原始檔名、查詢、標頭、追蹤識別碼及正文不會自動寫入。自訂版本標籤、方法、請求順序、耗時和狀態仍會保留，這不是保密或加密容器。請妥善保管。

在另一台電腦開啟同版網頁，使用「匯入本機歷史檔」載入，選較早的基準和較晚的對照，再按「比較所選版本」。中間版本會一併顯示。各批次回歸統計只計入基準和該批都有請求的端點；缺少耗時時仍會用錯誤率比較。若匯出前曾啟用動態識別碼合併，無法從歷史檔還原不同資源。代號在每次匯出時重新編排，不能拿不同歷史檔的同名代號直接比對。

傳統命令列模式仍比對兩份 CSV、HAR 或 OTLP JSON。歷史檔請使用下節的 --history 模式。


## v0.9 持續與恢復

加入中間批次或匯入至少三個版本後，按「查看持續與恢復」。首批為固定基準。只有同端點的同一指標連續兩批以上達門檻且持續至末批，才判為持續回歸。不同指標交替達門檻不會互相延長。任一指標沒有資料就中斷該指標的連續批數，缺計時時仍能偵測錯誤率。兩項都可比較且未達門檻時確認恢復。表中列出最近一次異常之後首個確認恢復的版本，可匯出 CSV。

```sh
node cli.cjs --history trace-history.json
node cli.cjs --history trace-history.json --fail-on latest
node cli.cjs --history trace-history.json --fail-on none
```

歷史模式需要 history.js。沿用同一份 v0.8 代號化 JSON 歷史檔中的版本順序與門檻。預設 persistent 在至少一個端點持續回歸時回傳 1。latest 在末批任一指標達門檻時回傳 1。none 僅統計。輸入無效或檔案超過 2 MiB 回傳 2。輸出只含彙總，不含路徑、檔案或版本標籤。此處僅檢查 P95 及錯誤率，不檢查順序、配對與額外寫入。

只有兩個版本時 insufficientRuns 為 true，無法證明持續回歸，可改用 latest。資料不足或小樣本不會自行攔截，請另檢查 counts.unknown、counts.missingTimings 與實際樣本數。若基準或末批缺資料，沒有最新異常訊號不代表已恢復。

