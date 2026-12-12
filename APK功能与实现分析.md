# 《修仙世家模拟器》APK 功能与实现分析报告（单机复刻基线）

> 分析对象：工作区内 APK 只读静态拆解。目标：为单机完整复刻提供功能清单、页面导航、核心业务规则、数据模型与存档依据。
> 范围声明：只做本地业务与技术拆解。未分析网络层、接口协议或在线服务；未连接原服务器；未做账号/登录/支付/广告接入；未绕过任何加固或安全控制。原 APK 未修改（见 §1 哈希复核）。
> 证据分级：【证实】=代码原文/文件直接可见可复核，有明确模块与字段出处；【线索】=仅类名/字符串/表结构出现，未读到完整实现或未接线；【推断】=多条证实事实的合理综合，存在其他解释；【未知】=本轮未查或静态分析不能证明（含实际运行表现）。
> 引用口径：`模块名` 指 `assets/assets/main/index.js` 内各 TS 源模块名（以 `.ts` 文件名为准）（已拆分至 `APK分析中间产物/modules/` 供复核）；`lz_*` 指内嵌数据表模块。报告不复制原包素材与代码正文，只记录规则、字段与数值结论。

## 1. APK 身份核对（只读，未修改）

| 项 | 值 | 证据 |
|---|---|---|
| 实际文件名 | `修仙世家模拟器_V1.0.7-c08c0a6bd018.apk` | 工作区 `find` 唯一 APK【证实】 |
| 文件大小 | 113,496,363 字节（约 108.2 MiB） | `stat`【证实】 |
| SHA-256 | `30f9c2c5c8136cf9bfaaa5c239c23deb57a9108aebd4803450442d1e783c8fba` | 开局与落报告前两次复算一致【证实】 |
| 包名 | `com.sky.xxsj.sjt` | AndroidManifest 解析【证实】 |
| 应用名 / 版本 | 修仙世家模拟器 / `versionName=1.0.7`，`versionCode=8` | AndroidManifest、`XXSJConfigf.peihao="1.0.7"`【证实】 |
| SDK 版本 | minSdk=26、targetSdk=28 | AndroidManifest【证实】 |
| 启动入口 | `com.kuoyou.clsdk.SplashActivity`（渠道壳）→ `com.cocos.game.AppActivity`（游戏本体） | Manifest intent-filter【证实】 |
| 包体规模 | 3105 条目；11 个 DEX；`lib/arm64-v8a/` 共 31 个 `.so`（仅 arm64，无 32 位） | zip 清单【证实】 |

原文件修改时间在分析前后不变（2026-12-12 17:50:49），哈希两次一致【证实】。本报告未在工作区创建任何游戏实现代码、未建 Git、未发布。

## 2. 一句话结论（给复刻定性）

这是一款 **Cocos Creator 3.6.3** 的家族放置养成游戏，全部玩法规则在前端 JS（`assets/assets/main/index.js`，约 2.89 MB，316 个 TS 模块编译产物）。核心循环证实为：按天自动推进时间 → 每月结算成员修为与升境、宗门灵石收支 → 分配成员到修炼（装功法/入仙峰）与产业岗位 → 随机事件（含婚育）弹窗改变数值与人数 → 用图腾经验升图腾等级解锁功法池、用声势升家族评价、用推演点/神源/黑曜宝玉强化各子系统。本地可完整复刻的部分占绝大多数；钻石（仙晶）发放、广告双倍、邮件/公告下发、渠道登录等条目依赖原服务端与广告 SDK，单机需本地模拟（见 §9）。

特别纠正两处易误读点（均有原文证据）：

1. **单机时间不会“离线逐日模拟”**：后台回来超过 60 秒且满足条件时，只按真实分钟一次性补发神源/金币（有封顶），不是把离线期间的每一天 tick 重演（§6.1）。
2. **没有“战力 power”字段在参与结算**：`power` 全库仅出现在排序比较函数，无赋值点；战斗在本地完整结算，排序/展示用的“强度”实际是四维和或含大阵加成的四维和（§7.1）。

## 3. 引擎与技术栈（证实为主）

| 项 | 结论 | 证据位置 |
|---|---|---|
| 引擎 | Cocos Creator **3.6.3**，`engine.platform=android`，`debug=false` | `assets/src/settings.json` 的 `CocosEngine`/`engine`【证实】 |
| 原生引擎库 | `lib/arm64-v8a/libcocos.so`，未压缩大小 203,276,288 字节，独占包体大头 | zip 清单【证实】 |
| 入口与加载 | `assets/main.js` 以 SystemJS（`src/system.bundle.js`）+ import-map（仅 `cc → src/cocos-js/cc.js`）加载 `src/application.js`，再经 `jsb-adapter/engine-adapter.js` 进原生；`scripting.scriptPackages=["../chunks/bundle.js"]` | `assets/main.js`、`assets/src/import-map.json`、`settings.json:scripting`【证实】 |
| 启动场景 | `db://assets/scenes/XXSJFamily.scene`（配置中以 uuid 索引 3 指向） | `settings.json:launch`、`assets/assets/main/cc.config.json:scenes`【证实】 |
| 画面 | 设计分辨率 750×1334，`exactFitScreen=true`，`screen.designResolution.policy=4`；运行时 `XXSJFamily.onLoad` 将 ground/ui/window/popup 四层宽固定 750、高按可见高度拉伸（Android 平板判定命中时改 `SHOW_ALL`） | `settings.json:screen`、`XXSJFamily.onLoad`【证实】；policy=4 对应 FIXED_WIDTH 为【推断】 |
| 包结构 | `projectBundles=[internal, resources, main]`，`preloadBundles=[resources, main]`；`remoteBundles=[]`、`server=""`、subpackages 空、bundleVers 空 → **无远程/热更新 bundle 的静态证据** | `settings.json:assets`【证实】 |
| 脚本加密 | `cc.config.json: encrypted=false`；另有两件 620/624 字节 `.jsc`（internal 与 resources 各一）为引擎脚本缓存入口桩【推断】，主业务 `main/index.js` 为明文压缩 JS 可直读 | zip 清单 + cc.config【证实】文件存在与大小；性质【推断】 |
| DEX 边界 | 11 个 DEX 未做反编译；“游戏规则逻辑在 JS、DEX 主要是渠道/广告 SDK 的 Java 层”只能标【推断】，SDK 在 DEX 的桥接面标【未知】 | 设置与模块结构【推断】 |

其余 30 个 `.so` 全部为第三方 SDK（ailable 客户端侧噪音，单机复刻应整体去除）：穿山甲/字节系 7 个（`libPglbizssdk_ml.so` 等，含 pangle/tt 标记名）、TapTap `libtapsdkcore.so`、友盟 `libumeng-spy.so`、Bugly/崩溃类 2 个、4399 `libm4399OperateSDKNative.so`、人脸活体类 4 个、安全/加密类约 6 个（归属仅凭标记名，未确证【未知】），其余为图像/音视频处理类。快手、百度、腾讯广点通、AnyThink 在 `.so` 文件名层面无标记【证实】（按名匹配缺席），其在场证据在 Activity 与 assets（如 `bdxadsdk.jar`、`gdt_plugin`、`ksad_idc.json`）。Manifest 共 146 个 Activity、16 Service、5 Receiver、21 Provider、27 项权限；游戏本体仅 Splash（渠道壳）+ AppActivity + CocosEditBox 共 3 个，其余约 98% 为广告/渠道/人脸核验等 SDK 桩 Activity【证实】（包名前缀计数）。

## 4. 代码组织（复刻时的模块蓝图）

316 个模块（315 个 ccclass + 无类模块 `main`），按前缀分类【证实】：

| 类别 | 数量 | 作用 | 代表类 |
|---|---|---|---|
| 框架 `XXSJ*` | 35 | 全局状态、窗口调度、消息、UI 基类、计时、工具函数 | `XXSJMotherm`（单例状态总仓）、`XXSJFatherf`（xxsj_grandpa 窗口调度）、`XXSJSMsgend`（xxsj_msg 路由）、`XXSJUnclelFun/XXSJDog`（xxsj_uncle/dog 核心逻辑）、`XXSJAuntTable`（xxsj_aunt 表注册）、`XXSJTimefh/TimefhF`（计时） |
| 数据表 `lz_*` | 81 | 全部数值/内容表内嵌在 JS 对象字面量中 | `lz_realm`、`lz_flair`、`lz_open` 等（见 §8） |
| 界面窗 `W*`（非事件） | 95 | 各功能窗口与子窗/Tips | `WChanye`、`WGongfa`、`WJiazututen` 等 |
| 事件弹窗 `WTufashijian*` | 88 | 随机事件与定时事件的对话/结算窗 | 编号 1–84 + `6a`/`15a` + `Tips1/Tips2` |
| 主界面族 `SJHome*` | 5 | 主界面、家谱地图、突发事件概率链 | `SJHomeh`、`SJHomehMap`、`SJHomeTufa` |
| 其它 | 11 | 头像预制、列表组件、启动壳、调试件、敏感词库 | `Pren`、`CurListView`、`PNWLoginl`、`DebugTool`、`cyz_sword`、`spCon` |

分层与别名约定（全游戏统一）【证实】：

- **状态单例** `XXSJMotherm`（别名 `xxsj_mother`，同时挂 `window.xxsj_mother`）：43 个持久化分表（§5）+ 运行时缓存 `cache`；所有玩法代码直接读写其静态字段，无独立数据层。
- **窗口调度** `XXSJFatherf`（别名 `xxsj_grandpa`）：`xxOpenGsj/Usj/Wsj/Psj` 按类名懒加载 `prefab/<m_name>`、建节点、依次回调 `parentload→load→parentInit→init`；同窗 2 秒防重开；`budaFang` 名单内窗不开（`PShowstr/PNWLoginl/XXSJTimefh/SJHomeh/WYingdao`，其中 PShowstr 无模块【线索】）。
- **消息路由** `XXSJSMsgend`（xxsj_msg）→ `XXSJBoxMsgbm` 按窗口名投递到组件 `receive(code, …)`；常用码：202/206 提示窗、203/204 货币变化/不足、210 图腾刷新、211/212 飞奖励（`WFly`）、1101 突发开始、1102 突发弹窗、1103–1108 产业/孕育/狩猎/新生、1109 新生儿处理、1120 成员刷新、2001 跑马灯、2002 地图重排、2003/2004 移动/成婚、2015 引导触发、2017 新功能开放、2018 加速刷新、2100 暂停/继续开关、2200 时间参数刷新。
- **UI 基类** `XXSJFatherf` 本体兼任节点查找缓存（`xxNodegt/xxLabelgt/…`）、头像拼装（`showPren`：按 `buwei` 1–10 部位 × `stage` 取 `lz_img` 贴图）、四层画布与定时器帮手。自定义组件族在 `XXSJFamilyCom`（`XXSJButtonn/Labeltxtl/Spriterps` 等）。
- **逻辑别名**：`XXSJUnclelFun`（核心玩法静态函数）、`XXSJDog`（同文件第二类，负责属性灌注与升境结算，被时间系统以 `h.` 调用）、字符串模板全部在 `XXSJSonStr`（xxsj_son），含货币名、品阶色、富文本模板、生平模板与语音名映射。

## 5. 存档与数据模型

### 5.1 存档格式、位置、序列化（证实）

