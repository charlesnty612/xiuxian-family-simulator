/**
 * 共享存档类型（P0 基座，只定结构不含业务公式）。
 * 字段与默认值依据原作 XXSJMotherm 默认对象（报告 §5.2）逐字录入；
 * 未定行结构用宽松行类型，后续业务任务按生成数据表收紧时在此集中修改。
 */
export interface RoleInfo1Row {
  id: number;
  tabId: number;
  xing: string;
  ming: string;
  sex: number;
  age: number;
  anji: number;
  zhuyan: number;
  peiou: number;
  child: number[];
  parent1: number;
  parent2: number;
  death: number;
  tianz: number;
  body: number;
  peak: number;
  stamp: number;
  jinjie: number;
  exp: number;
  flairId: number;
  liandan: number;
  zhifu: number;
  lianqi: number;
  stage: number;
  buwei: Record<string, number>;
  gongfaPos: number[];
  embryonic: number;
  hou: number;
  llid: number;
  [key: string]: unknown;
}

export interface RoleInfo2Row {
  id: number;
  att: number;
  hp: number;
  def: number;
  speed: number;
  bj_rate: number;
  bj_value: number;
  xx_rate: number;
  xx_value: number;
  ft_rate: number;
  ft_value: number;
  mm_rate: number;
  mm_value: number;
  pf_rate: number;
  [key: string]: unknown;
}

export interface RoleInfo3Row {
  id: number;
  baowu: Record<string, number>;
  gongfa: number[];
  gongfaAdd: Record<string, unknown>;
  exphd: number;
  expDay: number;
  lsUse: number;
  isXl: number;
  gasId: number;
  gatherId: number;
  dougieId: number;
  dongtianId: number;
  danX: number;
  danW: number;
  danG: number;
  wbch: number;
  wbjf: number;
  [key: string]: unknown;
}

export interface TableContainer<Row> {
  objs: Record<string, Row>;
  obj: Row;
  [key: string]: unknown;
}

export interface BaseState {
  gold: number;
  diamond: number;
  tuiyan: number;
  shenyuan: number;
  playCount: number;
  timeCount: number;
  roleCount: number;
  fatimeCount: number;
  openIcon: unknown[];
  year: number;
  month: number;
  day: number;
  sec: number;
  stopGame: boolean;
  duishouAdd: number;
  goldAdd: number;
  atkSpeed: number;
  duisNum: number;
  liesou: number;
  gmPack: number;
  PackKey: number;
  [key: string]: unknown;
}

export interface ConfigState {
  uid: string;
  defaultUrl: string;
  firstTime: number;
  versionNumber: string;
  strmp: string;
  loadingTxt: string;
  isOpenMusic: number;
  isOpenEffect: number;
  isOpenEffectEmot: number;
  guideId: number;
  loginCount: number;
  isPinFen: boolean;
  companyName: string;
  duihuanmaList: unknown[];
  checkTxt: number;
  outTime: number;
  onlineTime: number;
  qudao: number;
  openZc: number;
  [key: string]: unknown;
}

