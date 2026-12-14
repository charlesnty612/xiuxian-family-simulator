# 修仙家族模拟器 (xiuxian-family) - P0 基座

React + TypeScript + Vite 纯前端本地工程。无后端、无账号、无网络依赖。
业务结算与 UI 解耦: 核心逻辑在 src/core, 不依赖 DOM (localStorage 仅一个适配器)。

## 运行

    npm install
    npm run dev        # 开发服务器 (根目录 index.html)
    npm run build      # 类型检查 + 构建到 miniapp/client
    npm run preview    # 预览构建产物
    npm test           # vitest 单元测试 (tests/unit)
    npm run typecheck

## 显示：可选分辨率（手机模拟器外壳）

桌面宽屏（视口 > 600px）下，入口默认渲染「工具条 + 手机机身 + iframe」：iframe 的宽高就是所选分辨率，
游戏内的媒体查询断点（responsive.css 的 1024 / 720 / 360）、vw / dvh、window.innerWidth 都按该尺寸生效。
业务窗口与样式文件未做任何改动。

- 工具条：分辨率预设（320×568 … 768×1024）/ 自定义宽高 / 横竖屏 / 缩放（适应窗口、100%）/ 刷新游戏
- 选择持久化在 localStorage 键 `xiuxian_emulator_view_v1`（与 `xxsj_` 存档分键无关），切换分辨率不重载游戏
- URL 开关：`?emulator=1` 强制启用，`?emulator=0` 关闭外壳直接全屏渲染游戏；`?frame=1` 表示处在 iframe 内
- 真机 / 触屏（hover:none + pointer:coarse）/ 窄屏一律直接全屏渲染游戏，不套外壳
- 实现：src/ui/emulator/EmulatorShell.tsx、src/ui/emulator/presets.ts、src/ui/styles/emulator.css，入口分流在 src/main.tsx

## 接口

- src/core/saveKeys.ts - 43 个 xxsj_ 分键名单 (SAVE_KEYS, SAVE_GAME_KEY)
- src/core/types.ts - SaveData 及各分表行类型
- src/core/defaultSave.ts - createDefaultSave(now): 默认新档工厂 (原作 XXSJMotherm 默认值逐字)
- src/core/saveStore.ts - SaveStore.load()/saveDirty()/clear(); mergeWithDefaults; applyCompatPatches (字段兼容补丁)
- src/core/storage.ts - KeyValueStorage 接口; MemoryStorage (测试); LocalStorageAdapter
- src/core/clock.ts - GameClock: 日/月/年 (30天/月, 12月/年); DayStepProvider 可注入步长表;
  RandomSource 可注入随机源 (src/core/random.ts createSeededRandom);
  pause/resume 多原因暂停集合; setAccelerated (等效两倍); tick(dtMs); advanceDays(n); restore(date) 读档恢复
- src/app/GameSession.ts - 装配层: loadFromStorage/newGame/start/pause/setAccelerated/advanceDays/flush;
  startAutosave() 0.3 秒脏检查轮询; getSaveStatus() 保存状态

## 尚未接入 (并行任务)

- src/data/generated/** 真实配置表 (lz_numcd 步长 20 档等): 时钟已留 DayStepProvider<'aliveCount'> 注入位
- 业务公式 (修炼/月账/事件等): 经 GameClock events (onDay/onMonthEnd/onYearEnd) 与 onDailyRoll 钩子接入
- 开局建人 (WKaishi1) 与一切业务窗口: 验收盘仅验证基座, 不含未完成按钮

## 说明

- 本包未发布; 发布由 Bunny 主对话统一处理
- miniapp/node/server.mjs 为宿主 Node 入口 (静态托管 miniapp/client), 不保存业务数据
