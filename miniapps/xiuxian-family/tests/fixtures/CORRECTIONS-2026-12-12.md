# fixtures 基线更正说明（2026-12-12）

本文件记录 2026-12-12 按 Bunny 裁定对基线条目的更正。依据为反编译原文与生成表逐行核对。

- 第一批三条：CULT-001、CULT-005、TIME-017（当次只有 fixtures 文案与断言更正，实现代码未改）。
- 第二批两条：MARR-004、MARR-006（P1 第二批集成时按原文更正；同批 fertilityRate 与子女命名实现一并改为原文口径）。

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

## MARR-004（marriage-fertility.json，2026-12-12 第二批更正）

- 原基线 expect：「{仅全合入选; 唯一且首胎有效率222*10; 果断言用固定掷点222/223边界参考}」——「唯一」既可以读成「唯一候选」，也可以读成「唯一夫妇」，判据歧义；实现据此按「排除后候选数==1」判定。
- 原文依据：`APK分析中间产物/modules/SJHomeTufa.ts` 的 `inoculationMan`：
  `let u=a.femaleRole.objs,f=[],x=0; for(let t in u){ let e=a.findObjById("roleInfo1",t); if(e.death)continue; let l=a.findObjById("roleInfo1",e.peiou); if(!l.death&&(x+=1,!(e.child.length>=3))){…}}`
  之后 `1==x && f.length>0 && 0==f[0].child.length && (h*=10)`。
  `x+=1` 只发生在「女方存活且配偶存活」处，与后续排除链（child>=3 / 末胎胚胎 / 下代>=10 / tabId>=20 / 年龄和>300 / hou<=child）无关；`f` 才是排除后的候选表。
  故十倍窗的真实判据是「**全族存活夫妇总数 == 1**，且该候选首胎」，不是「排除后候选数 == 1」。
- 更正后：expect 改为「1==存活夫妇总数且该夫妇首胎才有效率222*10（存活夫妇>1 时即使只剩 1 个候选也不放大）」；
  实现同步改为 `fertilityCoupleCount(data) === 1 && cands.length > 0 && cands[0].child.length === 0`（`src/core/settlement.ts` 的 `fertilityRate`，并新增导出 `fertilityCoupleCount`）。
- 判别用例：`tests/unit/marriage.test.ts` 的 MARR-004c「两对存活夫妇、其中一对被排除 ⇒ 222（而非 2220）」；把 B 对女方标死后只剩 1 对，才回到 2220。突变验证：把判据改回 `cands.length===1` 该用例必红（实测 2220 vs 222）。
- 连带的既有断言更正：`tests/unit/fixtures-settlement.test.ts` 的 MARR-004 原断言 2220（5 对存活、1 对过链）按原文改为 222；这是 P0 冻结测试里唯一被改的数字，理由同上。

## MARR-006（marriage-fertility.json，2026-12-12 第二批更正）

- 原基线 expect：「名含字辈+name3否则**name1+name2**」，与原文冲突。
- 原文依据：`APK分析中间产物/modules/WTufashijian6.ts` 的 `dealBaby`：
  `let f=this.lz_name_ttt[l], g=r.xxSjNumLsitgt(0,f.length-1,2), u=(f[g[0]],f[g[1]]), _="", j=u.name2;`
  `b.shijiaInfo.zibei.length>0&&(j=b.shijiaInfo.zibei[i.tabId]+u.name3);`
  —— `xxSjNumLsitgt(...,2)` 抽两下标、逗号运算符只取后者 `u=f[g[1]]`；无字辈时 `j=u.name2`（**只用 name2**，不拼 name1）；
  有字辈时 `j=zibei[i.tabId]+u.name3`（`i` 是女方 roleInfo1_s，即母方 tabId）。姓另由 `lz_frist.form` 决定（1 随父、2 随母、3 随老祖）。
- 更正后：expect 改为「姓按 lz_frist.form 取父/母/老祖姓；名=有字辈时 zibei[母方tabId]+name3、无字辈时仅 name2（lz_name 按 sex 两次独立抽取，名取次抽行）」。
- 实现口径：产品路径在 `src/core/marriage.ts` 的 `nameChild`（两次抽取、无字辈取 name2、字辈复用 `embryonicName` 的字辈分支），不调用 `roster.rollChildName`（它只抽一次、无字辈回退 name1+name2，且按 generationCharOf(tabId-1) 取字）。
- **P0 助手保留差异**：`settlement.embryonicName` 的无字辈回退仍是 `name1+name2`，由 P0 冻结测试 `tests/unit/fixtures-settlement.test.ts`（MARR-006 段的 `expect(embryonicName([],1,{name1:"王",name2:"玄德",name3:"升"})).toBe("王玄德")`）断言；该分支在产品路径中不被使用（`marriage.nameChild` 只在有字辈时调它）。此差异显式记录，未改 P0 助手。

