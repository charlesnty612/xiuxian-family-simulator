# 组件库使用说明（基座 · UI/UX 改造版）

> 适用范围：`src/ui/components/index.tsx` 导出的全部组件、`src/ui/assets/glyphs.tsx` 的线性图标、
> `src/ui/styles/components.css` 的工具类，以及 `src/ui/styles/tokens.css` 的令牌。
> 窗口域 Agent（成员 / 修炼 / 经营装备 / 对外战斗 / 系统）**只从这里取通用能力**，不要自绘按钮、卡片、空态、进度条。

## 0. 三条硬规矩

1. **标题条与关闭钮由窗口外壳统一渲染**（`src/ui/shell/WindowLayer.tsx`）。
   窗口内容**不得**再画 `<h2>标题</h2>` 和「关闭」按钮——外壳已经给了标题条、关闭钮和引导锚点。
   窗口根节点只负责内容：**不要**自带 `padding` / `overflow`（正文容器 `.wx-win-body` 已经提供内边距与滚动）。
2. **颜色、字号、圆角、阴影、边框只走 `--wx-*` 令牌**（见 `tokens.css`），样式写在自己域的
   `styles/win-*.css`（前缀 `.wx-mbr-` / `.wx-cul-` / `.wx-eco-` / `.wx-bat-` / `.wx-sys-`），
   **禁止**内联十六进制色值、禁止 emoji 图标、禁止改公共 `.wx-*` 类。
3. **反馈统一走 `toast()` / `confirmAction()`**（`src/ui/feedback/index.ts`），不要自绘确认框或提示条。

```ts
import { WxButton, Card, DescList, StatGrid, Progress, Tabs, Chip, ListItem,
         EmptyState, LockedState, Notice, StickyFooter, CostLabel, Badge, Drawer,
         Icon, ArtImg, Avatar, Glyph, formatNumber, formatPercent,
         type DescItem, type StatItem, type TabItem } from "../components/index.js";
```

## 1. 组件速查

| 组件 | 用途 | 关键 props |
|---|---|---|
| `WxButton` | 按钮 | `variant` `size` `block` `icon` `disabled` `disabledReason` `testId` `guideId` |
| `Icon` | 素材图标 | `art` `size` `alt` `fallbackGlyph`（缺图时改画统一占位图标） |
| `ArtImg` | 插图 | `art` `alt` |
| `Avatar` | 成员头像 | `role` `size` |
| `Glyph` | 统一线性图标 | `name` `size`（颜色跟随文字色） |
| `Tag` | 小标签 | `tone` |
| `Badge` | 角标 | `count` `max` `dot` `tone` `children` |
| `CostLabel` | 消耗展示 | `icon` `amount` `have`（不足自动标红并写「还差 N」） |
| `Card` | 纸面卡片 | `title` `icon` `extra` `actions` `tone` `padding` |
| `Section` | 可折叠分组 | `title` `extra` `collapsible` `defaultOpen` `open` `summary` |
| `DescList` | 描述列表 | `items: DescItem[]` `dense`（两列） |
| `StatGrid` | 关键指标 | `items: StatItem[]` `columns` |
| `Progress` | 进度条 | `value` `max` `label` `valueText` `showPercent` `tone` `size` |
| `Tabs` | 页签（受控） | `items` `value` `onChange` |
| `Chip` | 筛选片 | `selected` `onClick` `count` `icon` |
| `ListItem` | 列表行 | `avatarRole` `avatar` `icon` `title` `subtitle` `meta` `value` `action` `selected` `disabled` `disabledReason` `onClick` |
| `EmptyState` | 空态 | `title` `text` `description` `icon` `action` |
| `LockedState` | 锁定态 | `title` `reason` `condition`（可读解锁条件） |
| `Notice` | 内联提示 | `tone` `title` `action` `children` |
| `StickyFooter` | 底部操作区 | `hint` + 子按钮（最后一个 primary 贴右） |
| `Drawer` | 抽屉 | `open` `title` `onClose` `side` |
| `ScrollRegion` | 滚动区 | `className` `testId` |

## 2. 常用写法

### 按钮：主操作唯一、禁用要给原因