- **存储通道唯一为 `cc.sys.localStorage`**（引擎本地存储，底层原生映射【未知】）：全模块组检索 `sqlite/SharedPreferences/writeFile/download/fetch/jsb.fileUtils` 均为 0 命中；`localStorage` 共 21 处、5 个文件（主体在 `XXSJMotherm`）。游戏数据不存在数据库或文件存档【证实】（限本轮检索的 316 个 JS 模块；DEX 内 SDK 存储不在范围）。
- **按分表分键落盘**：静态字段 `gameKey="xxsj_"`，43 个键 = `gameKey + 分表名`，逐字为【证实】：`sysId, config, base, youjian, epcmEven, maJianli, yjIds, yindao, shijiaInfo, baowuInfo, femaleRole, bloodFamily, embryonicRole, daiBelong, huodong, lilianInfo, zudiInfo, kfInfo, jzttInfo, roleInfo1, roleInfo2, roleInfo3, sortType, chanyInfo, dsInfo1, dsInfo2, dsInfo3, pmdInfo, cjInfo, liandan, zhifu, teXing, infoOt, roleInfo4, roleInfo5, dazhenInfo, wubiInfo, xFInfo, gfInfo, lingjiang, qiandaoInfo, diMaiInfo, tjshenwuInfo`。格式为整表 `JSON.stringify` 的单个字符串。
- **`load()`**：先用默认对象快照建 `backs` 并置 `update[k]=1`、`server[k]={}`（空占位，全模块未见写入网络逻辑【证实】）；再读 localStorage（非空且非 `"undefined"` 才覆盖）；最后 `addNewData()` 补字段默认值（老存档兼容：`roleInfo3.gongfaAdd`、`base.liesou`、`llid` 等）。
- **`saveData()`（脏检查增量写，非全量）**：逐键字符串化后与 `jsonstr` 缓存比对，不等才更新缓存、`update[k]+=1` 并写回该键；恒返回 false。注册点：`XXSJFamily.onLoad` 在渠道号回调后 `xxScheduleTimeListPa(mother.saveData)`，由 `XXSJFatherf.xxpaShowView` 每 **0.3 秒**轮询（返回 false 永驻队列）【证实】。即：变化分表最迟约 0.3 秒落盘，强退可能丢失最近改动【推断】（静态可证写入节奏，丢失窗口未实测）。
- **`clsData()`（新建/清档）**：逐键 `setItem(key,"")`（写空串，非删键）→ 用 `backs` 快照还原默认对象。重置入口藏在设置子页 `WShezhi3`：输入口令 `XXSJMNQ` 后清四层画布子节点并 `game.restart()` 重走开局【证实】（口令值在此仅作机制说明，复刻单机应自设重置确认，不要照搬口令）。
- **ID 策略**：`sysId` 为全类单计数器（跨所有表共用，且其本身持久化在 `sysId` 分表）；`createNewObj(type, tabId)` 以模板深拷贝建行并自增 id，`tabId` 为调用方传入的“世代”；`createNewObj2(type, 指定id)` 幂等补建（产业/峰/功法/道具初始化用）；`deleteObjById` 直接删表项【证实】。
- **额外本地键**（非分表）：`XXSJSID/XXSJAUID`（设备标识）、`XXSJGBQUEDING`（跳过渠道确认标记）【证实】。

### 5.2 核心默认结构（XXSJMotherm，决定新存档字段全集）

- 资源：`base={gold:1000, diamond:100, tuiyan:0, shenyuan:0, playCount:0, timeCount:0, roleCount:0, fatimeCount:0, openIcon:[], year:1, month:1, day:1, sec:1, stopGame:true, duishouAdd:0, goldAdd:0, atkSpeed:1, duisNum:0, liesou:0, gmPack:0, PackKey:0}`【证实】。`config={uid:"", guideId:0, loginCount:1, isOpenMusic:1, isOpenEffect:1, isOpenEffectEmot:1, firstTime/outTime, onlineTime:0, qudao:99, …}`；引导完成标记为 `guideId>=1000`【证实】。
- 成员三表（同 id 关联，`insertRoleInfo(tabId, fields)` 一次建三行）【证实】：
  - `roleInfo1`（身份/成长）：`{id, tabId(世代), xing, ming, sex, age, anji(暗疾), zhuyan(驻颜), peiou(配偶id), child[], parent1, parent2, death, tianz(天资), body(灵根id), peak(仙峰占用), stamp(印记id), jinjie(境界id), exp(当前修为), flairId(天资档id), liandan/zhifu/lianqi(三职业品阶，0=未入), stage(年龄段形态), buwei{}(10 部位编号), gongfaPos[-1×6](六功法槽), embryonic(胚胎标记), hou(子嗣预算), llid}`。
  - `roleInfo2`（战斗面板）：`{att, hp, def, speed, bj_rate, bj_value, xx_rate, xx_value, ft_rate, ft_value, mm_rate, mm_value, pf_rate}`，全部由境界表基线 + 功法/宝物/丹符等加成累加（无独立养成入口）。
  - `roleInfo3`（修炼与装备状态）：`{baowu{type→宝物id}, gongfa[](已装功法id), gongfaAdd{}(功法暂存加成), exphd/expDay(预期月修为), lsUse(月耗灵石), isXl(1修炼/0停修/-1满级), gasId/ gatherId/dougieId/dongtianId, danX/danW/danG(结丹三子项), wbch/wbjf(武比称号/积分)}`。
  - 派生表：`roleInfo4.roleSp`（生平字符串，见下）、`roleInfo5.roleBGX`（年度快照 `{gf:[…], bw:{槽位→宝物id}}`）【证实】。
- 家族与系统分表【证实】：图腾 `jzttInfo={id:0, lv:1, exp:0, qwTime:0(奇物祭冷却), swTime:0(牲祭冷却)}`；评价 `shijiaInfo={jzId, firstId, zibei:[], titId:1, impetus:0, sfbl:100}`；产业 `chanyInfo={rolelock:[], objs}`（行 `{id,count,lock[6],add}`）；仙峰占用 `xFInfo`（行 `{id,lv,num[]}`）；功法 `gfInfo`（行 `{id,lv,num[]}`）；宝物库存 `baowuInfo`（行 `{id,num,roleid[]}`）；道具库存 `kfInfo`（行 `{id,num}`）；三职业池 `liandan={danNum,danli,pos[],xlAdd,attAdd,defAdd,hpAdd,spAdd}`、`zhifu={fuli,pos[],attDes,defDes,hpDes,spDes}`；大阵 `dazhenInfo={lvArr[4],addArr[4],num(黑曜宝玉)}`；地脉 `diMaiInfo={id:1,lwid:0}`；天降神物 `tjshenwuInfo`（`objs` + 序号字段 `[1][2][3]`）；血脉/女性/胚胎索引 `bloodFamily/femaleRole={objs}`、`embryonicRole={objs}`（行 `{id,day:300}`）、`daiBelong={objs:{1..20 代:成员id[]}}`；对手家族三表 `dsInfo1/2/3`（行 `{id,state,qb,tcz,cs,tl,role[]}`）；历练 `lilianInfo`（行 `{id,pos[3],days,finish}`）；祖地 `zudiInfo={state,arr}`；武比 `wubiInfo={rank,role,wubirole[[a,b]×≤3]}`；邮件 `youjian={arr1,arr2}` + `yjIds`；成就 `cjInfo={lockCj,timeCj,stateCj,zhibo[]}`；签到 `qiandaoInfo={dayy:1, award[8], award2[8]}`；活动 `huodong={info,infoRed}`；灵石月账播报 `pmdInfo={jjInfo[],lsZc,lsAdd,lsCZc,lsCAdd}`；奖励弹窗计数 `lingjiang={award:100,now:0}`；信息其它 `infoOt={zyArr(驻颜队列), qTime(加速剩余毫秒)}`；引导 `yindao={yindaoArr[],yindao2..6}`；特性宝箱 `teXing`（乾坤宝箱状态机）；激励事件状态 `epcmEven={state[7],ecpm100/200/300}`；排序偏好 `sortType`。
- 运行时缓存 `cache` 不落盘【证实】：含 `timeStop/yindaoStop` 暂停、红点聚合、`sons[]` 待出世新生儿、`isTufa/isXgn` 弹窗忙标记、`cjType[4]` 成就待检类型、`tufaCheck` 调试强制事件表、`chanyeType/yindaoBtn` 引导上下文。

### 5.3 生平与年度快照

- **生平 `roleSp`**：成员级字符串，追加格式 `|sp{类型}-{年龄}-{参数…}`；`getRoleSpInfo` 按类型用 `XXSJSonStr.shengpingInfo` 的 **sp1–sp21 共 21 条模板**格式化（境界提升/历练得宝/修炼功法/购置产业/获赠/入职/收服/剿灭/成婚/为人父母/觉醒印记/入职制符炼器/入峰修炼/切磋首胜/药浴/结丹/采气/凝元/道基/洞天）【证实】；sp10/sp15 有去重守卫；长度无上限（单机注意体积）【推断】。
- **年度快照 `roleBGX`**：每年刷新时对比成员当年功法集与宝物槽位，新增项拼成 sp3/sp5 事件入生平并更新快照【证实】。

### 5.4 数据表嵌入形态与解析（复刻转换依据）

- 81 张 `lz_*` 表共 **17,693 行**【证实】（`tables_summary.json` 复核）。形态为 JS 对象字面量 `k{id}: {行字段}`，经 `XXSJAuntTable` 建索引：生成 `.values` 数组、`.keys`、`.length`、`.objs`，并挂 `xxTablegt(id, idx?)`（无 idx 按 `k{id}` 直查，有 idx 取分组数组第 idx 项）；分组索引按表而定（如 `lz_bao` 按 step→pin、`lz_child` 按 type、`lz_gong_up` 按 gong_id、`lz_enmity_member` 按 clan_id）【证实】。
- **`xxNeedTable`**：字符串按 `|` 切分逐项 `parseInt` 成数组（保留字符串模式则原样切分），建表时把 `need/award/use_award/award1_s…` 等字段原地解析。全部消耗/奖励字段因此统一为 **`[类型, 数量, 类型, 数量, …]` 对表**，类型枚举【证实】：`0 免费 / 1 灵石 gold / 2 仙晶 diamond / 3 推演点 tuiyan / 4 神源 shenyuan / 5 黑曜宝玉 dazhenInfo.num`（货币名另见 `XXSJSonStr.xxGoldStrgt`：`["",灵石,仙晶,推演点,神源,黑曜宝玉]`）。其中仙晶的增减经 `XXSJHttptth.contGoldAdd` 委托（本地不直接改数值）——单机复刻一律改为本地模拟数值（见 §9）；其余四种为纯本地加减。
- `lz_*` 中未被 `xxNeedTable` 处理的字段（数值、区间 `rate1/rate2`、概率 `ratio` 等）保持原类型，复刻时按表头逐表转换即可【证实】。

## 6. 页面导航与功能清单

### 6.1 启动与主界面骨架（证实）

`XXSJFamily.onLoad`（场景 `XXSJFamily.scene` 根组件）设四层尺寸 → `xxOpenPsj(PNWLoginl)` 启动壳；头像预加载计数达 634 且计时层/主界面层就绪后，`PNWLoginl.paotiao` 开 **ground 层 `XXSJTimefh`**（常驻计时组件，负责时间推进、每日检查、离线结算监听、提示窗）与 **ui 层 `SJHomeh`**（主界面）；新档（`guideId<1000`）额外在 window 层开 `WKaishi1` 开局三页窗【证实】。四层职责【证实】：ground=仅计时件，ui=仅主界面，window=全部业务窗与事件弹窗（约 305 处打开调用），popup=启动壳/提示/引导/公告（约 17 处）。

主界面 `SJHomeh`（继承 `SJHomehMap` 家谱地图 + `SJHomehF` 红点父类）结构：顶部资源条（仙晶/灵石、图腾评价入口、签到/设置/成就/邮件/排名、帮助、加速状态）、中部可缩放拖动家谱地图（对象为 `Pren` 头像，按血缘树布局节点 `DrawTree/Buchheim` 算坐标，夫妇并排、子女挂其下；缩放滑杆写 `shijiaInfo.sfbl` 0–100）、底部功能栏（仙峰/产业/功法/库房/宝物/图腾 + 对手/炼丹/制符/地脉/炼器/灵纹/历练/祖地/大阵/武比）与时间按钮（暂停/继续 + 年月日）。消息 2100 统一开关暂停【证实】。

### 6.2 主界面按钮全清单（SJHomeh.btnList，26 条含 1 条重复）

无门槛项（openId=0）11 项【证实】：仙峰 `WXianFeng`、产业 `WChanye`、功法 `WGongfa`、库房 `WKuFang`（附 `guideId>=1000` 门）、宝物 `WBaowu`、图腾 `WJiazututen`、仙晶窗 `Wyuanbao`、灵石窗 `Wyuanbao2`、族长评级 `spr_tut→WPingjia1`、设置 `WShezhi`、邮件 `WYoujian1`。

门槛功能项（以总月数解锁，openId→窗口）【证实】：

| openId | 功能 | 窗口（首窗→子窗链） | 解锁总月数 | lz_open.type |
|---|---|---|---|---|
| 100001 | 成就 | WChengJiuxx→WChengJiuxx1（广播窗 WChengJiuxx2） | 5 | 1 锁图标 |
| 100002 | 福利/签到 | WqianWeek→WqianWeek2 | 30 | 1 |
| 100005 | 排名 | Wranking→WChengyuan3 等 | 50 | 1 |
| 100004 | 炼丹 | WLiandan→WLiandan1/2、WLiandanTips | 90 | 1 |
| 100003 | 对手 | WDuishou→WDuishou1→2/3/4；WDuishou5→6/7/8 | 120 | 1 |
| 100006 | 制符 | WZhifu→WZhifu1/2、WZhifuTips | 150 | 1 |
| 100015 | 武比 | WWubi1→WWubi2（战斗共用 WZhandou） | 186 | 1 |
| 100009 | 灵纹 | WLingwen→WLingwen1（btnList 有重复条目 2 次【证实】冗余绑定） | 400 | 1 |
| 100008 | 炼器 | WLianqi→WLianqiTips | 600 | 1 |
| 100011 | 历练 | WLilian→WLilian1/2 | 900 | 1 |
| 100012 | 天降神物 | 无主界面按钮；每年 1 月 1 日由 dealTufa6 直开 WTianjiangshenwu→WTianjiangshenwu1 | 1500 | 0 无入口 |
| 100013 | 大阵 | WDazhen | 1800 | 1 |
| 100014 | 神秘祖地 | WZudi1→WZudi2 | 1801 | 1 |

