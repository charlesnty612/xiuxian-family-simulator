# 修仙家族模拟器 · UI/UX 改造规范（施工契约）

> 本文件是所有施工 Agent 的唯一口径来源。**开工前必须完整读完本文件。**
> 诊断依据见同目录 `UI-UX诊断与改造方案.md`，改造前截图见 `UI-UX诊断截图/`。

## 0. 已确认的决策

| 项 | 决策 |
|---|---|
| 范围 | 壳层 + **全部窗口**（约 60 个）全部按统一口径重做 |
| 导航 | 底部主栏 = 高频入口直出 + 「更多」抽屉 |
| 基准 | **竖屏 480×960 与横屏 960×480 两套布局都要优化**（宿主窗口尺寸，见 `src/ui/shell/orientation.ts`）；桌面浏览器按窗口实际尺寸自适应 |
| 不动 | `src/core` 结算逻辑、`src/data` 数据表、`art-assets` 美术素材、`public` |
| 风格 | 保留水墨国风、宣纸米底、金箔点缀；改造的是信息层级、组件语义与导航结构 |

## 1. 六条改造口径（每个窗口都必须满足）

1. **主信息前置**：玩家此刻最关心的 1–3 件事放首屏第一屏，其余往下排。
2. **次要信息分组或折叠**：不得出现 20 行以上无分组的字段平铺表。
3. **空态、锁定态、禁用原因显性化**：空态要有下一步引导；锁定态要写可读的解锁条件；禁用按钮的原因必须在界面上看得到（不能只写 `title`，触屏看不到）。
4. **主操作唯一且突出**：一个窗口只有一个主按钮（朱砂/金色），次操作降级，危险操作单独配色。
5. **不重复标题与关闭**：标题条与关闭钮由窗口外壳统一提供，窗口内容里**不得**再画同名标题和"关闭"按钮。
6. **只用统一组件与令牌**：禁止内联十六进制色值、字号、圆角；禁止自绘按钮样式；禁止用 emoji 当图标。

## 2. 硬性约束（所有 Agent）

- 保持窗口注册表不变：`*.registry.tsx` 的 `windows` 数组、窗口 `id`、`entry`（group/label/order/openId）、`layer`、`dismissible` 不得改动。
- 保持 `data-testid` 与 `data-guide-id` 不变（引导锚点与约 1000 个单测依赖它们）。新增元素可以加新的 testid。
- 反馈统一走现有通道：提示用 `toast()`、二次确认用 `confirmAction()`（`src/ui/feedback`），**不要**自绘确认框或提示条。
- 不执行 `npm run build`、`npm run dev`、任何 `git` 命令；类型检查统一用 `npx tsc --noEmit -p tsconfig.json`；单测用 `npx vitest run <路径>`。
- 只改自己负责的文件（见 §6）；需要公共组件新增能力时，写在回传里，由主控统一补，**不要**直接改公共文件。
- 数字展示统一：千分位；≥1 万用"万"、≥1 亿用"亿"（保留 1 位小数）；百分比保留整数。

## 3. 设计令牌（`src/ui/styles/tokens.css`，基座 Agent 负责）

保留现有 `--wx-*` 变量名与取值（其它线仍在用），在此基础上补齐：

- 语义色：`--wx-primary`（朱砂金，主操作）、`--wx-primary-ink`、`--wx-success`（青玉）、`--wx-warn`、`--wx-danger`、`--wx-disabled-bg` / `--wx-disabled-ink`。
- 字号：补 `--wx-font-2xs: 11px`；现有 xs/sm/md/lg/xl/title 保留。
- 间距：补 `--wx-space-2xs: 2px`、`--wx-space-2xl: 34px`。
- 布局常量：`--wx-topbar-h`、`--wx-nav-h`、`--wx-window-radius`、`--wx-sheet-max-h`、`--wx-z-window` / `--wx-z-popup` / `--wx-z-drawer` / `--wx-z-toast`。
- 规则：**组件与窗口的内联样式只允许写布局骨架**（display / flex / gap / padding / grid），颜色、字号、圆角、阴影、边框一律 `var(--wx-*)` 或类名。

