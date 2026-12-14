import type { SaveData } from "./types.js";

/**
 * 默认新档工厂：43 分键的对象与默认值逐字对应原作 XXSJMotherm
 * 静态默认对象（见 APK 分析中间产物 modules/XXSJMotherm.ts）。
 * 每次调用返回全新深拷贝对象，互不共享引用。
 * now 仅用于 config.firstTime/outTime，原作取 (new Date).valueOf()。
 */
export function createDefaultSave(now: number = Date.now()): SaveData {
  return {
    sysId: 0,
    config: {
      uid: "",
      defaultUrl: "",
      firstTime: now,
      versionNumber: "0,0,0",
      strmp: "",
      loadingTxt: "",
      isOpenMusic: 1,
      isOpenEffect: 1,
      isOpenEffectEmot: 1,
      guideId: 0,
      loginCount: 1,
      isPinFen: false,
      companyName: "",
      duihuanmaList: [],
      checkTxt: 1,
      outTime: now,
      onlineTime: 0,
      qudao: 99,
      openZc: 0,
    },
    base: {
      gold: 1000,
      diamond: 100,
      tuiyan: 0,
      // 新人礼：新档直接给 100k 神源（原作默认 0；仅改初始值，43 分键与其它默认值不动）。
      shenyuan: 100_000,
      playCount: 0,
      timeCount: 0,
      roleCount: 0,
      fatimeCount: 0,
      openIcon: [],
      year: 1,
      month: 1,
      day: 1,
      sec: 1,
      stopGame: true,
      duishouAdd: 0,
      goldAdd: 0,
      atkSpeed: 1,
      duisNum: 0,
      liesou: 0,
      gmPack: 0,
      PackKey: 0,
    },
    youjian: { arr1: [], arr2: [] },
    epcmEven: { state: [0, 0, 0, 0, 0, 0, 0, 0], ecpm100: 0, ecpm200: 0, ecpm300: 0 },
    maJianli: {},
    yjIds: { objs: {} },
    yindao: { yindaoArr: [], yindao2: 0, yindao3: 0, yindao4: 0, yindao5: 0, yindao6: 0 },
    shijiaInfo: { jzId: 1, firstId: 0, zibei: [], titId: 1, impetus: 0, sfbl: 100 },
    baowuInfo: { objs: {}, obj: { id: 0, num: 0, roleid: [] } },
    femaleRole: { objs: {} },
    bloodFamily: { objs: {} },
    embryonicRole: { objs: {}, obj: { id: 0, day: 300 } },
    daiBelong: {
      objs: {
        1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [], 8: [], 9: [], 10: [],
        11: [], 12: [], 13: [], 14: [], 15: [], 16: [], 17: [], 18: [], 19: [], 20: [],
      },
    },
    huodong: { info: [], infoRed: [] },
    lilianInfo: { objs: {}, obj: { id: 0, pos: [0, 0, 0], days: 0, finish: 0 }, sort: 3 },
    zudiInfo: { state: 0, arr: [] },
    kfInfo: { objs: {}, obj: { id: 0, num: 0 } },
    jzttInfo: { id: 0, lv: 1, exp: 0, qwTime: 0, swTime: 0 },
    roleInfo1: {
      objs: {},
      obj: {
        id: 0, tabId: 0, xing: "", ming: "", sex: 1, age: 0, anji: 0, zhuyan: 0,
        peiou: 0, child: [], parent1: 0, parent2: 0, death: 0, tianz: 0, body: 0,
        peak: 0, stamp: 0, jinjie: 0, exp: 0, flairId: 0, liandan: 0, zhifu: 0,
        lianqi: 0, stage: 0, buwei: {}, gongfaPos: [-1, -1, -1, -1, -1, -1],
        embryonic: 0, hou: 0, llid: 0,
      },
    },
    roleInfo2: {
      objs: {},
      obj: {
        id: 0, att: 0, hp: 0, def: 0, speed: 0, bj_rate: 0, bj_value: 0,
        xx_rate: 0, xx_value: 0, ft_rate: 0, ft_value: 0, mm_rate: 0,
        mm_value: 0, pf_rate: 0,
      },
    },
    roleInfo3: {
      objs: {},
      obj: {
        id: 0, baowu: {}, gongfa: [], gongfaAdd: {}, exphd: 0, expDay: 0,
        lsUse: 0, isXl: 1, gasId: 0, gatherId: 0, dougieId: 0, dongtianId: 0,
        danX: 0, danW: 0, danG: 0, wbch: 0, wbjf: 0,
      },
    },
    sortType: {
      chanyeSort: 1, baowuSort: 1, baowufpSort: 1, gongfaSort: 1, gongfa_Sort: 1,
      xianfengSort: 1, xianfengfpSort: 1, jmSort: 1, sfSort: 1, liandanSort: 1,
      zhifuSort: 1,
      baowuShow: { 1: 1, 2: 1, 3: 1, 4: 1 },
      baowuNotShow: { 1: 1, 2: 1, 3: 1, 4: 1 },
    },
    chanyInfo: { rolelock: [], objs: {}, obj: { id: 0, count: 0, lock: [], add: 0 } },
    dsInfo1: { objs: {}, obj: { id: 0, state: 0, qb: 0, tcz: 0, cs: 0, tl: 0, role: [] } },
    dsInfo2: { objs: {}, obj: { id: 0, state: 0, qb: 0, tcz: 0, cs: 0, tl: 0, role: [] } },
    dsInfo3: { objs: {}, obj: { id: 0, state: 0, qb: 0, tcz: 0, cs: 0, tl: 0, role: [] } },
    pmdInfo: { jjInfo: [], lsZc: 0, lsAdd: 0, lsCZc: 0, lsCAdd: 0 },
    cjInfo: { lockCj: { 1: [], 2: [], 3: [], 4: [] }, timeCj: {}, stateCj: [], zhibo: [] },
    liandan: { danNum: 0, danli: 0, pos: [], xlAdd: 0, attAdd: 0, defAdd: 0, hpAdd: 0, spAdd: 0 },
    zhifu: { fuNum: 0, fuli: 0, pos: [], attDes: 0, defDes: 0, hpDes: 0, spDes: 0 },
    teXing: {
      open: 0, yuefen: 91, state: 0, count: 0, cd1: 300, time: 0, openComment: 0,
      endTime: 0, award: "", state2: 0, id: 0, cd: 7200,
    },
    infoOt: { zyArr: [], qTime: 0 },
    roleInfo4: { roleSp: {} },
    roleInfo5: { roleBGX: {} },
    dazhenInfo: { lvArr: [0, 0, 0, 0], addArr: [0, 0, 0, 0], num: 0 },
    wubiInfo: { rank: [], role: [], wubirole: [] },
    xFInfo: { objs: {}, obj: { id: 0, lv: 1, num: [] } },
    gfInfo: { objs: {}, rolelock: [], obj: { id: 0, lv: 1, num: [] } },
    lingjiang: { award: 100, now: 0 },
    qiandaoInfo: {
      dayy: 1,
      award: [0, 0, 0, 0, 0, 0, 0, 0],
      award2: [0, 0, 0, 0, 0, 0, 0, 0],
    },
    diMaiInfo: { id: 1, lwid: 0 },
    tjshenwuInfo: { objs: {}, obj: { id: 0, you: 0 }, 1: 0, 2: 0, 3: 0 },
  };
}

export function cloneSaveData(data: SaveData): SaveData {
  return JSON.parse(JSON.stringify(data)) as SaveData;
}