时间加速（100010，T总月数 20，type=2 隐藏入口）由 `spr_jsu` 按钮开 `WJiasu`【证实】。门槛语义【证实】：`num`=解锁所需总月数（`getTotalMonth()=12*(year-1)+month`）；type=1 未解锁显示锁图标、点击提示“还需 N 月开启”；type=2 未解锁直接隐藏；type=0 仅登记 `openIcon` 不弹新功能窗。解锁瞬间由 `checkxinggongn`（0.1 秒轮询）暂停游戏并开 `WXingongnengxx` 新功能窗 + 飞图标动画【证实】。

按钮之外的入口【证实】：乾坤宝箱 `spr_box→WPinlun/WPinlun1→WPinlun2`（`teXing.openComment` 分流）；帮助 `spr_help→WXXHelp`；暂停按钮 `spr_sj`（切换 `stopGame`）；成员点击（家谱地图）→`WChengyuan/WChengyuan1` 成员详情；离线窗 `WLixian`（回前台触发，见 §6.4）；引导 `WYingdao`（popup 层，由 `showYingdao` 与开局/生育引导点开）。

各窗一句话职责（打开链均已核对，子窗由父窗内按钮打开）【证实】：

- **修炼系**：`WXianFeng→WXianFeng1`（仙峰槽位分配/一键分配/升级）；`WGongfa→WGongfa1`（五类功法装配、六槽、一键分配/取消、升级）；`WdmaiPosition`（地脉升级，无子窗）；`WLingwen→WLingwen1`（灵纹升级）。
- **经营系**：`WChanye→WChanye1`（七产业派人/一键安排/解锁）；`WJiazututen→WJiazututen1`（图腾祭祀双页签：奇物祭/牲祭、自动勾选、结算）；`WKuFang→WKuFangTips`（道具出售；通用道具提示 `WKuFangTips1` 被约 94 个模块打开，`WKuFangTips2/3` 为成员/图腾说明提示）。
- **装备系**：`WBaowu→WBaowu1/WBaowu2/WBaowuTips`（宝物库存、按类分配、一键分配、出售回收）。
- **成员系**：`WChengyuan`（详情：改名 `WGaiming1/2`、卸装分解等入口）/`WChengyuan1`（另一详情形态，由地图另一图标类型打开，两者挂接【证实】、差异【未知】）/`WChengyuan3`（详情子页，由 WChengyuan 与 Wranking 打开）。
- **三职业**：`WLiandan`（丹池：选丹方→挂 `pos`）、`WZhifu`（符池）、`WLianqi`（炼器师列表与等级）；结果提示 `WLiandanTips/WZhifuTips/WLianqiTips`。
- **对外系**：`WDuishou` 一族（对手家族情报、窃宝/天才战/刺杀/套路四行动、6 人战收服/剿灭）；`WZhandou`（通用战斗窗，6 个打开点：WDuishou5、WTufashijian12/40/61/78、WWubi1）【证实】；`WWubi1→WWubi2`（武比报名/对战/称号）；`WZudi1→WZudi2`（祖地探索）；`WDazhen`（四阵升级）；`WLilian→WLilian1/2`（历练派遣/结算）。
- **系统系**：`WChengJiuxx1/2`（成就查看/广播）、`Wranking`（成员榜：天资/境界/四维/年龄/辈分/灵根六维排序 文案见 XXSJSonStr `xxStrSortgt(100..106)`）、`WYoujian1→WYoujian2→WQueren`（邮件列表/详情/领取确认）、`WqianWeek→WqianWeek2`（福利签到）、`WPingjia1→WPingjia2`（评价升星）、`WShezhi→WShezhi2/WShezhi3`（设置：音乐/音效/表情音效开关、版本号、UID 复制、重置口令页）；`WXXHelp`（帮助）；`WXingongnengxx`（新功能解锁窗）；`WZuyan`（驻颜询问窗，仅驻颜队列入口）；`WJiasu`（加速卡）；`WLixian`（离线结算）；`PErrorNote/PErrorNote2`（popup 提示，错误/确认两形态）。

### 6.3 开局流程（WKaishi1 三页 + 特性）

1. **页一·老祖**：从 `lz_frist`（54 行 = 灵根 1–3 × 性别 × 姓式 form × 初始峰 三类组合；各随机区间恒为 年龄 19–25、天资 50–80、境界 id 1–3、印记品阶 1–3）随机抽一行（每项独立再掷）生成族长：姓名由 `lz_name[性别]` 抽 `name1/name2`（可经改名窗改，姓式 form 决定默认随父/随母/随己姓，见 `xxStrHelpgt(1)`），境界/灵根/印记/仙峰以预览展示；`checkQinzuName` 校验：拼接 2–4 字、非空非纯空格、纯中文（`checkCnstr` 正则 `/^[\u4E00-\u9FA5]+$/`；另经 `cyz_sword.check` 敏感词过滤【证实】存在、`check` 规则【未知】）。确认后 `insertRoleInfo(1, …)` 建人（`peak=0` 老祖本人不占仙峰位）、建初始仙峰 `createNewObj2("xFInfo", 峰order)`【证实】。
2. **页二·字辈**：随机取 `lz_generation`（40 行）一行字符串按代序填字辈（每代一字，逐字可改；确认存 `shijiaInfo.zibei`，跳过则空表）【证实】。
3. **页三·图腾三选一**：`lz_guard`（201 神柳“偏重修为”、202 玄鉴“偏重攻击”、203 名称未取样示例【未知】）三选一，置 `jzttInfo.id` 并按 `lz_gong` 该图腾池批量 `createNewObj2("gfInfo",…)` 预解锁初始功法；选定后发消息 210 刷新图腾、开引导（`guideId=0`，`yindaoTypeId=1`）【证实】。每图腾总池文案为 24 种功法（`lz_guard.des1`）【证实】。

资源初始：`gold=1000, diamond=100, tuiyan=0, shenyuan=0`【证实】；`jzttInfo={id:所选, lv:1, exp:0}`；初始仙峰 1 座（lv=1，容量与加成取 `lz_peak` 首行）；已解锁功能 `openIcon=[]`（靠总月数逐项解锁）。注：`spCon.addSixDi()` 的 59 人六代熟人树（id 1,3,5…59，年 160、资源 1e8/1e6、`jzttInfo lv=40`）是 GM 调试路径，仅 `base.gmPack==1` 时执行；本机 JS 未见 `gmPack=1` 赋值点（疑似登录下发，单机无需此路径）【证实：开关与效果】【未知：置位方】。

### 6.4 引导、新手与离线窗

- **引导暂停窗 `WYingdao`（popup 层，非独立窗类基类 `WYingdaoEx` 仅被继承）**【证实】：文案库 `XXSJSonStr.xxYdStrgt` 共 6 组（组 1 为开局 13 步：看功法→看仙峰→时间为天推进→点继续；组 2 缘分婚礼；组 3 宝物分配；组 4 强化灵根；组 5 奇物祭；组 6 评价提升 + 看视频 3 倍）。实现为遮罩 + 目标圈选 + 文本窗（`WYingdao.yin1guide1..13/yin2guide1..2/yin3guide1..3/yin4guide1..2/yin5guide1..4/yin6guide1..3` 方法族），外部触发由 `yindaoArr` 队列 + `yindaoTypeId` 驱动，触发点含首次获得宝物/道具、可评价升级、开局后等【证实】。
- **离线结算窗 `WLixian`**【证实】：回前台（EVENT_SHOW）时若离开时间 >60 秒 且 `guideId>=1000` 且 `year>=2` 且非引导暂停 → 暂停并开窗；按真实分钟补算神源 `min(60, floor(分钟/60*15))`（下限 1）与金币 `min(120, floor(分钟/60*30))`（下限 1）；普通领取 1×，看广告后 2×（广告位 `lixianshouygg`，单机改为免费/本地模拟）。**只是回前台一次性结算，不逐日重演**【证实】。
- **加速窗 `WJiasu`**【证实】：耗 10 仙晶（`lz_open.des` 文案【线索】）置 `infoOt.qTime=1,800,000ms`（30 分钟），期间 `sjTimeNumCd` 把每日 tick 冷却乘 0.5（等效 2 倍速）；到期由 `countZxTimeOut` 重算 `base.sec` 并刷新按钮；加速中再点被 202 提示拦截。单机复刻若保留，需本地仙晶模拟或改为免费。

### 6.5 模块分类与未上线/线索清单（不得算成功能）

316 模块分类计数【证实】：框架 35、数据表 81、非事件界面窗 95、事件弹窗 88、主界面族 5、其它 11。以下对象经全量打开点扫描确认**无接线证据**，单机复刻应剔除或明确标为废弃【证实：无引用】：

| 对象 | 证据 | 定级 |
|---|---|---|
| `Wyuanbao1`、`PShowstr` | 无模块文件，仅出现在 `XXSJFatherf` 名单字符串里（关窗恢复/防放大名单） | 【线索】仅字符串，疑似预留编号/旧名残留，非已上线窗 |
| `WConsole`、`WShuoming`、`WQueren2` | 0 引用（无导入、无打开调用）；`WQueren`（现役确认窗）由 `WYoujian2` 打开 | 【线索】孤儿模块 |
| `WQueren1` | 被 `XXSJFamily` import 但 setter 为 null，全库无打开调用 | 【线索】导入未接线，内容【未知】 |
| `WQiandao` | 仅 `SJHomeh` import，无 btnList 绑定与打开调用；内含 TapTap 外链跳转 | 【线索】疑似废弃残留（福利实际入口为 `WqianWeek`） |
| `Wyuanbao4` | 有模块与 prefab 资源，但全库无开窗点 | 【线索】疑似预留残留 |
| `DebugTool` | 仅非移动平台（Web/编辑器）`new` 激活，含切速/加资源/强制事件调试栏，移动端构造直接返回 | 【证实】调试件，APK 移动版不激活 |
| `spCon` | GM 作弊熟人树（见 §6.3） | 【证实】调试/GM 路径 |
| `WLingdian3~6` | 打开链证实：3←`PNWLoginl.shiling` 按钮（适龄【推断】）；4←`XXSJFamily` 非移动首访公告确认，确认后写 `XXSJGBQUEDING=1`；5/6←`WShezhi` 与 4 内部。五窗内容未精读 | 打开点【证实】；业务内容【未知】（支付/内购按范围不分析） |
| `PNWLoginl` | 启动分流壳：含渠道号、适龄、账号标识 `uid`、上报调用的本地边界；新档走 `clsData+load` | 本地作用【证实】；联网部分【未知】且不在单机范围 |

资源完整性【证实（资源层）】：代码意图打开的 182 类（直调 160 类 + btnList 动态 22 类）全部有 `prefab/<m_name>` 逻辑路径且序列化文件存在，意图集内缺资源为 0。`WConsole/WShuoming/WQueren2/WQiandao/Wyuanbao4` 资源齐全但未接线；`WQueren1` 无 prefab；`Wyuanbao1/PShowstr` 仅名单字符串。新发现 `WTufashijian24` 与 `WPinlun` 经 `$` 变量开窗，不得标为未上线。逐窗节点名仅抽样证实，代码可达不能写成运行时必定可打开。

## 7. 核心业务规则（公式级，单机可直接实现）

货币与资源：五资源 `1 灵石 / 2 仙晶 / 3 推演点 / 4 神源 / 5 黑曜宝玉`，仙晶经 `contGoldAdd` 委托（单机本地模拟），其余纯本地。`checkConst/useConst（先检后扣）/addConst/delConst` 在 `XXSJUnclelFun` 家族类（`XXSJUncleFather` 同名实现以 `diamondType=2` 区分仙晶分支）【证实】。

### 7.1 时间推进与暂停