## 4. 组件库（`src/ui/components/`，基座 Agent 负责）

现有导出 `Icon / ArtImg / Avatar / WxButton / Tag / EmptyState / ScrollRegion` **签名保持向后兼容**。在此基础上补齐下列组件，并写一份 `src/ui/components/USAGE.md`（每个组件一段可直接复制的用法示例，窗口 Agent 照它写）：

| 组件 | 用途 | 关键能力 |
|---|---|---|
| `WxButton` | 按钮 | `variant: primary \| secondary \| ghost \| danger`（原 `normal` 映射到 secondary）、`size: sm \| md \| lg`、`block`、`disabledReason`（禁用时在按钮下方显示原因小字） |
| `Card` | 纸面卡片 | 标题槽、内容区、可选操作区 |
| `Section` | 分组 | 标题 + 可折叠（默认展开） |
| `DescList` | 描述列表 | `items: {label, value, hint?, tone?}[]`，dense 模式两列，替代字段平铺表 |
| `StatGrid` | 关键指标 | 大数字 + 标签 + 可选进度 |
| `Progress` | 进度条 | value / max / 文案 / 百分比 |
| `Tabs` | 页签 | 受控、横向可滚、选中态明确 |
| `Chip` | 筛选与标签 | 选中态 |
| `ListItem` | 列表行 | 头像或图标 + 主标题 + 副标题 + 右侧值/操作；可选 selected / disabled |
| `EmptyState` | 空态 | 图标 + 文案 + 可选操作按钮 |
| `LockedState` | 锁定态 | 标题 + 锁定原因 + **可读**解锁条件 |
| `Notice` | 内联提示 | tone: info / success / warn / error |
| `StickyFooter` | 底部操作区 | 固定在窗口底部，主操作在右 |
| `CostLabel` | 消耗展示 | 资源图标 + 数量，不足时标红 |
| `Badge` | 角标 | 数字 / 状态 |
| `Drawer` | 抽屉 | 竖屏底部抽屉、横屏右侧面板（壳层"更多"与筛选共用） |

图标：统一走 `src/ui/assets`（`iconForOpen` / `iconForTop` / `iconForResource` / `uiArt`）。**禁止 emoji**；缺图时用统一占位图，不得留空。

## 5. 窗口外壳（`src/ui/shell/WindowLayer.tsx`，基座 Agent 负责）

- 标题条与关闭钮由外壳统一渲染，窗口内容不得重复。
- `WindowDescriptor` 新增可选 `size?: "sm" | "md" | "lg"`（默认 `md`），`registry.ts` 的校验同步放行。
  - **竖屏**：窗口贴底全宽（bottom sheet 形态，高 ≤ 88dvh），标题条 sticky，正文内滚，`StickyFooter` 固定底部。
  - **横屏**：居中，宽 `min(760px, 92vw)`，高 ≤ 92dvh。
- 正文容器统一提供内边距与滚动；窗口根节点只负责内容，不再自带 padding / overflow。
- 保留 Esc 关闭最上层可关闭窗口、保留全部 `data-testid`（`window-{id}` / `window-close-{id}` / `window-backdrop-{id}`）。
- 引导层（`src/ui/guide`）与反馈层（`src/ui/feedback`）的视觉一并重做：引导要有进度指示与"跳过本组"，toast 与确认框用统一纸面风格。

## 6. 分域与文件归属

**公共文件（只允许基座 / 壳层 Agent 改）**

| 归属 | 文件 |
|---|---|
| 基座 | `src/ui/styles/{tokens,base,components,motion,guide,feedback}.css`、`src/ui/components/**`、`src/ui/shell/{WindowLayer.tsx,types.ts,registry.ts}`、`src/ui/assets/**`、`src/ui/guide/**`、`src/ui/feedback/**`、`src/main.tsx` |
| 壳层 | `src/ui/App.tsx`、`src/ui/shell/` 其余文件、`src/ui/styles/{shell,responsive}.css`、新建的 `src/ui/shell/nav.ts` 等 |

