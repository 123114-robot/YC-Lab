# YC Lab 版本與回退

本倉庫公開，五個工具各有自己的目錄，不包含 SupplyChain Copilot。只提交程式、說明、測試與虛構範例。真實檔案、下載的專案、追蹤封存及報告請保存在倉庫外。所有輸出均未加密。

## 取得可用版本

- main 為最新通過本機驗證的版本。
- release/v0.7 與 v0.7.0 指向匯入的原始基準。這是本次建立的首筆 Git 提交。
- stage/v0.8-* 依順序保留工程階段。中間版本可能仍需建置與驗證。正式試用請選 release 分支或版本標籤。

## 不覆蓋目前工作的回退方法

在本機倉庫執行以下指令，在旁邊建立一個獨立的舊版工作目錄。開啟該目錄的 index.html 即可試用舊版，無需改寫 main 的歷史。

~~~sh
git fetch origin --tags
git worktree add --detach ../YC-Lab-v07 v0.7.0
~~~

只需修正一項功能時可從 main 建立修復分支，用 git revert 反向套用相應提交，再重建驗證。多個工具共用 ui.js、runtime.js、style.css 及 build.cjs，請一併核對相依性。回退前另外保存新版本的資料，舊版不保證能讀取新版專案格式。