- **按天推进，月末结算，季末/岁末播报**【证实】：`XXSJTimefh.checkDingshi` 以 0.01 秒间隔调度递减计数 `e`，归零调 `timeCount()`：`day++`；超 30 天进位月（13 月进位年）；满 10 天倍数日（含每月 1 日）尝试突发事件；月末调 `monthRefresh`，年末调 `yearRefresh`。
- **每日步长 `base.sec`**（天数 tick 单位为厘秒即 0.01s）：由 `sjTimeNumCd()` 按存活人数查 `lz_numcd`（20 档：1–5 人 cd=0.15 起，步进至 96 人以上 0.43）×100，乘以加速系数（qTime>0 时为 50，等效两倍），即真实一天耗时 = cd×100×0.01 秒 = cd 秒（0.15–0.43 秒/天，30 天约一月 4.5–12.9 秒）【证实】。
- **暂停三标志**（任一为真即停表）【证实】：`cache.yindaoStop`（引导窗）、`base.stopGame`（手动/菜单/弹窗联动，消息 2100）、`cache.timeStop`（加速/强制停表）。点开窗口普遍发 `2100, true` 暂停、关窗发 `2100, false` 恢复；例外名单 `X={Wyuanbao,Wyuanbao1,Wyuanbao2,Wyuanbao3,WYingdao}` 的窗关闭不恢复（其 `onDestroy` 检查 window 层是否还有窗打开）【证实】。成员离世的结算被延后到胚胎出世弹窗处理完（`isDeathUp` 标记），细节见 §7.7。
- **每日处理 `dayRefresh`**【证实】：年 12 月 30 日记录当年结束计数（`fatimeCount`，成就用）、6 月与 12 月 1 日尝试武比配对（`checkWubiInfoAdd`）；遍历胚胎 `embryonicRole.day--`，每满 30 天发成员刷新（1120），归零则清胚胎标记、入 `cache.sons` 待出世弹窗、删胚胎行；历练剩余天数递减；每月 10 号全体做一次升境扫描（`upJingjie` 有升境才发 1120）；每季 3/6/9/12 月 30 日发跑马灯季度灵石收支；每月 20 号发本月升境人数播报。
- **跨日（自然日切换）`eveDayCz`**（每 2 秒轮询、仅自然日变化时执行）【证实】：① 天降神物当日领取计数清零（`lingjiang.now=0`）；② 已解锁签到时 `qiandaoInfo.dayy+=1`，≥8 回卷至 1 并清 `award/award2` 两组 8 格领取标记；③ 活动红点 `huodong.infoRed=[]`；④ 祖地状态清零（`zudiInfo.state=0, arr=[]`）并更新 `outTime`。仅此四项，不扩写“全部日重置”。
- **每月 `monthRefresh`**【证实】：图腾奇物祭冷却 `qwTime` 清零；每位已入品成员先以当前 `gongfaAdd` 覆盖四维（`setRoleInfoPage`），再对 `isXl==1`（在修）者发月修为 `addExp`（含天降神物倍率/定额，见 §7.4），随后按 `lsUse` 降序用 `goldAdd + 当前灵石` 逐人扣费：够付则维持在修、不够付置 `isXl=0`（停修不踢人），净变化通过 `addConst/useConst([1,±])` 结算并记入季度账 `pmdInfo`。
- **每年 `yearRefresh`**【证实】：图腾牲祭冷却 `swTime` 清零；对比并刷新每位成员的生平年度快照（功法/宝物变更入生平）；全员年龄 +1，**30 岁且未驻颜者入驻颜询问队列** `infoOt.zyArr`（发 2015 由宿主开 `WZuyan`）；按 `xxGtStage(age, zhuyan)` 更新年龄段 `stage`【证实】（函数 `XXSJNumEnum.xxGtStage`：普通人 1–3 岁段1、4–10 段2、11–18 段3、19–30 段4、31–50 段5、51–80 段6、81+ 段7；驻颜者恒段4）。

### 7.2 修炼、境界与修为公式

- **境界表 `lz_realm`（89 行）**【证实】：id 0「境界未知」+ 88 境 = 8 大境 ×（10 层 + 大圆满）（step 1 淬体…step 8 通玄；step1 共 12 行含 0 号，余每步 11 行）。字段：`step/layer/name/grade/use（月耗灵石）/exp（升本境所需修为）/att/hp/def/speed（四维基线）/estate_add（产业派人加成%）/s_exp,f_exp（子女修为类继承数值）/s_flair,f_flair（子女天资区间串 "a|b"）/s_att…f_speed（子女四维继承数值）`。样例：淬体一层 `use=1, exp=0, 四维各 100, estate_add=5, s_exp=80`；二层 `use=2, exp=1440`。
- **升境 `upJingjie`**【证实】：循环取下一境行，若 `exp>=下一境.exp` 则扣修为、进境、把新境四维基线增量灌入 `roleInfo2`、刷新月耗 `lsUse`，并记升级名单 `pmdInfo.jjInfo` 与生平 sp1；到达表尾（88 通玄大圆满）置 `isXl=-1` 永久停修。事件结算里用同函数做“试算”（传 false 副本，不产生副作用【证实】）。
- **月修为公式 `changeRoleExpGet`**（`XXSJDog`，写回 `roleInfo3.expDay`）【证实】：基础值 = `gongfaAdd.exp + lz_flair[flairId].exp`（天资档基础修为，见下）；加成率 =（仙峰 `lz_peak.add` + 灵根 `lz_body.add` + 印记 `lz_stamp.add` + 丹药池 `liandan.xlAdd` + 采气 `lz_gas.add` + 凝元 `lz_gather.add` + 道基 `lz_dougie.add` + 结丹三子项 `lz_jiedan.add×3` + 洞天 `lz_dongtian.add` + 地脉 `lz_vein.add` + 灵纹 `lz_lingwen.add`（超表取末行钳制）+ 武比称号 `lz_wbch.expadd`）之和取 `%`；`expDay = floor(基础值 × (1 + 加成率/100))`。其中功法基础来自已装备功法行在 `gongfaAdd.exp` 的累加（§7.3）。
- **天资档 `lz_flair`（6000 行，公式生成表）**【证实】：按天资值 `tianz` 查档：`findlz_flairBytianzi` 线性取首个 `flair1<=tianz` 的最大档；档字段 `{flair1, flair2, exp, realm_id1, realm_id2}`，`exp = 档 id 的生成值`（样本：1 档天资 0–5 → exp 1；33 档 101–101 → exp 33；6000 档 10064–9999999 → exp 10000）。即天资越高、每月基础修为越高（近似 `exp ≈ tianz×0.99` 上封 10000【推断】，以表行值为准）。
- **月耗 `lingshiCostRole`**【证实】：`lsUse = lz_realm[当前境界].use`（境界越高月耗越高：淬体一层 1、二层 2、五层 11…，`initRolePageInfo` 在建人/解锁时刷新）。无粮饷之外的第二种修炼硬成本。

### 7.3 功法：五类、六槽、升级与一键分配

- **功法池由图腾限定**【证实】：`lz_gong`（170 行）字段 `{kind, guard_id(201/202/203), type(1真元/2杀伐/3气血/4炼体/5步法), lv required 图腾等级}`；每图腾池含 5 类各多部。图腾等级不够的功法在 `WGongfa` 中锁定（解锁条件 `jzttInfo.lv>=功法.lv`，类页签点击亦拦截并提示 212 文字）。`WGongfa` 五类页签映射：页签顺序 [3,2,1,4,5] 对应内部 type [3气血,2杀伐,1真元,4炼体,5步法]（仅 UI 顺序差异）【证实】。
- **功法分级 `lz_gong_up`（2720 行）**【证实】：每部功法按 `{step(1黄..6神), pin(1..4)}` 生成多行到上限（num 列为容量需求，`need` 为升级消耗对表）。每行含功法名 + 五维增量（四维 + exp）。例如长生诀 id 110101（1阶1品）`exp=12, need=0, num=3`；110102 `exp=24, need="3|5"`（推演点 5）。
- **装配与撤装**【证实】：`gfInfo={id, lv:1, num:[]}`，`num[i]` 为槽位占用成员 id；每人 `gongfaPos[-1×6]` 六槽。装功法时 `setGongfaStap(当前行, 成员, true)` 把行内 att/hp/def/speed/exp 累加进 `roleInfo3.gongfaAdd`；撤下时对称扣减、钳 0；月末 `setRoleInfoPage(gongfaAdd)` 把暂存加成灌入 `roleInfo2` 四维（含 exp 重算触发 `changeRoleExpGet`）。换人/换位均走同一增减函数，故 gongfaAdd 恒为已装功法行之和【证实】。
- **一键分配 `gongfafenpei`**【证实】：先 `onekeyCancel` 全撤；成员候选 = `findFamilynoBaby && stamp>0`（存活、非胚胎、已觉醒印记）；按指定维度排序（`gongfafenpei_g`：1 天资降/2 境界降/3 年龄升/4 四维降，选单存 `sortType.gongfa_Sort`）；每类功法按其主增量（`exp→att→hp→def→speed` 取首非零）降序，依次把最强成员填进容量槽（`num` 列容量，成员本人 `gongfaPos[type]` 落对应类槽位）。装备**不设人数上限**，容量仅受各功法行 `num` 约束【证实】。
- **战力排序口径**（`XXSJPaixuhun`）【证实】：成员排序维度为天资/境界/年龄/辈分（tabId）/灵根（body）五维各有正逆序；四维排序以 `att+hp+def+speed` 为主、依次比 `xx_rate（吸血率）→bj_rate（暴击率）→pf_rate（破防率）→ft_rate（反弹率）→mm_rate（免疫率）`；`sortShiming` 的 `power` 字段无人赋值（排序键实际不可用，游戏内排名页另有“战力”展示口径，见 §7.8）。

### 7.4 仙峰：槽位、加成与一键分配

- **仙峰表 `lz_peak`（156 行）**【证实】：按 `order` 分组，每座峰多行（灵气阶梯 `step` 稀薄→灵动…），字段 `{name, step, grade, need_lv（家族评价等级门槛）, need（升级消耗）, num（容量：当前行最多容纳人数）, add（修为加成%）}`。样例 紫云峰 30101（稀薄，grade1）`need_lv=1, need=0, num=3, add=100`；30102（灵动，grade2）`need_lv=2, need="2|20", num=3, add=200`（即需家族评价 2 级 + 仙晶 20 本地模拟）。
- **占用结构**【证实】：成员 `roleInfo1.peak` 记所占峰 id（0=未占）；峰行 `xFInfo={id, lv:1, num:[成员id×容量]}`。加成进入 §7.2 修为公式（`peak` 行 `add/100`）。升级后 `afterLvUp` 即时对槽内成员重算修为。
- **分配**【证实】：手动点空位选人（`WXianFeng1`）；一键 `fenpeiXianfeng`：候选 = 存活非胚胎且已觉醒印记者，按 `xianfengFenpei`（1 天资降/2 境界降/3 年岁轻）排序，峰按当前行 `add` 降序依次填槽并同步 `changeRoleExpGet`。一人仅一 `peak`（一人一峰归属，峰可多人）【证实】；未见“峰主/供奉”字段【未知】。分配未先清全员 `peak`，容量外的残留占用为【线索】，复刻建议显式清空重算。

### 7.5 产业：派人、加成与宗门月账

- **产业表 `lz_estate`（7 行）**【证实】：101 灵田（单位块，grade1，`output=5`）、102 药园（座，2，10）、103 矿脉（座，3，20）、104 宝楼（4，40）、105 灵市（5，80）、106 仙坊（6，160）、107 神宝阁（6，320）。解锁与扩建行见 `lz_estate_unlock`（42 行：`{estate_id, num(解锁第几处), need}`，价格对表）。
- **宗门月收入 `initGoldAdd`**【证实】：`base.goldAdd = Σ_i floor(estate.output × count_i × (1 + add_i/100)) + base.duishouAdd`，其中 `add_i` 为该产业在岗成员 `estate_add`（境界行字段）累计百分比（派人时 `I.add += lz_realm[成员境界].estate_add`、撤人减去），`duishouAdd` 为对手“收服后每月上缴”（§7.8）【证实】。
- **槽位与锁定**【证实】：每产业 `chanyInfo.lock[6]` 六岗；`lock` 元素 0=空位、成员 id=在岗、-1=未解锁（解锁行按在岗人数推进，红点逻辑 `XXSJRedShan.chanyeRed` 查未解锁岗的 `need`）。`rolelock[]` 维护已派人全集防重复派人；`clearArr` 一键取消全部派人（并把 `add` 归零）；`initRoleset` 一键安排：成员按 `estate_add` 降序、产业按 `count×output` 降序依次填岗【证实】。
- **月结算与停修**（接 §7.1 monthRefresh）【证实】：`goldAdd` 大于部分先抵修炼费，不足时由 `base.gold` 补；总可用额按 `lsUse` 降序逐人发放——够付者 `isXl=1` 继续修炼，不够付置 `isXl=0` 停修（次月可经同规则恢复）；季度跑马灯以 `pmdInfo` 汇总 3 个月支入。产业收益只与在岗人数/境界加成有关，与仙峰/功法无关。

### 7.6 图腾：经验、祭祀与评价联动