```tsx
<WxButton variant="primary" onClick={onSave}>保存</WxButton>            {/* 主操作：全窗只给一个 */}
<WxButton variant="secondary" onClick={onCancel}>取消</WxButton>         {/* 次操作（normal 也映射到这里） */}
<WxButton variant="ghost" onClick={onFilter}>筛选</WxButton>              {/* 最轻 */}
<WxButton variant="danger" onClick={onDelete}>删除</WxButton>             {/* 危险：描边深绯，不与主操作抢红 */}
<WxButton disabled disabledReason="灵石不足，还差 120">建造</WxButton>     {/* 原因作为按钮内一行小字，触屏可见 */}
<WxButton variant="primary" block size="lg" icon={iconForOpen(100001)}>开始</WxButton>
```

- 尺寸：`sm` / `md` / `lg`，**触控目标一律 ≥44px**（sm 只收字号与内边距）。
- 禁用**必须**给 `disabledReason`（触屏看不到 `title`）；给不出原因就别禁用，改用 `Notice` 说明。

### 首屏第一屏：最关心的 1–3 件事

```tsx
<StatGrid
  columns={2}
  items={[
    { label: "修为", value: formatNumber(exp), progress: { value: exp, max: need }, tone: "gold" },
    { label: "寿元", value: "128 / 300 年", tone: "good" },
  ]}
/>
```

### 属性表：次要信息分组或折叠

```tsx
<Card title="基础属性" icon={iconForOpen(100002)} extra={<Tag tone="jade">道基三层</Tag>}>
  <DescList dense items={[{ label: "灵根", value: "火 · 78" }, { label: "悟性", value: "210" }]} />
</Card>

<Section title="详细履历" extra="12 条" summary="最近一次：闭关突破成功">
  <DescList items={historyItems} />
</Section>
```

### 列表：头像 + 主副标题 + 右侧值/操作

```tsx
<ListItem
  avatarRole={memberRole(m)}
  title={m.name}
  meta={<Tag tone="gold">{realm}</Tag>}
  subtitle="48 岁 · 火灵根"
  value={formatNumber(m.exp)}
  onClick={() => ctx.open("roster.memberDetail", m.id)}
/>
```

### 空态 / 锁定态：给下一步

```tsx
<EmptyState title="库里还没有宝物" description="去「对外 · 祖地」探索可带回宝物。"
            action={{ label: "前往祖地", onClick: () => ctx.open("zudi.panel") }} />

<LockedState title="仙峰尚未开启" reason="需要家族声望达到 300"
             condition="再积累 120 声望后开启" />
```

### 消耗与结果

```tsx
<CostLabel icon={iconForResource(1)} amount={1200} have={data.props[1]?.num ?? 0} label="消耗" />
<Notice tone="warn" title="本次突破有 30% 概率失败">失败只损失一半修为。</Notice>
```

### 底部操作区：主操作在右

```tsx
<StickyFooter hint={<CostLabel icon={iconForResource(1)} amount={500} have={have} />}>
  <WxButton variant="secondary" onClick={ctx.close}>取消</WxButton>
  <WxButton variant="primary" onClick={onConfirm}>确认</WxButton>
</StickyFooter>
```

### 进度 / 页签 / 筛选

```tsx
<Progress value={cur} max={max} label="修为" showPercent tone="gold" />
<Tabs items={[{ key: "a", label: "全部" }, { key: "b", label: "已装备", badge: 3 }]} value={tab} onChange={setTab} />
<Chip selected={onlyMine} onClick={() => setOnlyMine(!onlyMine)} count="3/8">只看我的</Chip>
```

## 3. 图标

- 有素材的图标走素材层：`iconForOpen(id)` / `iconForTop()` / `iconForResource(1..5)` / `uiArt(key)`，用 `<Icon art={...} />` 渲染。
- 素材库里没有的界面语义小图标（锁、勾、箭头、提示、搜索、设置……）用 `<Glyph name="lock" />`；
  颜色跟随文字色，尺寸默认 18，**禁止 emoji**。
- 素材键可能查不到时，给 `Icon` 传 `fallbackGlyph`，缺图会改画统一线性图标而不是拿窗口底框顶替：

```tsx
<Icon art={iconForOpen(100004)} size={20} fallbackGlyph="star" />
```

