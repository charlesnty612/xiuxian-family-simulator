/**
 * 存档分键语义（P0 基座）。
 * 依据《APK功能与实现分析.md》§5.1：原作静态字段 gameKey="xxsj_"，
 * 43 个分键 = gameKey + 分表名，整表 JSON.stringify 后单键落盘。
 * 本工程纯前端本地运行，键名与分表划分保持一致，便于后续业务任务接入。
 */
export const SAVE_GAME_KEY = "xxsj_" as const;

export const SAVE_KEYS = [
  "sysId",
  "config",
  "base",
  "youjian",
  "epcmEven",
  "maJianli",
  "yjIds",
  "yindao",
  "shijiaInfo",
  "baowuInfo",
  "femaleRole",
  "bloodFamily",
  "embryonicRole",
  "daiBelong",
  "huodong",
  "lilianInfo",
  "zudiInfo",
  "kfInfo",
  "jzttInfo",
  "roleInfo1",
  "roleInfo2",
  "roleInfo3",
  "sortType",
  "chanyInfo",
  "dsInfo1",
  "dsInfo2",
  "dsInfo3",
  "pmdInfo",
  "cjInfo",
  "liandan",
  "zhifu",
  "teXing",
  "infoOt",
  "roleInfo4",
  "roleInfo5",
  "dazhenInfo",
  "wubiInfo",
  "xFInfo",
  "gfInfo",
  "lingjiang",
  "qiandaoInfo",
  "diMaiInfo",
  "tjshenwuInfo",
] as const;

export type SaveKey = (typeof SAVE_KEYS)[number];

export function saveStorageKey(key: SaveKey): string {
  return SAVE_GAME_KEY + key;
}