## 本地兜底与已知差异（非基线，2026-12-12 第二批自查补充）

以下几点**不是**基线更正，而是实现里与原文「文本面不完全等价」或「刻意不做」的地方，集中在这里披露，避免它们混进基线的「按原文更正」清单：

1. **产业名带品阶**：原文 `APK分析中间产物/modules/XXSJUncleFather.ts` 的
   `xxgtStrGradeRich(t,e){let s=xxTwoCStrgt(1),a=gtGradeCol(e)[3];return formatStr(s,a,t)}`，
   而 `XXSJSonStr.xxTwoCStrgt(1)="<color=%s>%s</color>"` —— 可见文字是**纯名称**，品阶只体现在颜色里。
   本仓没有富文本着色，纯文本面按既有约定渲染为「名称（品阶 N）」（`domain/economy.ts` 的 `estateNameText`），
   属**本地兜底**，不是原文已证实的文案。截图见 `tests/evidence/p1-batch2/14b-estate-settled.png`。
2. **开局不弹新手引导**：原文 `WKaishi1.showPage3` 设 `config.guideId=0` 并立即 `xxOpenPsj` 开引导；
   本实现 `roster.completeOpening` 置 `guideId=1000`（引导流程留 P3）。
3. **出生公告并入一个包**：原文 `SJHomehMap.openBirthBaby` 每次只展示 `cache.sons[0]` 并清空队列；
   本实现把当日全部新生儿并入同一个公告包（展示层聚合，不改任何落盘数值）。
4. **灵根/字辈缺行兜底**：`lz_body` 候选池为空回落母方 body 行、字辈缺字回落无字辈口径（原文会得到 undefined）。
5. **产业失败侧的类型判断比原文宽**：原文 `APK分析中间产物/modules/WTufashijian5.ts` 的失败分支
   （`d<=f` 的 else）按 `award{answer}_f[0]` 分三支——`9==n[0]` 暗疾、`2==n[0]` 资源（`addConst([2,n[2]])`）、
   `3==n[0]` 场所（`createNewObj2("chanyInfo", n[1]).count += n[2]`，不写生平）；三支都**不**调 `initGoldAdd`
   （原文 `b.initGoldAdd()` 只在成功分支末尾出现一次）。成功侧同理两支：`lz_estate.xxTablegt(n[1])` 取到行走产业，
   取不到则 `addConst([n[0],n[2]])`。本实现的失败分支接受 9/1/2/4/5/3、成功分支以 `award.type===3` 判产业，
   比原文宽；真表 `lz_estate_event` 77 行的 `award*_f` 只出现 9/2/3、`award*_s` 只出现 2/3，且 `lz_estate` 101-107 全覆盖，
   所以**当前无可观测分歧**，判据保持现状不改。
   同批还去掉了失败档里多调的一次 `initGoldAdd`（原文 `b.initGoldAdd()` 只在成功块末尾出现一次），
   并加了断言「失败档拿到资源/场所时 `base.goldAdd` 不变」（`tests/unit/economy.test.ts`，用真表 id 39/58 两行驱动）。
6. **失败档空文案**：真表 `lz_estate_event` 77 行里有 102 个 `answer*_f`/`answer*_s` 为 0
   （例：id 9 的 `answer1_f`/`answer2_f` 都是 0），
   原作 `WTufashijian5` 失败分支是 `let i=l[answer${t.answer}_f]; i=i.replace(/xxx/g,s)…` —— 值为数字 0 时
   `(0).replace` 是 undefined，**会抛 TypeError**，不只是「不显示句子」：失败侧的 `award*_f` 处理、
   `roleId/sendKv` 赋值都不会执行（属原文自身的缺陷路径）。成功侧 `answer*_s` 为 0 时，更早的
   `i.indexOf("zzz")` 同样会抛，结论不变。
   本实现在这种情况下显示事件包上的通用 failureText（「此事未成，些许挫折。」一类），属展示层差异，不改数值。
   同源现象：这些行的 `award*_f` 也常为 0（id 6/9 两档皆 0），即原文「失败且无奖励」时既无结算句也无奖励行。
7. **产业结算句加了前缀**：本实现的结果句是「成功：…」/「未成：…」，原文没有这个前缀（原文直接是
   `answer*_s`/`answer*_f` 模板替换后的整句）。前缀是本仓为「一眼看出成败」自加的，属自撰文案。

## 复验

- 更正后 typecheck、完整测试（含原 P0 回归）、生产构建三者均通过，数字见当次回传。
- 执行断言在 tests/unit/fixtures-settlement.test.ts：CULT-001 率 1.74 得 123；CULT-005 升至 88 且 isXl≠-1、再升 upNum=0；TIME-017 断言 120 分钟 {30,60}、5 分钟 {1,2}、1 分钟双下限 {1,1}；MARR-004 断言 5 对存活仅 1 候选时仍 222。