- **图腾表**【证实】：`lz_guard`（3 图腾 201 神柳/202 玄鉴/203 棺材板（`img=203aa`，文案「稍微侧重于提升族人生命」）），`lz_guard_lv`（150 行 = 3×50 级）字段 `{guard_id, lv, guard_exp（升本级所需累计经验）, num1, num2}`。样本：201 一级 `guard_exp=0, num1=1, num2=2`；二级 `guard_exp=10, num1=2, num2=4`。主界面显示图腾名 + 等级 + 评价星数【证实】。`num1/num2` 已证实被读取：`WTufashijian20` 以 `[num1, num2×3]` 区间计奇物可选数、`WTufashijian35` 以 `[num1, num2]` 区间计牲祭可选数；三图腾序列一致、恒有 `num1=lv`、`num2=2lv`【证实】。
- **升级**【证实】：祭祀总经验 = 各供奉道具 `guard_exp×数量` 累加进 `jzttInfo.exp`；while 下一档 `guard_exp<=exp` 则扣减并 `lv+=1`（阈值为增量门槛非累计）。
- **奇物祭（每月）**【证实】：底料为库房 `lz_prop type=1` 奇物（24 种，id 4101–4124），`use_award="3|n"` 产推演点（3 号资源），同时给图腾经验 `guard_exp`；冷却 `jzttInfo.qwTime=30`（天），由月刷新清零；自动勾选规则：冷却为 0 且首次打开时按道具 id 降序自动勾前 `titId+3` 件，手动上限同值。结算窗走 `WJiazututen.endEven`（两页签共用结算函数，delay 动画后发图腾刷新消息 210）。
- **牲祭（每年）**【证实】：底料为猎兽尸体 `lz_prop type=2`（36 种，id 4201–4236，来自 `lz_chita` 掉落 award），`use_award="4|n"` 产神源（4 号），给图腾经验；冷却 `jzttInfo.swTime=12`，由年刷新清零。冷却于祭祀结算即置 `swTime=12` 并落盘、由 `yearRefresh` 每年清零（§7.1）；未见按天递减代码，复刻按「祭祀置位、年刷新清零」实现【证实】。

评价与声势：`shijiaInfo.impetus` 增量来源含婚礼（普通 +10、盛大 +30、不办 0，见 §7.7）、对手战胜（`+award×titId`、败 `-titId`【证实】，WDuishou3/5）、事件奖励等；`lz_clan_title`（30 行）以 `impetus` 门槛升阶（`titId+1`），阶内星数 1–5（`star`），初阶奖励 `award="2|50|3|50"` 两对（仙晶 50 + 推演 50）。升阶不扣声势；领奖走 `WPingjia1/2`，视频 3 倍为广告分支（`dealResult(3)`【证实】，单机模拟）。仙峰升级的 `need_lv` 与部分事件池门槛（`last_lv<=titId`）读此阶位【证实】。

三职业与流派强化（均已证实，数值以表为准）：

- **境界子线 `checkRoleXian`**（建人时按境界自动授予首项，50% 概率抽取、达阈必得）【证实】：化气（jinjie≥12，≥17 必得）→ `lz_gas` 采气（66 行，`add` 加成，如杂气 add10、need `"1|100"` 灵石）；凝元（≥23，≥28 必得全表均匀）→ `lz_gather`（12 行，无 need 列，靠事件推进）；道基（≥34，≥39 必得）→ `lz_dougie`（16 行，`need` 仙晶类对表，如五行道基 add100、need `"2|5"`）；结丹（≥45 一次掷 50%、≥50 必得）→ `lz_jiedan` 三子项（type1 丹象/2 丹纹/3 丹光，各 16 行，up_need 对表）；洞天（≥56，≥61 必得均匀）→ `lz_dongtian`（12 行）。手动升级消耗读各自 `need/up_need`；凝元/洞天用计数表 `lz_gather_num/lz_dongtian_num`（`{num(次数), value}`）【证实】。
- **地脉**【证实】：`lz_vein`（61 行：`type/grade/title（阶名）/lv/add/need`），`diMaiInfo.id` 为当前行，升级付下一行 `need` 后 id+1（封顶表尾），全员 `add/100` 入修为公式。样本：lv1 黄阶 add10、need `"1|10"`；lv2 add30、need `"1|100"`。
- **灵纹**【证实】：`lz_lingwen`（999 行，`{count, add, need}`，样本每级恒 `"4|5"` 神源 5——仅样本行证实，不外推全表）；升级付下一行 `need` 后掷 `rand(0..100)` 减 `lz_lingwensj.rate`（3 行：`{id:1,count:1,rate:70}`、`{id:2,count:3,rate:20}`、`{id:3,count:10,rate:10}`【证实】）累减取 `count`，`lwid+=count`；加成样本 count1→add2、count2→add4（线性 +2）。
- **大阵**【证实】：`lz_dz`（204 行 = 4 阵型 × 51 级，玄天/苍穹/神御/绝影），付 `[5, next.need]`（黑曜宝玉）；`dazhenInfo.lvArr/addArr[4]` 映射到显示属性：`addArr[0]→hp, [1]→att, [2]→def, [3]→speed`，与武比称号同索引相加后一次性乘算。四型各只加一维、互不重叠；全表恒 `need==lv`、`add==2lv`（lv50 时 add100）；无重置/降级路径，显示属性实时计算【证实】。祖地产玉见 §7.8。
- **丹药/符箓供给池**【证实】：丹师等级 `lz_alchemist`（10 品，`danli` 产出量 1/2…、`need` 神源对表、`rate` 晋升成功率）；选丹 `lz_pill`（30 行：type9 修为类 → `xlAdd`，type1–4 → hp/att/def/sp；样本 聚灵丹 type9 need_danli5 add20、大造化丹 need400 add640）；结算 `WLiandan1.endShow` 按所选 `pos`（≤6 种）分型累加至 `liandan` 聚合字段。符箓对称：`lz_tally`（24 行）→ `zhifu` 的 `hpDes/attDes/defDes/spDes`（敌人削弱%）；符箓无 type9 行（type9 分支死代码【证实】）。每个池子最多稳定供应 6 种（文案 `xxOneCStrgt(121/126)`）【证实】。成为一品即给全族池初始产出（danli+=1、fuli+=1）【证实】。
- **炼器**【证实】：`lz_refiner`（10 品，`value` 百分比 105 起，样本一品 105、二品 110，need 神源对表）；仅乘神兵/宝甲（宝物 type1/2）四维：装备注入时 `floor(宝物值 × value/100)`，晋升时 `addFamilyLianqi` 按新旧差补差【证实】。
- **武比称号**【证实】：`lz_wbch`（20 档）：胜 +5 积分、负 +1（`WWubi1.endEven`），按 `points1<=wbjf<=points2` 落段赋称号（好胜心 1–25 分：四维 +1%、expadd10；不服输 26–50：四维 +3%、expadd30）；生效于修为公式（expadd）与显示属性（attadd/hpadd/defadd/speedadd）。`Wranking` 的“战力”展示 = Σ`floor(四维×(1+dazhenAdd/100))`（不含称号），为可对外的最接近战力量【证实】。
- **天降神物（年度）**【证实】：每年 1 月 1 日由 `dealTufa6`（需解锁 100012，即总月数 1500）清空三项聚合 `tjshenwuInfo[1][2][3]` 并弹 33 号事件；弹窗随机出示 6 件（grade1–5 各抽 6-t 件 + grade6 抽 1–2 件，不重复），普通件付仙晶 `need`（本地模拟），6 级件改视频。领取即时生效：type1 立即 `+floor(expDay×number/100)` 修为且 `[1]` 为月修为倍率%；type2 立即 `+number` 且 `[2]` 为月结定额；type3 随机 3–5 名族人 `tianz+=number`（`[3]` 仅见累加、月结未引用【未知】）。表 `lz_shenwu`（18 行：三类各 6 档，number 5–30/10–120/1–12，need 10–50，6 级 need=0）。月结在 `monthRefresh` 以倍率/定额参与（§7.1）【证实】。

### 7.7 婚育、血脉与驻颜

- **缘分找人 `findYuanfenRen`**【证实】：遍历血脉族人 `bloodFamily`，入选条件为 `!death && age>=18 && jinjie!=0 && stamp!=0 && !peiou`（17 岁/已婚/未入品者均不入选）。婚配前置事件链：`SJHomeTufa.dealYuanfen` 以 `lz_event_rate[501].rate=600`（万分，6%）掷骰（全族仅 1 人时概率升为 5000=50%；`gmPack` 时掷 1–750），命中发 1102 type1 开 `WTufashijian1`（相遇）→ `WTufashijian2`（婚礼选择）→ `WTufashijian3` 等结算链【证实】。相遇内容表 `lz_dx_event`（40 行，按 sex 分组，`correct=1` 选项为成婚选项，`choice_ad` 为换一位缘分），配偶参数表 `lz_dx`（60 行：`kind` 分组 + `age1/2, flair1/2, realm1/2, body_lv1/2, stamp_grade1/2` 偏移区间 + 万分率段）【证实：表结构】。
- **婚礼三档（`WTufashijian2`）**【证实】：普通 `cost=[1, (自+偶 jinjie)^2 ×10]` 灵石（如境界和 10 → 1000 灵石）；不办免费 `cost=[0,0]`；盛大 `cost=[2, max(境界和,10)]` 仙晶（本地模拟）。引导期（`yindao2<=2`）强制盛大且免单。`lz_nuptial.ratio` 仅费用系数、无成功率掷骰【证实】。结算 `WTufashijian17`：声势普通 +10/盛大 +30，贺礼宝物数普通恒 1、盛大掷 2–4（由 `lz_award_bao[lv=titId]` 万分率段定阶品再从 `lz_bao[step][pin]` 抽宝）。配偶落籍在 17 号结算内同步完成：`hou/femaleRole` 在婚礼窗 `WTufashijian17` 赋给女方（非出生时赋值），新生儿 `hou=0`【证实】。
- **子嗣预算 `getAfrerNum`**【证实】：`tabId==1` 恒 3；其余掷万分：>5000→3（50%）、>1500→2（35%）、余→1（15%）。
- **生育触发 `inoculationMan`（事件 509，rate=222）**【证实】：遍历 `femaleRole` 中配偶存活者；排除：末胎仍胚胎、己方或配偶死亡、下代血脉数 ≥10（`daiBelong[tabId+1].length>=10`，即每代封顶 10 人）、`tabId>=20`（最高 20 代，`daiBelong` 表就是 20 代数组【证实】）、双亲年龄和 >300、`child.length>=hou`、且硬顶 `child.length>=3`；唯一夫妇且首胎时概率 ×10。命中开 `WTufashijian6` 孕育窗（文案 `xxStrHelpgt(4)` 三条随机）。
- **孕育窗与新生儿**【证实】：天资区间由父母天资和查 `lz_child type=1`（区间表，1012 行整体含两类区间），灵根候选由父母灵根等级和查 type=2（灵根上下限）；玩家可付 10 神源（`needSy=10`，引导期免单）刷新：天资区间上下限各 ×1.05（钳 9,999,999）、灵根等级区间各 +2（钳 12）。确认后 `insertRoleInfo(tabId+1, {age:1, embryonic:1, jinjie:0, …})`、`child[]` 互绑、挂 `embryonicRole{day:300}`。此后每日递减（§7.1），归零清胚胎入 `cache.sons`；新生儿姓名在建胚胎时由 `WTufashijian6.dealBaby` 自动抽取，出生窗无取名输入。出生经 1109 在 `SJHomehMap.openBirthBaby` 打开 `WTufashijian7`（出生公告窗，呈父母与新生儿、无输入控件），非 `WTufashijian6a`【证实】。type3 分流方向：`yindao4<=0` 直开 `WTufashijian6`，`yindao4>0` 先开孕育前导窗 `WTufashijian6a`【证实】。出生时 `hou/femaleRole` 赋值点见上条婚礼窗【证实】。
- **命名规则**【证实】：子女名由 `lz_name[sex]` 抽 `name1`（姓氏池）+ `name2`（名池），若该代字辈非空则为 `字辈[tabId] + name3`；父/母单方血脉时 `parent1/parent2` 以血脉方为准。亲属称谓表 `lz_relation`（1022 行：后辈性别 × 已知性别逐格的称谓 + `own_title_man/woman`、`peiou_title`）与 `lz_po_relation`（2 行婆媳称谓）供系谱/详情页显示【证实】。
- **驻颜**【证实】：成员满 30 岁且 `zhuyan==0` 入队列；`WZuyan` 逐个弹窗（队列空或选毕才恢复并继续下一个），选“驻颜”置 `zhuyan=1` 并按 `xxGtStage(age,1)` 重算 `stage`（驻颜者恒段 4，头像换更高龄段形象）。驻颜本身无其他数值效果；`WZuyan` 全窗无费用/兑换校验，选否后不再入队（入队恰在 `age==30` 一次性）【证实】。敌对家族成员生成时 `zhuyan` 以 30% 随机置 1【证实】（仅 `initDsInfods`）。
- **死亡**【证实】：成员表 `death` 字段存在且各类查询一律排除已死者，**但本轮未找到给族内成员置 `death=1` 的本地代码路径**（仅对手家族 `dsInfo.role[]` 的刺杀行动会把敌方成员置死）【证实：查无赋值】。即正常游玩中族人（在静态证据范围内）不自然死亡、不因年老离场；`age>300` 仅在生育排除条件里出现。复刻单机应按“无老死”实现；若原版靠其它模块置死则标【未知】（已全库检索 `death=`，族内路径不存在【证实】）。

