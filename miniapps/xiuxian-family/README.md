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

## 显示：竖屏 / 横屏窗口

游戏直接铺满整个 Mini App 窗口，不套 iframe 机身，也没有分辨率工具条。
方向由**宿主窗口自身尺寸**决定：竖屏 = 窗口窄而高（基准 430 × 932），横屏 = 窗口宽而矮（长短边对调），
按显示器可用区等比缩小。页面内的媒体查询断点（responsive.css 的 1024 / 720 / 360）因此按真实窗口宽度生效。

- 入口：设置 → 屏幕方向 → 竖屏 / 横屏；选择记在 localStorage 键 `xiuxian_window_orientation_v1`（与 `xxsj_` 存档分键无关）
- 仅独立窗口可用：内嵌在文件面板里时宿主不接受改尺寸，按钮置灰并给出说明；把 Mini App 弹出为独立窗口后再切
- 实现：`src/ui/shell/orientation.ts` 调 `window.miniapp.window.update({ width, height })`；manifest 的 `surface.window` 声明默认 430 × 932、minWidth 320（窗口不可缩到 430 以下就切不了竖屏）
- 打开时按上次选择恢复一次；宿主不支持该接口（旧宿主 / 浏览器直开）时静默跳过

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
