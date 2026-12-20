/* =========================================================
   幕间 MUJIAN — configuration
   ========================================================= */
(function () {
  'use strict';

  const SITE = {
    name: '逍遥',
    en: 'XIAOYAO',
    tagline: 'PRIVATE SCREENING ROOM',
    version: '1.0.0',
  };

  // Catalog data lives in a separate GitHub Pages repo so the main site and
  // the data each get their own 1GB Pages budget.
  const DATA_BASE = 'data/';

  const SOURCES = [
    {
      id: 'lz', name: '量子线路', short: '量子', en: 'LUMEN',
      api: 'https://lzzyapi.com/api.php/provide/vod/from/lzm3u8/at/json/',
      format: 'json', detail: 'ac=detail&ids=', timeout: 13000,
      color: '#c8ff3e', note: '主线路 · 响应快',
    },
    {
      id: 'ff', name: '非凡线路', short: '非凡', en: 'FLARE',
      api: 'http://ffzy.tv/api.php/provide/vod/from/ffm3u8/at/json/',
      format: 'json', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#ff7a45', note: '备用 · 画质稳',
    },
    {
      id: 'yy', name: '优质线路', short: '优质', en: 'QUALITY',
      api: 'https://api.yyzy-tv.vip/inc/ldg_api.php',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 22000,
      search: false, // 上游忽略 wd 参数，只会返回默认片库，搜索时跳过
      color: '#7dd3fc', note: '备用 · 老片多',
    },
    {
      id: 'hy', name: '虎牙线路', short: '虎牙', en: 'HUYA',
      api: 'https://www.huyaapi.com/api.php/provide/vod/from/hym3u8/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#ffb020', note: '新增 · 更新快',
    },
    {
      id: 'ry', name: '如意线路', short: '如意', en: 'RUYI',
      api: 'https://cj.rycjapi.com/api.php/provide/vod/from/rym3u8/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#8ee6c8', note: '新增 · 画质好',
    },
    {
      id: 'bd', name: '百度线路', short: '百度', en: 'BAIDU',
      api: 'https://api.apibdzy.com/api.php/provide/vod/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#c4b5fd', note: '新增 · 片库全',
    },
    {
      id: 'hh', name: '豪华线路', short: '豪华', en: 'LUXURY',
      api: 'https://hhzyapi.com/api.php/provide/vod/from/hhm3u8/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#f0abfc', note: '新增 · 直连 m3u8',
    },
    {
      id: 'sub', name: '速播线路', short: '速播', en: 'SUBO',
      api: 'https://subocj.com/api.php/provide/vod/from/subm3u8/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#7dd3fc', note: '新增 · 直连 m3u8',
    },
    {
      id: 'jy', name: '金鹰线路', short: '金鹰', en: 'JINYING',
      api: 'https://jyzyapi.com/provide/vod/from/jinyingm3u8/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#f472b6', note: '新增 · 片库全',
    },
    {
      id: 'bf', name: '暴风线路', short: '暴风', en: 'BAOFENG',
      api: 'https://apibfzy.com/api.php/provide/vod/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#60a5fa', note: '新增 · 片库全',
    },
    {
      id: 'kc', name: '快车线路', short: '快车', en: 'KUAICHE',
      api: 'https://caiji.kuaichezy.top/api.php/provide/vod/from/kcm3u8/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#fbbf24', note: '新增 · 直连 m3u8',
    },
    {
      id: 'mg', name: '芒果线路', short: '芒果', en: 'MANGO',
      api: 'https://caiji.mgzyapi.com/api.php/provide/vod/from/m3u8/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#fde047', note: '新增 · 直连 m3u8',
    },
    {
      id: 'zy', name: '360线路', short: '360', en: '360ZY',
      api: 'https://360zyzz.com/api.php/seaxml/vod/at/xml',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#34d399', note: '新增 · 直连 m3u8',
    },
    {
      id: 'jl', name: '巨量线路', short: '巨量', en: 'JULIANG',
      api: 'https://api.juliang.live/api/provide/vod/',
      format: 'json', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#fb923c', note: '新增 · 片库超大',
    },
    {
      id: 'mj', name: '母鸡线路', short: '母鸡', en: 'MUJI',
      api: 'https://mujiziyuan00.com/api.php/provide/vod/?at=xml',
      format: 'xml', detail: 'ac=detail&at=xml&ids=', timeout: 18000,
      color: '#f9a8d4', note: '新增 · 经典片库',
    },
    {
      id: 'yh', name: '樱花线路', short: '樱花', en: 'SAKURA',
      api: 'https://api.apiyhzy.com/api.php/provide/vod/',
      format: 'json', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#fb7fb3', note: '新增 · 更新快',
    },
    {
      id: 'wj', name: '无尽线路', short: '无尽', en: 'WUJIN',
      api: 'https://api.wujinapi.me/api.php/provide/vod/from/wjm3u8/at/xmlsea/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#a78bfa', note: '新增 · 片库全',
    },
    {
      id: 'uk', name: 'U酷线路', short: 'U酷', en: 'UKU',
      api: 'https://api.ukuapi88.com/api.php/provide/vod/from/ukm3u8/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#fb923c', note: '新增 · 直连 m3u8',
    },
    {
      id: 'gs', name: '光速线路', short: '光速', en: 'GUANGSU',
      api: 'https://api.guangsuapi.com/api.php/provide/vod/from/gsm3u8/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#f43f5e', note: '新增 · 直连 m3u8',
    },
  ];

  const SOURCE_MAP = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

  /* VIP 独立线路：不放进 SOURCES（不出现在线路菜单/公共片库/公共搜索），只注册到 SOURCE_MAP 供 VIP 专属页面和详情使用 */
  const VIP_SOURCE = {
    id: 'vip',
    name: '维密',
    short: '维密',
    en: 'WEIMI',
    color: '#c9a25e',
    api: 'https://api.weimizy.com/api.php/provide/vod/at/xml/',
    note: 'VIP 专属 · 维密片库',
    format: 'xml',
  };
  const VIP_SOURCE_2 = {
    id: 'vip2',
    name: '星夜线路',
    short: '星夜',
    en: 'XINGYE',
    color: '#8f7dff',
    api: 'https://xyezy.com/api.php/provide/vod/at/xml/',
    note: 'VIP 专属 · 星夜片库',
    format: 'xml',
  };
  const VIP_SOURCE_3 = {
    id: 'vip3',
    name: '奶香线路',
    short: '奶香',
    en: 'NAIXIANG',
    color: '#ff8a65',
    api: 'https://naixxzy.com/api.php/provide/vod/at/xml/',
    note: 'VIP 专属 · 奶香片库',
    format: 'xml',
  };
  const VIP_SOURCE_4 = {
    id: 'vip4',
    name: '玉兔',
    short: '玉兔',
    en: 'YUTU',
    color: '#5ec8f2',
    api: 'https://apiyutu.com/api.php/Seacms/vod/',
    note: 'VIP 专属 · 玉兔片库',
    format: 'xml',
  };
  const VIP_SOURCE_5 = {
    id: 'vip5',
    name: '奥斯卡',
    short: '奥斯卡',
    en: 'OSCAR',
    color: '#e05a6b',
    api: 'https://aosikazy.com/api.php/provide/vod/?ac=list',
    note: 'VIP 专属 · 奥斯卡片库',
    format: 'json',
  };
  const VIP_SOURCE_6 = {
    id: 'vip6',
    name: '杏吧',
    short: '杏吧',
    en: 'XINGBA',
    color: '#f472b6',
    api: 'http://sex8zy.com/api.php/provide/vod/',
    note: 'VIP 专属 · 杏吧片库',
    format: 'json',
    origin: 'https://xiaoyao-vip6.pages.dev',
  };
  const VIP_SOURCE_7 = {
    id: 'vip7',
    name: '黑料',
    short: '黑料',
    en: 'HEILIAO',
    color: '#a3e635',
    api: 'https://www.heiliaozyapi.com/api.php/provide/vod/',
    note: 'VIP 专属 · 黑料片库',
    format: 'json',
    origin: 'https://xiaoyao-vip7.pages.dev',
  };
  const VIP_SOURCE_8 = {
    id: 'vip8',
    name: '嘿嘿',
    short: '嘿嘿',
    en: 'HEIHEI',
    color: '#f97316',
    api: 'https://api.heiapi.cc/api.php/provide/vod/?ac=list',
    note: 'VIP 专属 · 嘿嘿片库',
    format: 'json',
    origin: 'https://xiaoyao-vip8.pages.dev',
  };
  const VIP_SOURCE_9 = {
    id: 'vip9',
    name: '精品98',
    short: '精品98',
    en: 'JP98',
    color: '#ec4899',
    api: 'https://jp98.vip/api.php/provide/vod/at/xml',
    note: 'VIP 专属 · 精品98片库',
    format: 'xml',
    origin: 'https://xiaoyao-vip9.pages.dev',
  };
  const VIP_SOURCE_10 = {
    id: 'vip10',
    name: '红楼',
    short: '红楼',
    en: 'HONGLOU',
    color: '#8b5cf6',
    api: 'https://www.hlzy.my/api.php/provide/vod/at/xml',
    note: 'VIP 专属 · 红楼片库',
    format: 'xml',
    origin: 'https://xiaoyao-vip10.pages.dev',
  };
  const VIP_SOURCE_11 = {
    id: 'vip11',
    name: '极品',
    short: '极品',
    en: 'JIPIN',
    color: '#14b8a6',
    api: 'https://jipinvip1.com/api.php/provide/vod/at/xml',
    note: 'VIP 专属 · 极品片库',
    format: 'xml',
    origin: 'https://xiaoyao-vip11.pages.dev',
  };
  const VIP_SOURCE_12 = {
    id: 'vip12',
    name: '番茄',
    short: '番茄',
    en: 'FANQIE',
    color: '#ef4444',
    api: 'https://fqzy.me/api.php/provide/vod/at/xml',
    note: 'VIP 专属 · 番茄片库',
    format: 'xml',
    origin: 'https://xiaoyao-vip12.pages.dev',
  };
  const VIP_SOURCE_13 = {
    id: 'vip13',
    name: '黄色仓库',
    short: '黄色仓库',
    en: 'HSCK',
    color: '#eab308',
    api: 'https://hsckzy888.com/api.php/provide/vod/from/hsckm3u8/at/xmlsea/',
    note: 'VIP 专属 · 黄色仓库片库',
    format: 'json',
    origin: 'https://xiaoyao-vip13.pages.dev',
  };
  const VIP_SOURCE_14 = {
    id: 'vip14',
    name: '小鸡',
    short: '小鸡',
    en: 'XIAOJI',
    color: '#0ea5e9',
    api: 'https://api.xjzyapi.com/provide/vod',
    note: 'VIP 专属 · 小鸡片库',
    format: 'json',
    origin: 'https://xiaoyao-vip14.pages.dev',
  };
  const VIP_SOURCE_15 = {
    id: 'vip15',
    name: '老色p',
    short: '老色p',
    en: 'LAOSEP',
    color: '#d946ef',
    api: 'https://apilsbzy1.com/api.php/provide/vod/at/xml',
    note: 'VIP 专属 · 老色p片库',
    format: 'xml',
    origin: 'https://xiaoyao-vip15.pages.dev',
  };
  const VIP_SOURCE_16 = {
    id: 'vip16',
    name: '155',
    short: '155',
    en: 'API155',
    color: '#f43f5e',
    api: 'https://155api.com/api.php/provide/vod/at/xml',
    note: 'VIP 专属 · 155片库',
    format: 'xml',
    origin: 'https://xiaoyao-vip16.pages.dev',
  };
  const VIP_LINES = [VIP_SOURCE, VIP_SOURCE_2, VIP_SOURCE_3, VIP_SOURCE_4, VIP_SOURCE_5, VIP_SOURCE_6, VIP_SOURCE_7, VIP_SOURCE_8, VIP_SOURCE_9, VIP_SOURCE_10, VIP_SOURCE_11, VIP_SOURCE_12, VIP_SOURCE_13, VIP_SOURCE_14, VIP_SOURCE_15, VIP_SOURCE_16];
  VIP_LINES.forEach((s) => { SOURCE_MAP[s.id] = s; });
  const VIP = {
    source: VIP_SOURCE,
    lines: VIP_LINES,
    origin: 'https://xiaoyao-vip-2ud.pages.dev',
    authKey: 'xy.vip.session.v1',
    recentKey: 'xy.vip.searches.v1',
    accountB64: 'MTIzNDU2',
    passwordB64: 'MTIzNDU2',
    sessionDays: 7,
  };

  const CATEGORIES = [
    { key: 'all', name: '全部', en: 'ALL', ids: { lz: [], ff: [], yy: [], hy: [], ry: [], bd: [], hh: [], jy: [], bf: [], kc: [], mg: [], zy: []}, subs: [] },
    {
      key: 'movie', name: '电影', en: 'FILMS',
      ids: { lz: [6, 7, 8, 9, 10, 11, 12, 20, 34], ff: [6, 7, 8, 9, 10, 11, 12, 20, 34], yy: [5, 6, 7, 8, 9, 10, 11, 61], hy: [8, 9,10,11,12,13,14,15,16,23,31], ry: [6,7,8,9,10,11,12,20,45,47], bd: [6,7,8,9,10,11,12,39,55], hh: [2,8,9,10,11,12,13,14,15,23,34,35,36,37,39], jy: [2,8,9,10,11,12,13,14,15], bf: [20,21,22,23,24,25,26,27,28,29], kc: [6,7,8,9,10,11,12,55,56,57,58,59,60,62,70,71], mg: [20,25,26,27,28,29,30,31,58,61,69,70,71,81,83] , zy: [1,5,6,7,8,9,10,11,12,20,21,22,23,24,25,26,28,43,45]},
      subs: [
        { key: 'action', name: '动作片', en: 'ACTION', ids: { lz: [6], ff: [6], yy: [5], hy: [9], ry: [6], bd: [6], hh: [9], jy: [9], bf: [21], kc: [6], mg: [25], zy: [6]} },
        { key: 'comedy', name: '喜剧片', en: 'COMEDY', ids: { lz: [7], ff: [7], yy: [6], hy: [11], ry: [7], bd: [7], hh: [11], jy: [11], bf: [22], kc: [7], mg: [26], zy: [7]} },
        { key: 'romance', name: '爱情片', en: 'ROMANCE', ids: { lz: [8], ff: [8], yy: [7], hy: [10], ry: [8], bd: [8], hh: [10], jy: [10], bf: [25], kc: [8], mg: [27], zy: [8]} },
        { key: 'scifi', name: '科幻片', en: 'SCI-FI', ids: { lz: [9], ff: [9], yy: [8], hy: [12], ry: [9], bd: [9], hh: [12], jy: [12], bf: [24], kc: [9], mg: [28], zy: [9]} },
        { key: 'horror', name: '恐怖片', en: 'HORROR', ids: { lz: [10], ff: [10], yy: [9], hy: [13], ry: [10], bd: [10], hh: [13], jy: [13], bf: [23], kc: [10], mg: [29], zy: [10]} },
        { key: 'drama', name: '剧情片', en: 'DRAMA', ids: { lz: [11], ff: [11], yy: [10], hy: [14], ry: [11], bd: [11], hh: [14], jy: [14], bf: [26], kc: [11], mg: [30], zy: [11]} },
        { key: 'war', name: '战争片', en: 'WAR', ids: { lz: [12], ff: [12], yy: [11], hy: [15], ry: [12], bd: [12], hh: [15], jy: [15], bf: [27], kc: [12], mg: [31], zy: [12]} },
        { key: 'docfilm', name: '纪录电影', en: 'DOC FILM', ids: { lz: [20], ff: [20], yy: [20], hy: [16], ry: [20], bd: [], hh: [], jy: [], bf: [28], kc: [], mg: [], zy: []} },
        { key: 'animation', name: '动画电影', en: 'ANIMATION', ids: { lz: [49], ff: [49], yy: [41], hy: [23], ry: [47], bd: [39], hh: [23], jy: [23], bf: [], kc: [], mg: [], zy: []} },
        { key: 'ethic', name: '伦理片', en: 'ETHIC', ids: { lz: [34], ff: [34], yy: [61], hy: [8], ry: [], bd: [55], hh: [8], sub: [22], jy: [8], bf: [29], kc: [55,56,57,58,59,60], mg: [69,70,71,83], zy: [5]} },
      ],
    },
    {
      key: 'tv', name: '剧集', en: 'SERIES',
      ids: { lz: [13,14,15,16,21,22,23,24], ff: [13, 14, 15, 16, 21, 22, 23, 24], yy: [2, 12, 13, 14, 15, 16, 17, 18, 54], hy: [3,4,5,6,7,20,28], ry: [13,14,15,16,21,22,23,24], bd: [13,14,15,16,17,18,19,23], hh: [3,4,5,6,7,20,28], jy: [3,4,5,6,7,20,28], bf: [30,31,32,33,34,35,36,37,38], kc: [13,14,15,16,17,18,19,23,72], mg: [21,33,34,35,36,37,38,39,40,82] , zy: [2,13,14,15,16,30,31,32,33]},
      subs: [
        { key: 'mainland', name: '大陆剧', en: 'MAINLAND', ids: { lz: [13], ff: [13], yy: [12], hy: [20], ry: [13], bd: [13], hh: [20], jy: [20], bf: [31], kc: [13], mg: [33], zy: [13]} },
        { key: 'hktw', name: '港台剧', en: 'HK / TW', ids: { lz: [14, 21], ff: [14, 21], yy: [13, 16], hy: [4,28], ry: [14,21], bd: [17,18], hh: [4,28], jy: [4,28], bf: [33,35], kc: [17,18], mg: [34,37], zy: [14,30]} },
        { key: 'jpk', name: '日韩剧', en: 'JP / KR', ids: { lz: [15, 22], ff: [15, 22], yy: [14, 18], hy: [5,6], ry: [15,22], bd: [15,16], hh: [5,6], jy: [5,6], bf: [34,36], kc: [15,16], mg: [35,38], zy: [15,31]} },
        { key: 'western', name: '欧美剧', en: 'US / EU', ids: { lz: [16], ff: [16], yy: [15], hy: [3], ry: [16], bd: [14], hh: [3], jy: [3], bf: [32], kc: [14], mg: [36], zy: [16]} },
        { key: 'thai', name: '泰国剧', en: 'THAI', ids: { lz: [24], ff: [24], yy: [17], hy: [7], ry: [24], bd: [19], hh: [7], jy: [7], bf: [38], kc: [19], mg: [40], zy: [33]} },
        { key: 'overseas', name: '海外剧', en: 'OVERSEAS', ids: { lz: [23], ff: [23], yy: [54], hy: [], ry: [23], bd: [23], hh: [], jy: [], bf: [37], kc: [23], mg: [39], zy: [32]} },
      ],
    },
    {
      key: 'variety', name: '综艺', en: 'VARIETY',
      ids: { lz: [25,26,27,28], ff: [25, 26, 27, 28], yy: [62, 63, 64, 65], hy: [38,39,40,41], ry: [25,26,27,28], bd: [25,26,27,28], hh: [27,30,31,32,33], jy: [36,37,38,39], bf: [45,46,47,48,49], kc: [25,26,27,28,47], mg: [22,41,42,43,44,62] , zy: [3,34,35,36,37]},
      subs: [
        { key: 'mainland', name: '大陆综艺', en: 'MAINLAND', ids: { lz: [25], ff: [25], yy: [62], hy: [38], ry: [25], bd: [25], hh: [30], jy: [36], bf: [46], kc: [25], mg: [41], zy: [34]} },
        { key: 'hktw', name: '港台综艺', en: 'HK / TW', ids: { lz: [26], ff: [26], yy: [63], hy: [40], ry: [26], bd: [27], hh: [32], jy: [38], bf: [47], kc: [27], mg: [42], zy: [35]} },
        { key: 'jpk', name: '日韩综艺', en: 'JP / KR', ids: { lz: [27], ff: [27], yy: [64], hy: [39], ry: [27], bd: [26], hh: [31], jy: [37], bf: [48], kc: [26], mg: [43], zy: [36]} },
        { key: 'western', name: '欧美综艺', en: 'US / EU', ids: { lz: [28], ff: [28], yy: [65], hy: [41], ry: [28], bd: [28], hh: [33], jy: [39], bf: [49], kc: [28], mg: [44], zy: [37]} },
      ],
    },
    {
      key: 'anime', name: '动漫', en: 'ANIME',
      ids: { lz: [29,30,31,32,33,52], ff: [4, 29, 30, 31, 32, 33], yy: [41, 66, 67, 68, 69, 70, 117], hy: [24,25,26,50], ry: [29,30,31,32,33], bd: [29,30,31], hh: [24,25,26,53], jy: [23,24,25,26,48], bf: [39,40,41,42,43,44,50,68], kc: [29,30,31,39,44,45,63,75], mg: [23,45,46,47,48,49,60,72] , zy: [4,29,38,39,40]},
      subs: [
        { key: 'domestic', name: '国产动漫', en: 'CN', ids: { lz: [29], ff: [29], yy: [66], hy: [24], ry: [29], bd: [29], hh: [24], jy: [24], bf: [40], kc: [29], mg: [45], zy: [38]} },
        { key: 'jpk', name: '日韩动漫', en: 'JP / KR', ids: { lz: [30], ff: [30], yy: [67], hy: [25], ry: [30], bd: [30], hh: [25], jy: [25], bf: [41], kc: [30], mg: [46], zy: [40]} },
        { key: 'western', name: '欧美动漫', en: 'US / EU', ids: { lz: [31], ff: [31], yy: [68], hy: [26], ry: [31], bd: [31], hh: [26], jy: [26], bf: [42], kc: [31], mg: [47], zy: [39]} },
        { key: 'hktw', name: '港台动漫', en: 'HK / TW', ids: { lz: [32], ff: [32], yy: [69], hy: [], ry: [32], bd: [], hh: [], jy: [], bf: [43], kc: [44], mg: [48], zy: []} },
        { key: 'overseas', name: '海外动漫', en: 'OVERSEAS', ids: { lz: [33], ff: [33], yy: [70], hy: [], ry: [33], bd: [], hh: [], jy: [], bf: [44], kc: [45], mg: [49], zy: []} },
        { key: 'ai', name: 'AI漫剧', en: 'AI COMIC', ids: { lz: [52], ff: [], yy: [117], hy: [50], ry: [], bd: [], hh: [53], jy: [48], bf: [68], kc: [], mg: [60], zy: []} },
      ],
    },
    { key: 'doc', name: '纪录', en: 'DOCS', ids: { lz: [20], ff: [20], yy: [20], hy: [16], ry: [20], bd: [], hh: [16], jy: [16], bf: [28], kc: [20,74], mg: [64], zy: [27]}, subs: [] },
    {
      key: 'short', name: '短剧', en: 'SHORTS',
      ids: { lz: [46], ff: [36], yy: [83], hy: [42,43,44,45,46,47,48], ry: [46], bd: [54], hh: [45,46,47,48,49,50,51], jy: [40,41,42,43,44,45,46], bf: [58,59,60,61,62,63,64,65,66], kc: [54,64,65,66,67,68,69], mg: [24,50,51,52,53,54,55,56,57,59,63,76,77,78,79,80] , zy: [46,47,48,49,50,51,52,53]},
      subs: [],
    },
    {
      key: 'sports', name: '体育', en: 'SPORTS',
      ids: { lz: [36, 37, 38, 39, 40], ff: [], yy: [], hy: [29,32,33,35], ry: [37,38,39], bd: [48], hh: [40,41,42,43,44], jy: [29,32,33,34,35], bf: [53,54,55,56,57], kc: [49,50], mg: [] , zy: [17,18,41,42]},
      subs: [
        { key: 'football', name: '足球', en: 'FOOTBALL', ids: { lz: [37], ff: [], yy: [], hy: [32], ry: [37], bd: [], hh: [41], jy: [32], bf: [54], kc: [50], mg: [], zy: [41]} },
        { key: 'basketball', name: '篮球', en: 'BASKETBALL', ids: { lz: [38], ff: [], yy: [], hy: [33], ry: [38], bd: [], hh: [42], jy: [33], bf: [55], kc: [49], mg: [], zy: [18,42]} },
        { key: 'tennis', name: '网球', en: 'TENNIS', ids: { lz: [39], ff: [], yy: [], hy: [], ry: [39], bd: [], hh: [], jy: [], bf: [56], kc: [], mg: [], zy: []} },
        { key: 'snooker', name: '斯诺克', en: 'SNOOKER', ids: { lz: [40], ff: [], yy: [], hy: [], ry: [], bd: [], hh: [], jy: [], bf: [57], kc: [], mg: [], zy: []} },
      ],
    },
  ];
  const CAT_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

  // 巨量线路(jl) 分类类型ID（API ac=list）：电影 1/101-122/190-199，剧集 2/201-299，动漫 3/301-399/701，综艺 4/401-499，短剧 5/501-599，体育 6/601-605
  const JL_IDS = {
    all: [],
    movie: {
      ids: [1, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 122, 190, 191, 192, 199, 306],
      subs: {
        action: [101, 111], comedy: [102], romance: [103], scifi: [104, 110], horror: [105],
        drama: [106, 107, 108, 109, 113, 114, 117, 118, 119, 120], war: [112],
        docfilm: [115], animation: [116, 306], ethic: [190, 191],
      },
    },
    tv: {
      ids: [2, 201, 202, 203, 204, 205, 206, 207, 299],
      subs: { mainland: [201], hktw: [202, 203], jpk: [204, 205], western: [206], thai: [207], overseas: [] },
    },
    variety: {
      ids: [4, 401, 402, 403, 404, 405, 406, 407, 499],
      subs: { mainland: [401], hktw: [402, 403], jpk: [404, 405], western: [406] },
    },
    anime: {
      ids: [3, 301, 302, 303, 304, 305, 307, 399, 701],
      subs: { domestic: [301], jpk: [302, 304], western: [303], hktw: [], overseas: [], ai: [701] },
    },
    short: { ids: [5, 501, 502, 503, 504, 505, 506, 590, 599], subs: {} },
    sports: {
      ids: [6, 601, 602, 603, 604, 605],
      subs: { football: [601], basketball: [602], tennis: [605], snooker: [603] },
    },
    doc: { ids: [208], subs: {} },
  };
  CATEGORIES.forEach((c) => {
    const conf = JL_IDS[c.key];
    if (!conf) return;
    c.ids = c.ids || {};
    c.ids.jl = Array.isArray(conf) ? conf : conf.ids;
    (c.subs || []).forEach((sub) => {
      sub.ids = sub.ids || {};
      sub.ids.jl = (conf.subs && conf.subs[sub.key]) || [];
    });
  });

  // 母鸡线路(mj) 分类类型ID（API ac=list&at=xml）：电影 1/6-23/39，剧集 2/13-19，综艺 3/25-60，动漫 4/29-61，短剧 5/62-69
  const MJ_IDS = {
    all: [],
    movie: {
      ids: [1, 6, 7, 8, 9, 10, 11, 12, 20, 23, 39],
      subs: {
        action: [6], comedy: [7], romance: [8], scifi: [9], horror: [10], drama: [11], war: [12],
        docfilm: [], animation: [39], ethic: [],
      },
    },
    tv: {
      ids: [2, 13, 14, 15, 16, 17, 18, 19],
      subs: { mainland: [13], hktw: [17, 18], jpk: [15, 16], western: [14], thai: [19], overseas: [] },
    },
    variety: {
      ids: [3, 25, 26, 27, 28, 55, 60],
      subs: { mainland: [25], hktw: [27, 60], jpk: [26, 55], western: [28] },
    },
    anime: {
      ids: [4, 29, 30, 31, 44, 61],
      subs: { domestic: [29, 61], jpk: [30, 31], western: [44], hktw: [], overseas: [], ai: [] },
    },
    short: { ids: [5, 62, 63, 64, 69], subs: {} },
    sports: { ids: [], subs: {} },
    doc: { ids: [], subs: {} },
  };
  CATEGORIES.forEach((c) => {
    const conf = MJ_IDS[c.key];
    if (!conf) return;
    c.ids = c.ids || {};
    c.ids.mj = Array.isArray(conf) ? conf : conf.ids;
    (c.subs || []).forEach((sub) => {
      sub.ids = sub.ids || {};
      sub.ids.mj = (conf.subs && conf.subs[sub.key]) || [];
    });
  });

  // 樱花线路(yh) 分类类型ID（API ac=list）：电影 1/6-12/20/22/34，剧集 2/13-16/23-25，综艺 3/26-29，动漫 4/30-33，纪录 21
  const YH_IDS = {
    all: [],
    movie: {
      ids: [1, 6, 7, 8, 9, 10, 11, 12, 20, 22, 34],
      subs: {
        action: [6], comedy: [7], romance: [8], scifi: [9], horror: [10], drama: [11, 20], war: [12],
        docfilm: [], animation: [22], ethic: [34],
      },
    },
    tv: {
      ids: [2, 13, 14, 15, 16, 23, 24, 25],
      subs: { mainland: [13], hktw: [14, 15], jpk: [16, 23], western: [24], thai: [], overseas: [25] },
    },
    variety: {
      ids: [3, 26, 27, 28, 29],
      subs: { mainland: [26], hktw: [28], jpk: [27], western: [29] },
    },
    anime: {
      ids: [4, 30, 31, 32, 33],
      subs: { domestic: [30], jpk: [31], western: [32], hktw: [], overseas: [33], ai: [] },
    },
    short: { ids: [], subs: {} },
    sports: { ids: [], subs: {} },
    doc: { ids: [21], subs: {} },
  };
  CATEGORIES.forEach((c) => {
    const conf = YH_IDS[c.key];
    if (!conf) return;
    c.ids = c.ids || {};
    c.ids.yh = Array.isArray(conf) ? conf : conf.ids;
    (c.subs || []).forEach((sub) => {
      sub.ids = sub.ids || {};
      sub.ids.yh = (conf.subs && conf.subs[sub.key]) || [];
    });
  });

  // 无尽线路(wj) 分类类型ID（API ac=list）：电影 1/6-12/20/32-36/40/46-52/60，剧集 2/13-16/22-24/37/61，综艺 3/25-28/44，动漫 4/29-31/42/43/53，短剧 41/54-59/62-64，体育 38/39/45，纪录 21
  const WJ_IDS = {
    all: [],
    movie: {
      ids: [1, 6, 7, 8, 9, 10, 11, 12, 20, 32, 33, 34, 35, 36, 46, 47, 48, 49, 50, 51, 52, 60],
      subs: {
        action: [6],
        comedy: [7],
        romance: [8],
        scifi: [9],
        horror: [10],
        drama: [11],
        war: [12],
        docfilm: [],
        animation: [33],
        ethic: [20, 47, 48, 49, 50, 51, 52]
      },
    },
    tv: {
      ids: [2, 13, 14, 15, 16, 22, 23, 24, 37, 61],
      subs: {
        mainland: [13],
        hktw: [14, 15],
        jpk: [22, 23],
        western: [16, 61],
        thai: [37],
        overseas: [24]
      },
    },
    variety: {
      ids: [3, 25, 26, 27, 28, 44],
      subs: {
        mainland: [25],
        hktw: [27],
        jpk: [26],
        western: [28]
      },
    },
    anime: {
      ids: [4, 29, 30, 31, 42, 43, 53],
      subs: {
        domestic: [29],
        jpk: [30],
        western: [31],
        hktw: [42],
        overseas: [43],
        ai: []
      },
    },
    short: { ids: [41, 54, 55, 56, 57, 58, 59, 62, 63, 64], subs: {} },
    sports: {
      ids: [38, 39, 45],
      subs: {
        football: [45],
        basketball: [39],
        tennis: [],
        snooker: []
      },
    },
    doc: { ids: [21], subs: {} }
  };
  CATEGORIES.forEach((c) => {
    const conf = WJ_IDS[c.key];
    if (!conf) return;
    c.ids = c.ids || {};
    c.ids.wj = Array.isArray(conf) ? conf : conf.ids;
    (c.subs || []).forEach((sub) => {
      sub.ids = sub.ids || {};
      sub.ids.wj = (conf.subs && conf.subs[sub.key]) || [];
    });
  });

  // U酷线路(uk) 分类类型ID（API ac=list，另含隐藏动画类 37）：电影 1/6-12/20/25/33/34/37，剧集 2/13-16/21-23/35，综艺 3，动漫 4，短剧 32，纪录 24
  const UK_IDS = {
    all: [],
    movie: {
      ids: [1,6,7,8,9,10,11,12,20,25,33,34,37],
      subs: {
        action: [6],
        comedy: [7],
        romance: [8],
        scifi: [9],
        horror: [10],
        drama: [11],
        war: [12],
        docfilm: [],
        animation: [20,37],
        ethic: [25]
      },
    },
    tv: {
      ids: [2,13,14,15,16,21,22,23,35],
      subs: {
        mainland: [13],
        hktw: [14,21],
        jpk: [15,22],
        western: [16],
        thai: [23],
        overseas: [35]
      },
    },
    variety: {
      ids: [3],
      subs: {
        mainland: [],
        hktw: [],
        jpk: [],
        western: []
      },
    },
    anime: {
      ids: [4],
      subs: {
        domestic: [],
        jpk: [],
        western: [],
        hktw: [],
        overseas: [],
        ai: []
      },
    },
    short: { ids: [32], subs: {} },
    sports: {
      ids: [],
      subs: {
        football: [],
        basketball: [],
        tennis: [],
        snooker: []
      },
    },
    doc: { ids: [24], subs: {} },
  };
  CATEGORIES.forEach((c) => {
    const conf = UK_IDS[c.key];
    if (!conf) return;
    c.ids = c.ids || {};
    c.ids.uk = conf.ids;
    (c.subs || []).forEach((sub) => {
      sub.ids = sub.ids || {};
      sub.ids.uk = (conf.subs && conf.subs[sub.key]) || [];
    });
  });

  // 光速线路(gs) 分类类型ID（API ac=list 的 class 分类）：电影 1/6-12/20/25/32，剧集 2/13-16/21-23，综艺 3/37-40，动漫 4/41-43/52，短剧 31/44-51，体育 30/33-36，纪录 24
  const GS_IDS = {
    all: [],
    movie: {
      ids: [1,6,7,8,9,10,11,12,20,25,32],
      subs: {
        action: [6],
        comedy: [7],
        romance: [8],
        scifi: [9],
        horror: [11],
        drama: [10],
        war: [12],
        docfilm: [],
        animation: [20],
        ethic: [25]
      },
    },
    tv: {
      ids: [2,13,14,15,16,21,22,23],
      subs: {
        mainland: [13],
        hktw: [15,22],
        jpk: [16,21],
        western: [14],
        thai: [23],
        overseas: []
      },
    },
    variety: {
      ids: [3,37,38,39,40],
      subs: {
        mainland: [37],
        hktw: [39],
        jpk: [38],
        western: [40]
      },
    },
    anime: {
      ids: [4,41,42,43,52],
      subs: {
        domestic: [41],
        jpk: [42],
        western: [43],
        hktw: [],
        overseas: [],
        ai: [52]
      },
    },
    short: { ids: [31,44,45,46,47,48,49,50,51], subs: {} },
    sports: {
      ids: [30,33,34,35,36],
      subs: {
        football: [33],
        basketball: [34],
        tennis: [],
        snooker: [35]
      },
    },
    doc: { ids: [24], subs: {} },
  };
  CATEGORIES.forEach((c) => {
    const conf = GS_IDS[c.key];
    if (!conf) return;
    c.ids = c.ids || {};
    c.ids.gs = conf.ids;
    (c.subs || []).forEach((sub) => {
      sub.ids = sub.ids || {};
      sub.ids.gs = (conf.subs && conf.subs[sub.key]) || [];
    });
  });

  // SUBO (sub) type ids.
  const SUB_IDS = {
    all: { ids: [], subs: {} },
    movie: { ids: [1, 6, 7, 8, 9, 10, 11, 12, 13, 22],
      subs: { action: [6], comedy: [12], romance: [7], scifi: [8], horror: [11],
              drama: [10], war: [9], docfilm: [], animation: [13], ethic: [22] } },
    tv: { ids: [2, 14, 15, 16, 17, 18, 20, 21],
      subs: { mainland: [14], hktw: [15, 18], jpk: [16, 20], western: [17], thai: [21], overseas: [] } },
    variety: { ids: [4, 33, 34, 35, 36], subs: { mainland: [33], hktw: [35], jpk: [34], western: [36] } },
    anime: { ids: [3, 24, 25, 26, 45], subs: { domestic: [24], jpk: [25], western: [26], hktw: [], overseas: [], ai: [45] } },
    doc: { ids: [5], subs: {} },
    short: { ids: [27, 37, 38, 39, 40, 41, 42, 43], subs: {} },
    sports: { ids: [23, 29, 30, 31, 32], subs: { football: [29], basketball: [30], tennis: [], snooker: [31] } },
  };
  CATEGORIES.forEach((c) => {
    const conf = SUB_IDS[c.key] || { ids: [], subs: {} };
    c.ids = c.ids || {};
    c.ids.sub = conf.ids;
    (c.subs || []).forEach((s) => {
      s.ids = s.ids || {};
      s.ids.sub = (conf.subs && conf.subs[s.key]) || [];
    });
  });





  const TYPE_IDS_FULL = {"movie":{"ids":{"lz":[1,6,7,8,9,10,11,12,20,34,45,49],"ff":[6,7,8,9,10,11,12,20,34,35,45,49],"yy":[5,6,7,8,9,10,11,19,20,41,61,93],"hy":[2,8,9,10,11,12,13,14,15,16,23,31],"ry":[1,6,7,8,9,10,11,12,20,34,45,47],"bd":[6,7,8,9,10,11,12,39,55],"hh":[2,8,9,10,11,12,13,14,15,23,34,35,36,37,39],"sub":[1,6,7,8,9,10,11,12,13,22,28],"jy":[2,8,9,10,11,12,13,14,15,23,31],"bf":[20,21,22,23,24,25,26,27,28,29,52],"kc":[6,7,8,9,10,11,12,55,56,57,58,59,60,62,70,71],"mg":[20,25,26,27,28,29,30,31,58,61,65,68,69,70,71,81,83],"zy":[1,5,6,7,8,9,10,11,12,20,21,22,23,24,25,26,28,43,45]},"subs":{"action":{"lz":[6],"ff":[6],"yy":[5],"hy":[9],"ry":[6],"bd":[6],"hh":[9],"sub":[6],"jy":[9],"bf":[21],"kc":[6],"mg":[25],"zy":[6]},"comedy":{"lz":[7],"ff":[7],"yy":[6],"hy":[11],"ry":[7],"bd":[7],"hh":[11],"sub":[12],"jy":[11],"bf":[22],"kc":[7],"mg":[26],"zy":[7]},"romance":{"lz":[8],"ff":[8],"yy":[7],"hy":[10],"ry":[8],"bd":[8],"hh":[10],"sub":[7],"jy":[10],"bf":[25],"kc":[8],"mg":[27],"zy":[8]},"scifi":{"lz":[9],"ff":[9],"yy":[8],"hy":[12],"ry":[9],"bd":[9],"hh":[12],"sub":[8],"jy":[12],"bf":[24],"kc":[9],"mg":[28],"zy":[9]},"horror":{"lz":[10],"ff":[10],"yy":[9],"hy":[13],"ry":[10],"bd":[10],"hh":[13],"sub":[11],"jy":[13],"bf":[23],"kc":[10],"mg":[29],"zy":[10]},"drama":{"lz":[11],"ff":[11],"yy":[10],"hy":[14],"ry":[11],"bd":[11],"hh":[14],"sub":[10],"jy":[14],"bf":[26],"kc":[11],"mg":[30],"zy":[11]},"war":{"lz":[12],"ff":[12],"yy":[11],"hy":[15],"ry":[12],"bd":[12],"hh":[15],"sub":[9],"jy":[15],"bf":[27],"kc":[12],"mg":[31],"zy":[12]},"docfilm":{"lz":[20],"ff":[20],"yy":[20],"hy":[16],"ry":[20],"bd":[],"hh":[],"sub":[],"jy":[],"bf":[28],"kc":[],"mg":[],"zy":[]},"animation":{"lz":[49],"ff":[49],"yy":[41],"hy":[23],"ry":[47],"bd":[39],"hh":[23],"sub":[13],"jy":[23],"bf":[],"kc":[],"mg":[],"zy":[]},"ethic":{"lz":[34],"ff":[34],"yy":[19,61],"hy":[8],"ry":[34],"bd":[55],"hh":[8],"sub":[22],"jy":[8],"bf":[29],"kc":[55,56,57,58,59,60],"mg":[65,68,69,70,71,83],"zy":[5]}}},"tv":{"ids":{"lz":[2,13,14,15,16,21,22,23,24],"ff":[13,14,15,16,21,22,23,24],"yy":[2,12,13,14,15,16,17,18,54],"hy":[1,3,4,5,6,7,20,28],"ry":[13,14,15,16,21,22,23,24],"bd":[13,14,15,16,17,18,19,23],"hh":[3,4,5,6,7,20,28],"sub":[2,14,15,16,17,18,20,21],"jy":[3,4,5,6,7,20,28],"bf":[30,31,32,33,34,35,36,37,38],"kc":[13,14,15,16,17,18,19,23,72],"mg":[21,33,34,35,36,37,38,39,40,82],"zy":[2,13,14,15,16,30,31,32,33]},"subs":{"mainland":{"lz":[13],"ff":[13],"yy":[12],"hy":[20],"ry":[13],"bd":[13],"hh":[20],"sub":[14],"jy":[20],"bf":[31],"kc":[13],"mg":[33],"zy":[13]},"hktw":{"lz":[14,21],"ff":[14,21],"yy":[13,16],"hy":[4,28],"ry":[14,21],"bd":[17,18],"hh":[4,28],"sub":[15,18],"jy":[4,28],"bf":[33,35],"kc":[17,18],"mg":[34,37],"zy":[14,30]},"jpk":{"lz":[15,22],"ff":[15,22],"yy":[14,18],"hy":[5,6],"ry":[15,22],"bd":[15,16],"hh":[5,6],"sub":[16,20],"jy":[5,6],"bf":[34,36],"kc":[15,16],"mg":[35,38],"zy":[15,31]},"western":{"lz":[16],"ff":[16],"yy":[15],"hy":[3],"ry":[16],"bd":[14],"hh":[3],"sub":[17],"jy":[3],"bf":[32],"kc":[14],"mg":[36],"zy":[16]},"thai":{"lz":[24],"ff":[24],"yy":[17],"hy":[7],"ry":[24],"bd":[19],"hh":[7],"sub":[21],"jy":[7],"bf":[38],"kc":[19],"mg":[40],"zy":[33]},"overseas":{"lz":[23],"ff":[23],"yy":[54],"hy":[],"ry":[23],"bd":[23],"hh":[],"sub":[],"jy":[],"bf":[37],"kc":[23],"mg":[39],"zy":[32]}}},"variety":{"ids":{"lz":[3,25,26,27,28],"ff":[25,26,27,28],"yy":[62,63,64,65],"hy":[38,39,40,41],"ry":[3,25,26,27,28],"bd":[25,26,27,28],"hh":[27,30,31,32,33],"sub":[4,33,34,35,36],"jy":[36,37,38,39],"bf":[45,46,47,48,49],"kc":[25,26,27,28,47],"mg":[22,41,42,43,44,62],"zy":[3,34,35,36,37]},"subs":{"mainland":{"lz":[25],"ff":[25],"yy":[62],"hy":[38],"ry":[25],"bd":[25],"hh":[30],"sub":[33],"jy":[36],"bf":[46],"kc":[25],"mg":[41],"zy":[34]},"hktw":{"lz":[26],"ff":[26],"yy":[63],"hy":[40],"ry":[26],"bd":[27],"hh":[32],"sub":[35],"jy":[38],"bf":[47],"kc":[27],"mg":[42],"zy":[35]},"jpk":{"lz":[27],"ff":[27],"yy":[64],"hy":[39],"ry":[27],"bd":[26],"hh":[31],"sub":[34],"jy":[37],"bf":[48],"kc":[26],"mg":[43],"zy":[36]},"western":{"lz":[28],"ff":[28],"yy":[65],"hy":[41],"ry":[28],"bd":[28],"hh":[33],"sub":[36],"jy":[39],"bf":[49],"kc":[28],"mg":[44],"zy":[37]}}},"anime":{"ids":{"lz":[4,29,30,31,32,33,52],"ff":[4,29,30,31,32,33],"yy":[66,67,68,69,70,95,117],"hy":[24,25,26,50],"ry":[29,30,31,32,33],"bd":[29,30,31,54],"hh":[24,25,26,53],"sub":[3,24,25,26,45],"jy":[24,25,26,48],"bf":[39,40,41,42,43,44,50,68],"kc":[29,30,31,39,44,45,63,75],"mg":[23,45,46,47,48,49,60,72],"zy":[4,29,38,39,40]},"subs":{"domestic":{"lz":[29],"ff":[29],"yy":[66],"hy":[24],"ry":[29],"bd":[29],"hh":[24],"sub":[24],"jy":[24],"bf":[40],"kc":[29],"mg":[45],"zy":[38]},"jpk":{"lz":[30],"ff":[30],"yy":[67],"hy":[25],"ry":[30],"bd":[30],"hh":[25],"sub":[25],"jy":[25],"bf":[41],"kc":[30],"mg":[46],"zy":[40]},"western":{"lz":[31],"ff":[31],"yy":[68],"hy":[26],"ry":[31],"bd":[31],"hh":[26],"sub":[26],"jy":[26],"bf":[42],"kc":[31],"mg":[47],"zy":[39]},"hktw":{"lz":[32],"ff":[32],"yy":[69],"hy":[],"ry":[32],"bd":[],"hh":[],"sub":[],"jy":[],"bf":[43],"kc":[44],"mg":[48],"zy":[]},"overseas":{"lz":[33],"ff":[33],"yy":[70],"hy":[],"ry":[33],"bd":[],"hh":[],"sub":[],"jy":[],"bf":[44],"kc":[45],"mg":[49],"zy":[]},"ai":{"lz":[52],"ff":[],"yy":[117],"hy":[50],"ry":[],"bd":[54],"hh":[53],"sub":[45],"jy":[48],"bf":[68],"kc":[],"mg":[60],"zy":[]}}},"short":{"ids":{"lz":[46],"ff":[36],"yy":[78,79,80,81,83,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,118],"hy":[42,43,44,45,46,47,48,49],"ry":[46],"bd":[],"hh":[45,46,47,48,49,50,51,52],"sub":[27,37,38,39,40,41,42,43,44],"jy":[40,41,42,43,44,45,46,47],"bf":[58,59,60,61,62,63,64,65,66],"kc":[54,64,65,66,67,68,69],"mg":[24,50,51,52,53,54,55,56,57,59,63,76,77,78,79,80],"zy":[46,47,48,49,50,51,52,53]},"subs":{}},"sports":{"ids":{"lz":[36,37,38,39,40],"ff":[],"yy":[94],"hy":[29,32,33,34,35],"ry":[37,38,39,40],"bd":[48],"hh":[40,41,42,43,44],"sub":[23,29,30,31,32],"jy":[29,32,33,34,35],"bf":[53,54,55,56,57],"kc":[49,50],"mg":[],"zy":[17,18,41,42]},"subs":{"football":{"lz":[37],"ff":[],"yy":[],"hy":[32],"ry":[37],"bd":[],"hh":[41],"sub":[29],"jy":[32],"bf":[54],"kc":[50],"mg":[],"zy":[41]},"basketball":{"lz":[38],"ff":[],"yy":[],"hy":[33],"ry":[38],"bd":[],"hh":[42],"sub":[30],"jy":[33],"bf":[55],"kc":[49],"mg":[],"zy":[18,42]},"tennis":{"lz":[39],"ff":[],"yy":[],"hy":[],"ry":[39],"bd":[],"hh":[],"sub":[],"jy":[],"bf":[56],"kc":[],"mg":[],"zy":[]},"snooker":{"lz":[40],"ff":[],"yy":[],"hy":[34],"ry":[40],"bd":[],"hh":[43],"sub":[31],"jy":[34],"bf":[57],"kc":[],"mg":[],"zy":[]}}},"doc":{"ids":{"lz":[],"ff":[],"yy":[],"hy":[],"ry":[],"bd":[],"hh":[16],"sub":[5],"jy":[16],"bf":[],"kc":[20,74],"mg":[64],"zy":[27]},"subs":{}}};
  CATEGORIES.forEach((c) => {
    if (c.key === 'all') return;
    const conf = TYPE_IDS_FULL[c.key] || { ids: {}, subs: {} };
    Object.keys(conf.ids || {}).forEach((src) => { c.ids[src] = conf.ids[src]; });
    (c.subs || []).forEach((sub) => {
      const sm = (conf.subs || {})[sub.key] || {};
      Object.keys(sm).forEach((src) => { sub.ids[src] = sm[src]; });
    });
  });

  // 电影解说 / 影视解说：全站屏蔽（分类入口、采集与库内数据统一剔除）
  const COMMENTARY_IDS = { lz: [35], ry: [35], bf: [51], jl: [121], wj: [40] };
  const COMMENTARY_RE = /解说|解說/;
  const COMMENTARY_TITLE_RE = /电影解说|影视解说|(?:全集|全季|精彩|剧情|深度|完整版|速看)解说|[\[\(【（](?!(?:官方|现场|中文|英文|原声|国语|粤语|赛事|足球|篮球|体育|大阳))[^\[\]\(\)【】（）0-9]{1,8}解说[\]\)】）]/;
  const BLOCK_WORDS = /$^/;
  const BLOCK_IDS = {
    lz: [], ff: [], yy: [], hy: [], ry: [], bd: [], hh: [], sub: [], jy: [], bf: [], kc: [], mg: [], zy: [], jl: [], mj: [], yh: [], wj: [], uk: [], gs: [],
  };



  /* 片库筛选：年份 / 地区（苹果CMS 通用参数） */
  const YEARS = ['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019'];
  const AREAS = ['大陆', '香港', '台湾', '美国', '韩国', '日本', '泰国', '印度', '英国', '法国', '其它'];

  const KEYS = {
    source: 'mj.source.v1',
    history: 'mj.history.v1',
    searches: 'mj.searches.v1',
    volume: 'mj.volume.v1',
    muted: 'mj.muted.v1',
    speed: 'mj.speed.v1',
    cache: 'mj.cache.v1.',
  };

  function classifyType(name = '') {
    const s = String(name);
    if (/解说|解說/.test(s)) return 'blocked';
    if (/短剧/.test(s)) return 'short';
    if (/动漫|动画|漫剧/.test(s)) return 'anime';
    if (/综艺/.test(s)) return 'variety';
    if (/纪录|记录/.test(s)) return 'doc';
    if (/福利|擦边|擦邊|伦理|倫理/.test(s)) return 'movie';
    if (/剧|连续/.test(s)) return 'tv';
    if (/电影|片/.test(s)) return 'movie';
    return '';
  }

  window.MJ = window.MJ || {};
  Object.assign(window.MJ, {
    SITE, SOURCES, SOURCE_MAP, VIP_SOURCE, VIP, CATEGORIES, CAT_MAP, DATA_BASE, YEARS, AREAS,
    BLOCK_WORDS, BLOCK_IDS, COMMENTARY_IDS, COMMENTARY_RE, COMMENTARY_TITLE_RE, KEYS, classifyType,
  });
})();