**窗口域（每个域一个 Agent，域内文件独占）**

| 域 | 窗口文件 | 专属样式文件（类名前缀） |
|---|---|---|
| A 成员 | `roster.registry.tsx`、`MemberDetail.tsx`、`RenameWindow.tsx`、`StartWizard.tsx`、`ZhuyanWindow.tsx` | `styles/win-member.css`（`.wx-mbr-`） |
| B 修炼 | `cultivation.registry.tsx`、`GongfaWindow.tsx`、`PeakWindow.tsx`、`facility.registry.tsx`、`DimaiWindow.tsx`、`LingwenWindow.tsx`、`DazhenWindow.tsx`、`jiasu.registry.tsx`、`JiasuWindow.tsx` | `styles/win-cultivation.css`（`.wx-cul-`） |
| C 经营/装备 | `economy.registry.tsx`、`EstateWindow.tsx`、`KuFangWindow.tsx`、`ResourceWindow.tsx`、`TotemWindow.tsx`、`PrestigeWindow.tsx`、`liandan.registry.tsx`、`LiandanWindow.tsx`、`lianqi.registry.tsx`、`LianqiWindow.tsx`、`zhifu.registry.tsx`、`ZhifuWindow.tsx`、`baowu.registry.tsx`、`BaowuWindow.tsx` | `styles/win-economy.css`（`.wx-eco-`） |
| D 对外/战斗 | `duishou.registry.tsx`、`DuishouWindow.tsx`、`battle.registry.tsx`、`battleContract.ts`、`ZhandouWindow.tsx`、`src/ui/battle/**`、`lilian.registry.tsx`、`LilianWindow.tsx`、`wubi.registry.tsx`、`WubiWindow.tsx`、`zudi.registry.tsx`、`ZudiWindow.tsx`、`shenwu.registry.tsx`、`ShenwuWindow.tsx`、`events.registry.tsx`、`EventWindow.tsx`、`events/**`、`paiming.registry.tsx`、`PaimingWindow.tsx` | `styles/win-battle.css`（`.wx-bat-`） |
| E 系统 | `shell.registry.tsx`、`SettingsWindow.tsx`、`HelpWindow.tsx`、`NewFeatureWindow.tsx`、`OfflineWindow.tsx`、`qiandao.registry.tsx`、`QiandaoWindow.tsx`、`chengjiu.registry.tsx`、`ChengjiuWindow.tsx`、`youjian.registry.tsx`、`YoujianWindow.tsx`、`YoujianDetailWindow.tsx`、`qiankun.registry.tsx`、`QiankunWindow.tsx` | `styles/win-system.css`（`.wx-sys-`） |

- 五个专属样式文件由基座 Agent 预先建好并在 `src/main.tsx` 里导入；域 Agent 只在自己那个文件里写样式。
- 旧样式文件（`member-cultivation.css` / `economy.css` / `systems.css` / `battle.css`）改造期间**保持不动**，改造完成后由主控统一清理死规则。
- 域 Agent 需要新组件时，放在自己域的目录里（如 `src/ui/windows/cultivation/`），用域前缀类名，不碰公共组件。

## 7. 壳层改造要求（壳层 Agent）

### 7.1 顶栏
- **竖屏两行 / 横屏一行**：
  - 资源条：5 种资源（图标 + 数值，大数缩写），点击资源打开 `economy.resource` 说明窗；保留图腾·评价入口。
  - 时间条：日期 + 暂停/继续 + 加速（进行中显示剩余 mm:ss）。
  - 右上「更多」按钮：弹出菜单，含 签到 / 成就 / 邮件 / 排名 / 帮助 / 设置（图标 + 文字）。
- 删除：顶栏与时间条重复的暂停与加速；"时间流速：每天 x 秒""已载入存档 · 成员 N" 等调试文案（移入设置页）。