可用 Glyph：`lock unlock check close chevron-down chevron-up chevron-right chevron-left arrow-right arrow-left
info warn error plus minus search zoom filter star clock user settings refresh bag empty`。

## 4. 数字与百分比（统一口径）

```ts
formatNumber(9876);      // "9,876"
formatNumber(12345);     // "1.2万"
formatNumber(123456789); // "1.2亿"
formatPercent(3, 4);     // "75%"
```

- 窗口内展示数值一律用 `formatNumber`（千分位 / 万 / 亿）；不要自己写 `toFixed` 或手拼单位。
- 进度百分比用 `Progress`（内部已按整数取整）或 `formatPercent`。
- 非有限数（NaN / Infinity）会被显示成 `0`，不要自己兜底。

## 5. 布局工具类（`components.css`）

| 类名 | 作用 |
|---|---|
| `.wx-stack` / `.wx-stack-sm` / `.wx-stack-lg` | 纵向堆叠，间距 md / sm / lg |
| `.wx-row` / `.wx-row-between` / `.wx-row-wrap` | 横向排列，可两端对齐 / 换行 |
| `.wx-grow` | 占满剩余空间 |
| `.wx-muted` | 弱提示小字 |
| `.wx-num` | 等宽数字 |

窗口根节点直接用 `<div className="wx-stack">` 组织分区即可，**不要**自己写 `display:flex` 骨架与间距。

## 6. 反馈

```ts
import { toast, confirmAction } from "../feedback/index.js";

toast("灵石不足，无法建造", "error");          // 3 秒自动消失，error 走 alert 角色
const ok = await confirmAction({ title: "删除邮件", body: "删除后不可恢复", danger: true, confirmLabel: "删除" });
if (!ok) return;
```

- 危险操作必须先 `confirmAction({ danger: true })`，不要直接执行。
- 不要自绘确认框；`FeedbackHost` 在 `App.tsx` 已挂载一次。

## 7. 样式归属

| 文件 | 归属 | 说明 |
|---|---|---|
| `styles/tokens.css` | 基座 | 唯一令牌来源，只放变量 |
| `styles/components.css` | 基座 | 公共组件 + 窗口外壳 + 工具类 |
| `styles/guide.css` / `styles/feedback.css` | 基座 | 引导层 / 反馈层 |
| `styles/win-member.css`（`.wx-mbr-`） | 域 A 成员 | 只能写本域类名 |
| `styles/win-cultivation.css`（`.wx-cul-`） | 域 B 修炼 | 同上 |
| `styles/win-economy.css`（`.wx-eco-`） | 域 C 经营/装备 | 同上 |
| `styles/win-battle.css`（`.wx-bat-`） | 域 D 对外/战斗 | 同上 |
| `styles/win-system.css`（`.wx-sys-`） | 域 E 系统 | 同上（旧 `systems.css` 遗留同前缀类，改造期不动） |

- 加载顺序（`src/main.tsx`）：`tokens → base → components → motion → shell → responsive → 旧域样式 → 五个 win-*.css → guide → feedback`。
  域样式可以覆盖通用组件默认值，但**不要**写会压过引导/反馈层的 z-index。
- 需要新组件时，放在自己域的目录里（如 `src/ui/windows/cultivation/`），用域前缀类名，不碰公共组件。
- 需要公共组件新增能力时，**不要**改 `src/ui/components/**`；把需求写进回传，由基座统一补。

## 8. 验收自查

- [ ] 没有内联十六进制色值、字号、圆角、阴影；没有 emoji。
- [ ] 窗口里没有自绘标题与关闭钮；根节点没有自带 padding / overflow。
- [ ] 每个窗口只有一个 `variant="primary"`；禁用的按钮都带 `disabledReason`。
- [ ] 列表/属性没有 20 行平铺：次要信息进 `Section`（可折叠）或 `DescList dense`。
- [ ] 空态有下一步引导；锁定态写了可读解锁条件。
- [ ] 数值用了 `formatNumber`；危险操作走了 `confirmAction({ danger: true })`。
- [ ] `data-testid` 与 `data-guide-id` 保持不变（引导锚点不要改名）。
