# fixtures 基线更正说明（2026-12-12）

本文件记录 2026-12-12 按 Bunny 裁定对三条基线条目的更正。依据为反编译原文与生成表逐行核对；除下述三条外，其余 67 条非 pending 基线、11 个 pending（PD-001…PD-011）与生成表（81 表 / 17,693 行）一律未动，实现代码未改。

## CULT-001（cultivation.json）

- 原基线：加成率 3.54（body10、vein200），expDay=floor(45*4.54)=204。
- 原文依据：APK分析中间产物/modules/XXSJUnclelFun.ts 的 XXSJDog.changeRoleExpGet，逐项 add/100 累加后一次 floor；生成表 lz_body 的 add 仅 0/20/40/80…（无 10）、lz_vein 无 add=200 行（src/data/generated/tables/lz_body.json、lz_vein.json 已核），原率 3.54 不可达。
- 更正后：body 取真实行 id2 add=20、vein 取真实行 id2 add=10，其余不变（peak30101lv1=100、liandan.xlAdd20、gas id1=10、lingwen id2=4、wbch k1 expadd10），率=1.00+0.20+0.20+0.10+0.10+0.04+0.10=1.74，expDay=floor(45*2.74)=123。基础 45 = gongfaAdd.exp12 + flair id33.exp33。

## CULT-005（cultivation.json）

- 原基线：jinjie88 且 isXl=-1，后续跳过发修与扣费。
- 原文依据：APK分析中间产物/modules/XXSJUnclelFun.ts 的 upJingjie 判定 a.id==lz_realm.values.length 才置 isXl=-1；APK分析中间产物/modules/XXSJAuntTable.ts 的 stTableObjectsst 以 Object.keys 建 values 且含 k0，lz_realm 为 k0–k88 共 89 行（APK分析中间产物/modules/lz_realm.ts、生成表 89 行已核），values.length=89。升至 88 时 88≠89，判定永假，不置 isXl=-1；无下一行循环退出，不升 89 级。
- 更正后：jinjie88，isXl 保持原值不置 -1，再次 upJingjie 的 upNum=0。given 中 k88.exp 订正为 563400000。

## TIME-017（time.json）

- 原基线 not_expect：5 分钟两项各下限 1。
- 原文依据：APK分析中间产物/modules/WLixian.ts 的 shouWLixian：i=floor(时间毫秒/1000/60)；神源=floor(i/60*15) 钳 60 且 0 时置 1；金币=floor(i/60*30) 钳 120 且 0 时置 1。5 分钟神源=1、金币=2；下限 1 仅 floor=0 时生效（1 分钟双下限 1）。
- 更正后：not_expect 改为 5 分钟神源 1、金币 2；expect 主公式（120 分钟神源 30、金币 60、普通 1x）不变。

## 复验

- 更正后 typecheck、完整测试（含原 P0 回归）、生产构建三者均通过，数字见当次回传。
- 执行断言在 tests/unit/fixtures-settlement.test.ts：CULT-001 率 1.74 得 123；CULT-005 升至 88 且 isXl≠-1、再升 upNum=0；TIME-017 断言 120 分钟 {30,60}、5 分钟 {1,2}、1 分钟双下限 {1,1}。