### 7.2 底部导航
- 主栏 5 槽：**成员 / 功法 / 产业 / 对手 / 更多**。槽位取自已解锁入口，优先级表写在 `src/ui/shell/nav.ts`；未解锁的高频入口不进主栏。
- 「更多」抽屉：**内容必须是竖排单列列表**，不要横排按钮网格（横排在 480 宽下会出现大片留白、按钮大小不一、锁图标与文字挤在一起，观感很差）。
  - 每一行：左侧图标 + 入口名称 + 右侧状态（已解锁留空或显示简短说明；未解锁整行灰显，并在右侧写**可读**解锁条件，不写"还需 N 月"，改写为"约 N 年后开启"或具体条件）。
  - 行高 ≥ 48px，整行可点；分组名作为小标题分隔（修炼 / 经营 / 对外 / 装备 / 成员 / 系统）。
  - 竖屏从底部升起（高 ≤ 80dvh，内部可滚动）；横屏从右侧滑出（宽 320–360px）。
- 引导指向的入口若在抽屉里，自动打开抽屉并滚动到该行（保持现有 focusAnchor 自动展开行为）。
- 旧的「分组按钮 + 浮层面板」形态整体废弃：不再有 6 个分组按钮，也不再有横向平铺的分组面板。
- 所有入口必须有图标。
- 保留 `data-testid="feature-bar"`、`feature-{id}`、`feature-group-*` 与 `data-guide-id` 锚点。

### 7.3 家谱
- 节点卡片：头像 + 姓名 + 境界标签 + 年龄/性别 + 状态角标（修炼中 / 受伤 / 已故 / 孕育中）+ 修为进度条；已故褪色。
- 空态与单人态单独设计，空态给出下一步引导按钮。
- 缩放工具条收进角落的可展开按钮组，不常驻遮挡内容。

## 8. 验收标准

- `npx tsc --noEmit -p tsconfig.json` 全绿；相关单测通过（与 UI 结构绑定的用例随改造更新，**不得**删除业务断言）。
- 竖屏 480×960 与横屏 960×480 各跑一轮：无横向溢出、无文字截断、触控目标 ≥44px、窗口正文可滚、底部操作区可见。
- 无 emoji 图标、无内联十六进制色值、无重复标题与重复关闭按钮。
- 每个窗口回传一句话："改造前 → 改造后"，并列出遗留问题。

## 9. 回传格式

每个 Agent 完工后回传：

1. 改动文件清单（相对 `miniapps/xiuxian-family` 的路径）。
2. 每个窗口的"改造前 → 改造后"一句话。
3. 未解决 / 需要主控决策的问题。
4. typecheck 与单测结果。

## 10. 基座交付后的补充约定（所有 Agent 必读）

基座已完成并通过验收（typecheck 通过、1017 条单测全绿），以下事实直接沿用：

- **窗口外壳已换类名**：`src/ui/shell/WindowLayer.tsx` 现在输出 `.wx-win*` 类；`shell.css` / `responsive.css` 里的 `.wx-shell-window*`、`.wx-shell-backdrop` 规则已无元素命中，由**壳层 Agent** 清理。
- **窗口内容不得再画标题与关闭钮**：关闭类引导锚点已由外壳承载，删掉自绘关闭钮不会丢引导。
- **`disabledReason` 渲染在按钮内部第二行**（根节点仍是 `<button>`，以兼容既有单测断言），不是按钮外的小字。
- **组件用法以 `src/ui/components/USAGE.md` 为准**，含图标、数字格式、反馈通道、样式归属与自查清单。
- **五个域样式文件已预建并在 `src/main.tsx` 导入**，域 Agent 只写自己那一个，不改 `main.tsx`。
- `EventWindow` 仍在用旧前缀 `.wx-mem-event`（样式在 `member-cultivation.css`），**D 域**改造时迁到 `.wx-bat-` 并写进 `win-battle.css`。
- 新增图标：`src/ui/assets/glyphs.tsx` 提供 25 个线性图标（`stroke=currentColor`），用于素材库没有的界面语义；窗口里**不得**再出现 emoji。