### 7.8 物品、宝物、对手、历练与战斗

- **道具与库房**【证实】：`lz_prop`（60 行：奇物 type1 共 24 种 4101–4124、尸体 type2 共 36 种 4201–4236，grade 1–6）；字段 `use_award`（祭产）、`guard_exp`（祭经验）、`award`（出售价对表，如灵石 "2|6"）。`kfInfo` 库存计数；库房页按 type 分页签列件，点件开 `WKuFangTips` 出售（`addConst(award)` + 库存 -1）；祭祀从同一库存扣减。**无“直接使用加属性”路径**，奇物/尸体只能卖或祭【证实】。
- **宝物**【证实】：`lz_bao`（336 行）：type1 神兵 120、type2 宝甲 72、type3 灵兽 72、type4 神火 72；step 1–6 阶各 56；pin 仅 1 与 4 两档（各 168，pin4 名带“极·”前缀；无 pin2/3 与 type5【证实】——type5 是 `lz_gong_up` 的功法阶品命名，不是宝物）。每行含四维 + 特性（暴击/吸血/反弹/免疫/破防）+ `award` 出售价。装备门控 `addBwRole`：库存数量须大于已归属数、且成员该 type 槽空；type1/2 经 `setRoleInfoPageBao`（含炼器系数 `lz_refiner.value/100` 乘算），其余直加；卸装 `removeBwRole` 对称扣减（炼器时亦按现系数扣）；一键分配按 `baowuFp` 排序轮填。通过 `WBaowuTips` 出售回收灵石【证实】。
- **对手家族**【证实】：三表 `dsInfo1/2/3`；家族池 `lz_enmity_clan`（96 行：`range/name/lv/guard/grade/mode/peak/output`，`range` 地域分层），成员池 `lz_enmity_member`（576 行：`clan_id` 分组，`age/realm_id` + 四维区间 `att1/2…` + 特性）。`initDsInfods` 按池行随机生成六维与部位（`buwei` 1–5，3=6 强制同号）、驻颜 30%、年龄段。行动态四行动 `XXSJSonStr 107`：窃宝（随机 2–3 件奇物）、天才战（随机 2–3 件宝物）、刺杀（对手损失 1 名巅峰，置其 `death=1`）、套路（随机 1–2 个产业）+ 声势增减【证实】。收服/剿灭（`108`）：选 6 人对战其全部巅峰战力，胜则收服（`duishouAdd` 每月上缴灵石）或剿灭占峰，败可重试。战斗窗 `WZhandou`。注：对手家族的“每月上缴”只在 `initGoldAdd` 里以 `duishouAdd` 形式出现【证实】。
- **战斗结算 `WZhandou`**【证实】：战前修正——我方乘丹药池 `(1+add/100)`，非武比敌方乘符箓池 `(1-des/100)` 且每维下限 1，武比敌方同样吃丹药加成。选敌与回合【证实】：双方按速度合并交替出手，无随机选敌；攻击者站位对应的固定优先级表决定目标；`curHuihe` 每出手加一，`outHuihe=240`，第 241 次出手后判负，无平局；终局回调 `fun(isWin,{enemy,role})`。`hp<=0` 判死并从队列摘除（`dieList`）。单次攻击（`startAtk`）：基础伤害 `max(att-def, 1)`；破防数值为 `Δhp=-att`，104 只是显示占位；吸血同时造成基础伤害并回血 `floor(base×xx_value/100)`（106）；免疫实际比率不封顶、仅显示钳 100（102，减伤 `floor(dmg×mm_value/100)`）；反弹（`ft_rate`，103）互斥且不走攻击者防御链；互斥优先级 破防 ＞ 暴击（105）＞ 吸血 ＞ 普通。我方排序速度取 `roleInfo2.speed` 原值，与敌方取修正后速度不对称【证实】。伤害类型色标 `damageColor={101普通,102免疫,103反弹,104破防,105暴击,106吸血}`【证实】。残余未知：0 敌/0 我、同速排序、访敌事件上游生成、关窗放弃后的上层恢复、XXPrefab 通用件加载机制。
- **敌方生成（事件内）**【证实】：切磋陪练 `lz_duel`（88 行，按我方境界行区间随机）；除恶 `lz_evil`（528 行，按恶型 × 境界查行，类型由 `lz_evil_type` 万分率段抽）；猎兽 `lz_chita`（88 行：取参战者平均境界钳 1..88 筛 `realm_id1<=avg<=realm_id2` 随机行，数量掷 1..参战人数，只首次 `liesou` 强制 1 只青狼 id5003；掉落 award 为尸体道具）。
- **历练**【证实】：`lz_lilian`（24 行：`number1/2` 人数 1–3、`realm_id` 境界门槛、`add_flair` 归来天资、`day` 天数 120–300、`award_bao_num1/2` 每人宝数区间）；派遣选 ≤3 人入 `lilianInfo.pos`，`days` 每日递减归零回程，结算 `WLilian2`：逐人 `tianz+=add_flair` 并重算天资档；宝数逐人掷区间求和，总和 0 时强制随机 1 人得 1 件（池 `lz_lilian_award` 按历练类型率段定阶品）【证实】。
- **祖地**【证实】：`zudiInfo={state,arr}`，解锁于总月数 1801；每日一次、真实自然日重置（`eveDayCz` 清零，见 §7.1）。门槛 `jinjie>=34`；`findSuitArr` 合格者不足 30 全收、超过随机 30；无消耗、无失败、无惩罚。`lz_smzd_award` 按人数 n 产出 `[3n,5n]` 黑曜宝玉并直加 `dazhenInfo.num`，供大阵升级（见 §7.6 大阵）。
- **邮件**【证实】：`youjian.arr1`（系统/活动）+ `arr2`（渠道公告型，保存在 `yjIds` 去重标记）；图腾事件 1102 前已把满足条件的公告（`lz_gonggao` 时间窗）自动推入 arr2【证实】；详情附件经 `WQueren` 确认后以 `addConst` 批量发放并标记已读。单机复刻：arr2 的渠道公告源不可得，用空表 + 本地预置条目模拟即可。

### 7.9 随机事件系统（33 类 + 定时）

- **概率链 `SJHomeTufa.dealReceive(1..33)`**【证实】：每日（`day%10==1` 即每月 1/11/21 日）由 `timeCount` 触发链：`dealTufa6`（1 月 1 日天降神物，成功返回 false 不再往下）→ `dealTufa1`（缘分起链）。每型判定函数先查 `lz_event_rate` 三门槛（`rate` 万分概率、`num` 总月数、`guard_lv` 图腾等级）+ 候选人/事件池过滤，未命中则 `dealReceive(下一型)`，33 型过后收尾发 1109 新生儿窗。命中后 `send(1102, 角色id, 数据包, type)` 上抛，宿主先移动镜头放大头像再开对应弹窗【证实】。`lz_event_rate`（39 行：id 501–539，字段 `kind/name/rate/num/guard_lv/img/des/des1`），样例：501 缘分 600（6%）、502 灵田 666、503 药园 333（需 100 月）、504 矿脉 133（200 月）、505 宝楼 66（400 月）、506 灵市 33（700 月）、507 仙坊 33（1200 月）、508 神宝阁 33（1800 月）、509 灵胎孕育 222、510 宝物 333（5 月）、511 猎兽 444（60 月）；512–518 六类图腾守护事件（机缘/顿悟/际遇/奇物/拔高修为/重塑灵根/消除暗疾，`guard_lv` 1–6 递增解锁）【证实】。
- **33 类清单**【证实：分发编号与判定函数名/门槛字段】：1 缘分 dealYuanfen、2 产业 dealChanye（type 2–8 对应七产业各一 `lz_estate_event`，77 行）、3 生育 inoculationMan、4 宝物 attainBaowu（`lz_bao_event` 50 行）、5 图腾 tuengEvent（kind 12 机缘/13 顿悟/14 际遇/16 拔高修为/17 重塑灵根/18 消除暗疾，数据 `lz_guard_event` 55 行；type=5 的 kind 15 无生产者、无窗口分支，实际不可达【证实】）、6 猎兽 huntAnimal、7 印记觉醒 yinjiWake（固定 6 月 6 日，`age>=2 && !stamp`），8 奇物 attainQiwu（`lz_prop_get` 122 行）、9 体能 tinengTrain（境界 1–22 者）、10 药浴 medicinalBath（固定 8 月 8 日，3/6/10 岁者）、11 奇物商人 qiwuShangren、12 增进感情 enhanceEmotions（随机一对夫妇）、13 指点后辈 teachSon（长辈对低境界晚辈 2–3 人）、14 初入丹道 intoDandao、15 丹道精进 updateDandao、16 切磋 sparringSkills、17/18 初入/精进符道、19 印记变化 updateYinji、20 气运推演 qiyunTuiyanEvent、21 仙路 xianluEvent（kind 28/24/20/16/12 五种与五个窗口一一对应，数据窗 WTufashijian51/53/55/57/59【证实】）、22 除恶 chueEvent（`lz_evil`）、23 受邀吃席 joinChixi、24 炼化灵石 lianhuaStone（耗 = 全族月耗 ×50）、25 出售丹药 chushouDan、26 出售符箓 chushouFu、27 古籍语录 gujiyuluFunc、28 美梦 damengyichangFunc（3 月 3 日固定，选天资最低 2–3 人）、29 购买功法 buyGongfaEven、30 全员访敌 allEnemyNumEven、31 初入炼器 intoLianqi、32 炼器精进 updateLianqi、33 天降神物（不走 1102 分发，`tianjiangGodItem` 直开窗）。定时型由 `XXSJTimefhF.dealTufa1~6` 在特定日期直接发 1101（1→链起、7→印记、10→药浴、21→仙路、28→美梦、33→天降）【证实】。
- **事件弹窗映射**【证实】：`SJHomehMap.dealTufaYuanfen1` 把 type 映射到首窗：1→WTufashijian1、2→4、3→6（`yindao4<=0` 直开 6，`yindao4>0` 先开 6a 前导窗）、4→8、5→按 kind 分流（12/13/14→15、16→20、17→22、18→24）、6→12、7→10、8→18、9→28、10→26、11→30、12→32、13→34、14→36、15→39、16→40、17→43、18→46、19→47、20→49、21→按 kind 分流（28→51、24→53、20→55、16→57、12→59）、22→61、23→64、24→66、25→68、26→70、27→72、28→73、29→75、30→77、31→81、32→84。数量账：88 弹窗 = 41 首窗（含 6a 与新生儿窗 WTufashijian7）+ 45 二级窗 + Tips1/2【证实】。二级链示例：1→2/3、4→5、8→9、10→11、12→13/14、15→15a、18→19、20→21、22→23、24→25…（39/46/72/84 为首窗但未见固定二级开窗，结尾行为【未知】）。`WTufashijian7` 在分支链中无对应 type【证实】；确切绑定点为 `SJHomehMap.openBirthBaby` 经消息 1109 打开（出生公告窗，见 §7.7）【证实】。
- **事件数据表共性**【证实】：`lz_estate_event`/`lz_bao_event`/`lz_guard_event` 三表同构：`{title/name, last_lv（评价门槛）, last_age, last_realm, event, choice1, choice2, need1, need2, rate1, rate2, answer1_s/f, answer2_s/f, award1_s/f, award2_s/f, emote1_s/f, emote2_s/f}`——即“二选一”带成功/失败两套结果文案、消耗、奖励与表情。守护事件文案在 `lz_guard_event`，机缘/顿悟/际遇结果以成员列表 + 加成系数呈现（`XXSJSonStr 203`）。
- **其余事件奖励小表**【线索：仅验结构，消耗方在 WTufashijian55–84 各窗内未逐个切片】：`lz_eat`（28 行，饮食按 type/grade 给修为区间）、`lz_infer`（6 行占卜：吉凶名 + 率段 + value/value1/value2 修正）、`lz_training`（24 行训练：率段给四维小加）、`lz_bath`（6 行药浴：付仙晶换天资 value）、`lz_dameng`（6 行美梦：率段给天资 value）、`lz_sayings`（90 行古籍语录：内容 + grade + value1/2）、`lz_dati`（5 行答题：题目 + 两选项 + right）、`lz_emote`（10 行表情：name/img，事件中用 `sjRenEmote` 展示）、`lz_dx`/`lz_dx_event` 见 §7.7。

### 7.10 福利、成就、乾坤宝箱与设置