/** 43 分键的完整存档形状；每个键对应一整张分表的运行时对象。 */
export interface SaveData {
  sysId: number;
  config: ConfigState;
  base: BaseState;
  youjian: { arr1: unknown[]; arr2: unknown[]; [key: string]: unknown };
  epcmEven: { state: number[]; ecpm100: number; ecpm200: number; ecpm300: number; [key: string]: unknown };
  maJianli: Record<string, unknown>;
  yjIds: { objs: Record<string, { id: number; [key: string]: unknown }>; obj?: { id: number; [key: string]: unknown }; [key: string]: unknown };
  yindao: {
    yindaoArr: unknown[];
    yindao2: number;
    yindao3: number;
    yindao4: number;
    yindao5: number;
    yindao6: number;
    [key: string]: unknown;
  };
  shijiaInfo: {
    jzId: number;
    firstId: number;
    /** 字辈字（每项单个汉字）；旧档若存 number[]，读侧由 roster.readZibei 把非 string 视为缺字。 */
    zibei: string[];
    titId: number;
    impetus: number;
    sfbl: number;
    [key: string]: unknown;
  };
  baowuInfo: TableContainer<{ id: number; num: number; roleid: number[]; [key: string]: unknown }>;
  femaleRole: { objs: Record<string, { id: number; [key: string]: unknown }>; obj?: { id: number; [key: string]: unknown }; [key: string]: unknown };
  bloodFamily: { objs: Record<string, { id: number; [key: string]: unknown }>; obj?: { id: number; [key: string]: unknown }; [key: string]: unknown };
  embryonicRole: TableContainer<{ id: number; day: number; [key: string]: unknown }>;
  daiBelong: { objs: Record<string, number[]>; [key: string]: unknown };
  huodong: { info: unknown; infoRed: unknown[]; [key: string]: unknown };
  lilianInfo: TableContainer<{ id: number; pos: number[]; days: number; finish: number; [key: string]: unknown }> & { sort: number };
  zudiInfo: { state: number; arr: unknown[]; [key: string]: unknown };
  kfInfo: TableContainer<{ id: number; num: number; [key: string]: unknown }>;
  jzttInfo: { id: number; lv: number; exp: number; qwTime: number; swTime: number; [key: string]: unknown };
  roleInfo1: TableContainer<RoleInfo1Row>;
  roleInfo2: TableContainer<RoleInfo2Row>;
  roleInfo3: TableContainer<RoleInfo3Row>;
  sortType: {
    chanyeSort: number;
    baowuSort: number;
    baowufpSort: number;
    gongfaSort: number;
    gongfa_Sort: number;
    xianfengSort: number;
    xianfengfpSort: number;
    jmSort: number;
    sfSort: number;
    liandanSort: number;
    zhifuSort: number;
    baowuShow: Record<string, number>;
    baowuNotShow: Record<string, number>;
    [key: string]: unknown;
  };
  chanyInfo: TableContainer<{ id: number; count: number; lock: number[]; add: number; [key: string]: unknown }> & { rolelock: number[] };
  dsInfo1: TableContainer<{ id: number; state: number; qb: number; tcz: number; cs: number; tl: number; role: unknown[]; [key: string]: unknown }>;
  dsInfo2: TableContainer<{ id: number; state: number; qb: number; tcz: number; cs: number; tl: number; role: unknown[]; [key: string]: unknown }>;
  dsInfo3: TableContainer<{ id: number; state: number; qb: number; tcz: number; cs: number; tl: number; role: unknown[]; [key: string]: unknown }>;
  pmdInfo: { jjInfo: unknown[]; lsZc: number; lsAdd: number; lsCZc: number; lsCAdd: number; [key: string]: unknown };
  cjInfo: {
    lockCj: Record<string, number[]>;
    timeCj: Record<string, unknown>;
    stateCj: unknown[];
    zhibo: unknown[];
    [key: string]: unknown;
  };
  liandan: {
    danNum: number;
    danli: number;
    pos: unknown[];
    xlAdd: number;
    attAdd: number;
    defAdd: number;
    hpAdd: number;
    spAdd: number;
    [key: string]: unknown;
  };
  zhifu: {
    fuNum: number;
    fuli: number;
    pos: unknown[];
    attDes: number;
    defDes: number;
    hpDes: number;
    spDes: number;
    [key: string]: unknown;
  };
  teXing: {
    open: number;
    yuefen: number;
    state: number;
    count: number;
    cd1: number;
    time: number;
    openComment: number;
    endTime: number;
    award: string;
    state2: number;
    id: number;
    cd: number;
    [key: string]: unknown;
  };
  infoOt: { zyArr: number[]; qTime: number; [key: string]: unknown };
  roleInfo4: { roleSp: Record<string, string>; [key: string]: unknown };
  roleInfo5: { roleBGX: Record<string, unknown>; [key: string]: unknown };
  dazhenInfo: { lvArr: number[]; addArr: number[]; num: number; [key: string]: unknown };
  wubiInfo: { rank: unknown[]; role: unknown[]; wubirole: unknown[]; [key: string]: unknown };
  xFInfo: TableContainer<{ id: number; lv: number; num: number[]; [key: string]: unknown }>;
  gfInfo: TableContainer<{ id: number; lv: number; num: number[]; [key: string]: unknown }> & { rolelock: number[] };
  lingjiang: { award: number; now: number; [key: string]: unknown };
  qiandaoInfo: { dayy: number; award: number[]; award2: number[]; [key: string]: unknown };
  diMaiInfo: { id: number; lwid: number; [key: string]: unknown };
  tjshenwuInfo: {
    objs: Record<string, { id: number; you: number; [key: string]: unknown }>;
    obj: { id: number; you: number; [key: string]: unknown };
    1: number;
    2: number;
    3: number;
    [key: string]: unknown;
  };
}