- **签到**【证实】：`lz_qian`（7 行，day 1–7）奖励全为 `"2|100|4|50"`（仙晶 100 + 推演 50），无递增。跨日递增逻辑见 §7.1（8 天一轮回卷并清两组领取标记）。
- **成就 `lz_marvel`（68 行）**【证实】：type1 致谢 30 条（广告次数 1..999 奖推演 25..95）、type2 陪伴 13 条（在线分钟 10..3600 奖仙晶 50..110）、type3 人口 12 条（族人 3..300）、type4 传承 13 条（年数 1..500）；阈值字段 `num`，奖励 `award=[类型,数量]`。触发计数器：`playCount/timeCount/roleCount/fatimeCount` 四项每日落 `cache.cjType[1..4]` 待检，`checkChengjiuxx` 达标即入广播队列并发新成就消息。无 type34【证实】。
- **乾坤宝箱 `teXing`**【证实】：竞品式天天抽奖玩法：状态机 `{open, yuefen:91（总月数 91 解锁）, state/count/time/cd1=300/cd=7200, award, endTime…}`，入口未解锁前图标隐藏（`gongnengHX` 每秒检查）；答题正确得奖励可转邮件，奖励发放含广告分支（邮件 `youjian.arr1` 推入）；`openComment` 决定入口开评论窗或活动窗（`WPinlun/WPinlun1`）。单机可整段剔除或改为本地 91 月解锁的纯本地抽奖【推断】（原依赖广告与活动下发，见 §9）。
- **设置 `WShezhi`**【证实】：音乐开关（`config.isOpenMusic`，控制 `XXSJDughter.playBg/stopBg` 的 `vhallBg` 背景乐）、音效开关（`isOpenEffect`，点击音 `button`）、表情音效开关（`isOpenEffectEmot`，成员表情语音）；版本号显示 `XXSJConfigf.peihao`；UID 复制按钮（平台回调查调用，单机无用可删）；重置口令见 §5。
- **激励广告事件 `lw`（epcmEven）**【线索】：`epcmEven={state[7], ecpm100/200/300}` 为广告收益类状态，窗体与下发未展开（超单机范围，剔除）。

### 7.11 敏感词与其它本地规则

- **敏感词库 `cyz_sword`**（约 55 KB 的一整词条串）【证实】：导出 `check(str)`，逻辑为逐个替换词条为 `*` 后若结果仍含 `*` 则判定命中（即黑名单子串匹配）。被取名/改名三窗（WGaiming1/2/3）与核心逻辑（XXSJUnclelFun）导入做姓名校验。单机复刻可保留自备词库或简化为长度+字符集校验，勿原样搬运原文词表。
- **数字格式化 `xxNumShow`**【证实】：按量级切换后缀：≥1e5 万、≥1e8 亿、≥1e12 兆、≥1e16 京、≥1e20 垓，小数保留至多 2 位尾数（`XXSJSonStr.xxNolNumStr`）。
- **品阶**【证实】：`getbaoWuPin` 按 step 1–6（黄/玄/地/天/仙/神阶）+ pin 品名（type5 功法宝物用 下/中/上/极品，其余仅 pin4 称“极”）+ type 名；颜色 `gtGradeCol`：1 白底黑字、2 绿 #33AA23、3 蓝 #1364CC、4 紫 #B613CC、5 橙 #D68F11、6 红 #C32727（`XXSJSonStr`）。
- **语音**：`XXSJDaughterMusic.getVoiceByCon(成员, 表情id)` 按 sex/年龄段（≤10 岁童声 C、男 B、女 G）映射语音名（301 幸福/302 哭/303 开心/304 黑脸/306 享受/307 微笑/309 惊恐/305 哭喊 tiku/308 cool/310 帅），由表情事件触发播放，受 `isOpenEffectEmot` 控制【证实】。

## 8. 数据表总览（81 表，复刻转换清单）

| 表 | 行数 | 关键字段/用途 |
|---|---|---|
| lz_realm | 89 | 境界基线/月耗/升境修为/子嗣继承（§7.2） |
| lz_flair | 6000 | 天资档 → 基础修为/境界窗口（§7.2） |
| lz_body | 26 | 灵根：name/lv（1–26… 实际等级序）/grade/add（修为%）/des |
| lz_stamp | 36 | 印记：name/grade/add%/rate1-rate2（觉醒抽取率段）/f_rate1-f_rate2（父亲侧率段） |
| lz_frist | 54 | 老祖出身模板组合（§6.3） |
| lz_name | 690 | 姓名池：sex/name1（姓）/name2（名）/name3（字辈名） |
| lz_generation | 40 | 字辈串（按代序一字） |
| lz_relation | 1022 | 亲属称谓矩阵（§7.7） |
| lz_po_relation | 2 | 姻亲称谓 |
| lz_gong | 170 | 功法池：kind/guard_id/type/lv（图腾等级门） |
| lz_gong_up | 2720 | 功法行：step/pin/grade/exp/四维/need/num（容量） |
| lz_gong_buy | 150 | 功法购买：gong_id/rate/need（购买功法事件 29 用） |
| lz_peak | 156 | 仙峰行：order/name/step/grade/need_lv/need/num/add |
| lz_guard | 3 | 图腾：201/202/203 name/img/des1/des2 |
| lz_guard_lv | 150 | 图腾等级：guard_exp 门槛/num1/num2（`num1=lv`、`num2=2lv`，祭祀可选数区间，见 §7.6） |
| lz_estate | 7 | 七产业：output/grade/img |
| lz_estate_unlock | 42 | 产业扩建：estate_id/num/need |
| lz_estate_event | 77 | 产业事件：见 §7.9 共性字段 |
| lz_bao | 336 | 宝物：type/step/pin/四维/特性/award 出售价（§7.8） |
| lz_bao_event | 50 | 宝物事件（§7.9） |
| lz_award_bao | 110 | 贺礼抽宝：lv（评价）/bao_step/bao_pin/rate1-rate2 |
| lz_prop | 60 | 奇物/尸体：type/use_award/guard_exp/award |
| lz_prop_get | 122 | 奇物事件池：last_lv/last_age/last_realm/event/grade1-grade2/num1-num2 |
| lz_img | 700 | 头像部件：sex/order（部位号）/stage/position/img/heUi（合集名） |
| lz_emote | 10 | 表情：name/img（301–310） |
| lz_nuptial | 3 | 婚礼三档：content/ratio/impetus/award_bao_num1-2 |
| lz_child | 1012 | 子嗣区间：type1 天资区间（all1/all2→num1/num2）、type2 灵根区间 |
| lz_dx | 60 | 配偶生成参（§7.7） |
| lz_dx_event | 40 | 相遇事件：sex/event/choice1/choice2/choice_ad/answer1/answer2/correct/emote_f |
| lz_gas | 66 | 采气：add/need/impetus/rate1-rate2 |
| lz_gather | 12 | 凝元：add/rate1-rate2/impetus |
| lz_gather_num | 4 | 凝元计数：num→value |
| lz_dougie | 16 | 道基：add/des/need/impetus/rate1-rate2 |
| lz_jiedan | 48 | 结丹三子项：type/name/add/up_need/rate1-rate2/impetus |
| lz_dongtian | 12 | 洞天：add/rate1-rate2/impetus |
| lz_dongtian_num | 4 | 洞天计数：num→value |
| lz_vein | 61 | 地脉：type/grade/title/lv/add/need |
| lz_lingwen | 999 | 灵纹：count/add/need |
| lz_lingwensj | 3 | 灵纹随机：count/rate |
| lz_dz | 204 | 大阵：type（阵型）/lv/add/need |
| lz_alchemist | 10 | 炼丹师：realm_id/lv/danli/need/award/rate |
| lz_talisman | 10 | 符箓师：realm_id/lv/fuli/need/award/rate |
| lz_refiner | 10 | 炼器师：realm_id/lv/value/need |
| lz_pill | 30 | 丹药：type/grade/need_danli/add/des/order |
| lz_tally | 24 | 符箓：type/grade/need_fuli/add/des/order |
| lz_stamp（印记表） | 36 | 见上（lz_stamp 与 lz_body 并列） |
| lz_shenwu | 18 | 天降神物：type/grade/number/need |
| lz_wbch | 20 | 武比称号：points1/2/attadd…/expadd |
| lz_enmity_clan | 96 | 对手家族池：range/name/lv/guard/grade/mode/peak/output |
| lz_enmity_member | 576 | 对手成员池：clan_id/name/sex/age/realm_id/四维区间/特性 |
| lz_chita | 88 | 猎兽：realm 区间/四维区间/特性/award/max/img |
| lz_duel | 88 | 切磋陪练：realm_id/四维区间/特性/max |
| lz_evil | 528 | 恶行敌人：type/realm_id/四维区间/特性/max/award/impetus1-2 |
| lz_evil_type | 6 | 恶型：type/name/grade/rate1-rate2 |
| lz_lilian | 24 | 历练：number1-2/realm_id/need_name/add_flair/day/award_bao |
| lz_lilian_award | 48 | 历练宝池：lilian_id/bao_step/bao_pin/rate1-rate2 |
| lz_event_rate | 39 | id 501–539 事件概率与门槛（§7.9） |
| lz_guard_event | 55 | 图腾守护事件：type/last_age/last_realm/sof/title/event/emote |
| lz_open | 15 | 功能解锁：id/type/name/num/img/des |
| lz_marvel | 68 | 成就：type（致谢/陪伴/人口/传承）/type_name/name/des/num/award |
| lz_qian | 7 | 签到：day/award |
| lz_clan_title | 30 | 评价阶：lv/title/star/grade/impetus/award |
| lz_promote | 18 | 声势晋升事件结算（`WTufashijian32` 读取，见 §7.9 映射 20 号链）【证实】 |
| lz_trade | 120 | 交易事件结算（`WTufashijian31` 读取，含 prop_id 与 need）【证实】 |
| lz_trader | 20 | 商人文案池（`WTufashijian30` 仅读 `des` 展示）【证实】 |
| lz_dhm | 17 | 兑换码结算（`WShezhi2` 读取并发放）【证实】（单机可剔除） |
| lz_danji | 14 | 渠道分档：qudao/gonggao（公告 id 集）/jindutiao（进度条）/shezhi（设置可用性）/gongsi/pingfen（评分）/pinglun（评论）/shijian（时间窗）——渠道差异化开关表【证实结构】 |
| lz_gonggao | 1 | 本地公告：title/content/timeStart/timeEnd（原文 1 行，余下靠远程下发【推断】） |
| lz_huodong | 3 | 活动窗期：qudao/timeStart/timeEnd（与签到/宝箱联动【证实】） |
| lz_cs_nature | 27 | `{target, hd_relation, later_sex, type, value1, value2}`——全库检索逻辑零引用【证实：无注册、无业务引用】；字段语义【未知】，复刻勿硬编 |
| lz_numcd | 20 | 人数→每日步长 cd（§7.1） |
| lz_gm | 88 | GM/熟人生成基线：realm_id/属性/body/stamp（`spCon` 家族树生成用）【证实】 |
| lz_eat | 28 | 饮食事件（§7.9）【线索】 |
| lz_infer | 6 | 占卜事件【线索】 |
| lz_training | 24 | 训练事件【线索】 |
| lz_bath | 6 | 药浴【线索】 |
| lz_dameng | 6 | 美梦【线索】 |
| lz_sayings | 90 | 古籍语录：content/grade/value1/value2【证实结构】 |
| lz_dati | 5 | 答题：problem/respond1/respond2/right【证实结构】 |

原五表已定级：`lz_promote/lz_trade/lz_trader/lz_dhm` 均有明确结算/展示引用方（见上表），单机复刻可按引用方实现或剔除；`lz_cs_nature` 经全库检索逻辑零引用，字段语义仍【未知】，不实现。

## 9. 面向单机完整复刻的模块清单

### 9.1 客户端可完整落地（纯本地，有代码与表证据）

- 时间系统（按天/月/年三级结算、步长表、暂停三标志、跑马灯、季度账）
- 成员生命周期（出生→胚胎 300 天→取名→成长段位→婚配→生育→驻颜；无自然死亡）
- 修炼（八大境 88 境、天资档 6000 行公式化生成、月修为公式全加成项、自动升境、满级停修）
- 功法（图腾池限定、五类六槽、2720 行分级、装配增减对称、一键四维分配、图腾等级解锁）
- 仙峰（156 行阶梯、评价门槛、容量、修为加成、一键分配）
- 产业（七产业、六岗、扩建价格对表、境界加成、宗门月收入公式、月薪化发放与停修）
- 图腾（50 级、三选一出身、奇物祭/牲祭、自动勾选、推演/神源产出）
- 评价（30 阶、声势来源、升阶奖励）
- 三职业（炼丹/制符/炼器十品门槛与晋升事件、丹药/符箓六槽供给池、炼器乘算）
- 修炼子线（采气/凝元/道基/结丹三子项/洞天随机授予与手动升级、地脉 61 行、灵纹 999 行随机、 大阵四型）
- 天降神物（年度三类效果与月结参与）
- 宝物（336 行、装备门控、炼器系数、出售回收）与库房（奇物/尸体、出售/祭祀）
- 对手（96+576 池、行动态四行动、6 人战收服/剿灭、`duishouAdd` 上缴）、切磋/除恶/猎兽敌方生成
- 战斗（WZhandou 全公式：合并速度交替出手、站位固定选敌、无随机选敌、`outHuihe=240` 第241次判负无平局、破防→暴击→吸血、免疫/反弹、丹符战前修正、胜负回调，见 §7.8）
- 武比（配对、胜负积分、称号 20 档、双加成生效）
- 历练（派遣/天数递减/归来天资与宝物结算）
- 祖地（每日一次、自然日重置、`jinjie>=34` 门槛、「不足30全收/超过随机30」、按人数发 `[3n,5n]` 黑曜宝玉，见 §7.8）
- 婚育血脉（缘分生成、婚礼三档费用、子嗣预算与上限、孕育区间与刷新、姓名/字辈/称谓）
- 随机事件（33 类概率链 + 每日/定时触发 + 88 弹窗映射 + 二选一结果结构）
- 签到（7 天轮回）、成就（四类计数器 + 广播队列）、排名（本地六维排序）
- 存档（43 分键 JSON、0.3 秒脏检增量写、默认结构与兼容补丁同逻辑直搬）
- 设置（音乐/音效/表情三开关）、引导（6 组文案与圈选遮罩机制）、帮助
- 离线结算（真实分钟线性补算 + 封顶，广告倍增本地化）

### 9.2 必须模拟或替代的原服务端/SDK 行为（只从本地逻辑角度说明）

- **仙晶（钻石）**：一切 type=2 增减经 `contGoldAdd` 委托，本地不直接改余额。单机改为本地余额直加减；所有“看广告得仙晶/视频 3 倍”分支改为免费或本地模拟。以此口径，盛大婚礼费 10 仙晶、功法购买类消耗等全部本地化。
- **广告倍增**：离线窗 2×、评价 3×、养成视频触发等 `ggPlayVido` 分支。单机一律改为直接领取或本地开关，不接任何广告 SDK。
- **渠道登录/账号标识**：`PNWLoginl` 的渠道号、`uid`/设备标识、上报调用（不在本报告展开）。单机砍掉登录壳，直接进主界面；`config.uid` 置空或本地生成。
- **公告/活动/邮件下发**：`lz_gonggao` 本地仅 1 行，arr2 公告与乾坤宝箱、激励事件原靠远程下发。单机用本地预置条目/空表替代；乾坤宝箱可整段剔除或改为纯本地抽奖。
- **签到跨日、成就、排名**：结构均为本地（`qiandaoInfo/dayy`、四类计数器、本地排序），可直搬，但成就中“致谢（广告次数）”一类阈值在无广告时不可达，复刻时改绑为本地观看次数或剔除该类。邮件奖励发放口径需本地模拟附件（结构同 §7.8）。
- **加速卡**：耗 10 仙晶置 30 分钟双倍。单机改为免费开关或移除，不映射任何支付。
- **兑换码（lz_dhm）**：结算在 `WShezhi2` 证实（读表并发放），单机剔除兑换入口即可。

### 9.3 无法从 APK 确认的部分（与确认方法）

| 未知项 | 现状 | 如何确认（后续只读工作） |
|---|---|---|
| 各窗 prefab/节点在资源中是否齐全 | 已闭环（资源层证实）：代码意图 182 类全部有 `prefab/<m_name>` 路径与序列化文件，意图集缺资源为 0（见 §6.5）；逐窗节点名仅抽样证实，运行时必定可打开不可由静态证明 | 如需逐窗保证，再逐窗比对节点路径与按钮绑定（单机重建布局时非必需） |
| DEX 内 SDK 桥接面与游戏原生回调 | 未反编译 DEX（范围所限） | 如复刻需要（三方登录等）再单独评估；单机默认不需要 |
| 战斗选敌定位与回合上限/平局规则 | 已闭环：双方速度合并交替、无随机选敌、站位固定优先级选敌；`outHuihe=240` 第 241 次判负、无平局（见 §7.8）。残余未知：0 敌/0 我、同速排序、访敌事件上游生成、关窗放弃恢复、XXPrefab 加载机制 | 均为边界/上游生成问题，复刻按 §7.8 实现并对残余项自定兜底；静态不可再证者保留未知 |
| `lz_guard_lv.num1/num2` 语义；`lz_promote/lz_trade/lz_trader/lz_dhm/lz_cs_nature` 用途 | 已定级：`num1=lv`、`num2=2lv` 且 `WTufashijian20/35` 按区间读取；promote/trade/trader/dhm 均有明确引用方（见 §7.6/§8）；仅 `lz_cs_nature` 字段语义仍未知（全库逻辑零引用已证） | `lz_cs_nature` 语义无静态证据可证，复刻不实现；其余按引用方实现或剔除 |
| 驻颜结算费用（若有）；子嗣出生时 hou 赋值点；WTufashijian7 确切绑定点 | 已闭环：`WZuyan` 全窗无费用、选否不再入队；`hou/femaleRole` 在婚礼窗 `WTufashijian17` 赋女方、新生儿 `hou=0`；`WTufashijian7` 由 `SJHomehMap.openBirthBaby` 经 1109 打开（见 §7.7） | 无需再查；姓名在建胚胎时由 `WTufashijian6.dealBaby` 抽取，出生窗无取名 |
| `lz_lingwensj` 第三行；203 图腾名 | 已补读闭环：第三行 `{id:3,count:10,rate:10}`；203 = 棺材板（`img=203aa`）（见 §7.6） | 无需再查 |
| type=5 的 kind 全集、type=21 的 kind 全集（无窗分支是否存在数据） | 已闭环：type=5 的 kind 15 无生产者、无窗口分支，实际不可达；type=21 的 28/24/20/16/12 五种 kind 与五个窗口一一对应（见 §7.9） | 无需再查 |
| 适龄/协议窗（WLingdian3~6）与 `lingjiang` 领奖窗的具体文案与限流 | 打开链证实、内容未精读；且属合规/渠道面 | 单机复刻不需要，可不读；如需还原启动体验再切片 |
| 静态分析不能证明的实际运行表现（帧率、真实耗时、概率分布的长期体感、强退丢档窗口） | 未运行 APK | 需真机/模拟器运行验证（本任务范围外，明确标注） |

## 10. 素材与内容资产组织（复刻的再造边界）

- **resources bundle（642 文件）**【证实】：`import/` 353（json 340 + bin 14 等）为 Cocos 序列化资产（预制体/场景/图集引用表），**不是配置表**；`native/` 287 为贴图（png 248 + jpg 3）、音频（mp3 35）、唯一字体（`jiying.ttf`）与 1 个 `.jsc`。配置数值全部在 JS 的 `lz_*` 表里，与资源包分离——这是本作最适合复刻的点。
- **头像系统**【证实】：`lz_img`（700 行 `{sex, order（部位）, stage, position, img, heUi}`）+ 运行时计数日志「头像总数量」约 634（`XXSJTimefh.initTxUiRoad` 记录，实际口径【线索】）；`showPren` 按 `buwei[部位1..10]` × `stage` 取贴图逐件拼装，胚胎态显示占位（节点 0），死亡态灰度（族内无死亡，灰度仅用于敌方/展示位）。复刻需自绘等价部件集（每性别 × 7 段 × 10 部位的抽象拼装位，数值可远小于原表）。
- **背景与图标**【证实】：主界面背景走可拖拽缩放地图（`SJHomehMap.touchSet` + `lateUpdate` 视差），功能图标来自 `lz_open.img`（如 `100001aa`）与图腾图 `lz_guard.img`（`201aa` 等）、产业图 `lz_estate.img`（`101aa` 等）；货币图标走 `xxGoldSprStrgt` 的 `uit/xtu01/02/09/08/00`【证实】。
- **音频**【证实】：共 35 个 mp3，背景乐在 `XXSJDaughterMusic.playBg("vhallBg")` 的大厅曲，按钮音 `button`，领奖 `award`，成员表情语音按 §7.11 命名。复刻需自备等价音效集（不复制原文音频）。
- **assets 根杂项**【证实/线索】：`supplierconfig.json`(136B)、`default_config.json`(22.7KB，含 `child_protection` 等键）、`whiteList.json`(78B)、`lottie_json/` 三件广告互动动画、`models/face-tracker-v001/` 11 文件（腾讯云慧眼人脸核验模型，与 Manifest 3 个慧眼 Activity 及 libYT* 对应【推断】）——全部为渠道/广告/核验 SDK 资产，游戏本体无脸部识别入口【推断】（JS 模块无对应调用）。单机复刻整体剔除。
- **可直接转新实现的数据**【证实】：81 表全部数值/区间/文案模板、`XXSJMotherm` 默认存档结构、公式逻辑模块（`XXSJUnclelFun/XXSJDog` 的结算函数）、文案表 `XXSJSonStr` 的模板与品阶色表。**必须重做**：全部美术贴图、音频、字体、预制体/场景布局与其引用关系。报告仅记录类别与字段，不复制原表内容、音频与图像。

## 11. 存档落点与单机实现建议（给复刻排期）

1. **数据层直搬**：以 `XXSJMotherm` 的 43 分键结构为存档 schema（键名单见 §5.1），字段与默认值同表；保存策略保留“0.3 秒脏检查按键增量写”的体感，底层换成本地文件或 IndexedDB 均可。每行模板克隆 + 全局 `sysId` 自增的建人方式建议保留（血脉/称谓/生平都依赖稳定 id 与 tabId 代际）。
2. **时间层直搬语义**：按天 tick（步长表）、每日处理（胚胎/历练/升境扫描）、每月三步（灌功法→发修为→按 lsUse 降序扣费，停修不踢人）、每年三步（年龄+快照生平）——顺序不可交换，已在 §7.1 给出完整次序。
3. **数值层直配表**：17,693 行表按 §8 清单转成新工程的数据文件；公式生成类两表（`lz_flair` 6000 行、`lz_lingwen` 999 行、`lz_child` 1012 行区间）可按生成规则重生成等价表，须逐行比对首尾行（本报告已录样本）。
4. **页面层重建**：四层（ground/ui/window/popup）+ 懒加载窗体 + 消息码分发（§4）是原作骨架，复刻时保留分发契约、重建各窗布局（节点路径以 prefab 名为单位复核）；家谱地图用等价的血脉树布局算法（原为 Buchheim 树布局【证实，SJHomehMapFu】）。
5. **事件层直译结构**：33 类概率链 + 三门槛（rate/num/guard_lv）+ 二选一结果结构（event/choice/need/answer/award/emote 的成功失败双套）——数据表 `lz_estate_event/lz_bao_event/lz_guard_event` 已给出字段全集，文案需自撰平替，不得照搬原文长句之外的专有表达（本报告亦只录结构与短例）。
6. **单机化清单**：仙晶改本地余额、广告倍增全改免费/开关、登录壳删除、公告本地预置、兑换码剔除、乾坤宝箱剔除或本地化、加速卡免费化。剔除后剩余系统均为纯本地闭环（§9.1）。

## 12. 证据边界与验证方式

- 本报告全部结论来自**只读静态分析**：zip 清单解析、AndroidManifest 解析（androguard）、`index.js` 按 `System.register` 拆分 316 模块后逐模块精读、`settings.json/cc.config.json` 配置核对、81 表结构化解析（`tables_summary.json`）。未安装运行 APK，未连服务器，未读网络协议，未解密 `.jsc`，未反编译 DEX。
- **原 APK 未修改**：分析开始与落报告前两次 SHA-256 复算一致（`30f9c2c5…3c8fba`），大小与修改时间不变【证实】。
- **静态不能证明的实际运行表现**已统一标注【未知】，包括：逐窗节点名的全量运行时打开保证（资源层路径与序列化文件齐全已证，见 §6.5）、战斗残余边界（0 敌/0 我、同速排序等，见 §7.8）、真实帧率与概率体感、强退丢档窗口、商店包与普通包的渠道差异（`lz_danji` 按渠道分档的具体行值未展开，属渠道面，单机不需要）。
- 中间产物（拆分模块、脚本、表摘要）存放在工作区 `APK分析中间产物/`，与产品文件分离；未创建游戏实现代码、未建 Git、未对外发布任何原包素材或代码。

---

*本报告面向单机完整复刻基线：§9.1 为可完整落地清单，§9.2 为必须模拟替代项，§9.3 为确认方法与未证项。后续进入实现前如需补强，§9.3 可静态闭环项已在本轮补证（战斗选敌/240 回合、祖地细则、`num1/num2` 与五表定级、prefab 资源层齐全性、出生/驻颜绑定）；剩余仅 `lz_cs_nature` 字段语义、战斗残余边界、逐窗节点全量比对与真实运行表现等静态不可证项，保持未知。*