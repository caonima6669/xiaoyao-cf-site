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
      id: 'yy', name: '极速线路', short: '极速', en: 'VELOCITY',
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
      id: 'bd', name: '豆瓣线路', short: '豆瓣', en: 'BDZY',
      api: 'https://api.apibdzy.com/api.php/provide/vod/at/xml/',
      format: 'xml', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#c4b5fd', note: '新增 · 片库全',
    },
    {
      id: 'hh', name: '花花线路', short: '花花', en: 'HUAHUA',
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
      id: 'jl', name: '巨量线路', short: '巨量', en: 'JULIANG',
      api: 'https://api.juliang.live/api/provide/vod/',
      format: 'json', detail: 'ac=detail&ids=', timeout: 18000,
      color: '#34d399', note: '新增 · 片库大',
    },
  ];

  const SOURCE_MAP = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

  const CATEGORIES = [
    { key: 'all', name: '全部', en: 'ALL', ids: { lz: [], ff: [], yy: [], hy: [], ry: [], bd: [], hh: [], jy: [] , jl: []}, subs: [] },
    {
      key: 'movie', name: '电影', en: 'FILMS',
      ids: { lz: [6, 7, 8, 9, 10, 11, 12, 20], ff: [6, 7, 8, 9, 10, 11, 12, 20], yy: [5, 6, 7, 8, 9, 10, 11], hy: [9,10,11,12,13,14,15,16,23,31], ry: [6,7,8,9,10,11,12,20,45,47], bd: [6,7,8,9,10,11,12,39], hh: [2,9,10,11,12,13,14,15,23,34,35,36,37,39], jy: [2,8,9,10,11,12,13,14,15] , jl: [101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 112, 113, 114, 115, 116, 117, 118, 119, 120, 190, 192, 199]},
      subs: [
        { key: 'action', name: '动作片', en: 'ACTION', ids: { lz: [6], ff: [6], yy: [5], hy: [9], ry: [6], bd: [6], hh: [9], jy: [9] , jl: [101]} },
        { key: 'comedy', name: '喜剧片', en: 'COMEDY', ids: { lz: [7], ff: [7], yy: [6], hy: [11], ry: [7], bd: [7], hh: [11], jy: [11] , jl: [102]} },
        { key: 'romance', name: '爱情片', en: 'ROMANCE', ids: { lz: [8], ff: [8], yy: [7], hy: [10], ry: [8], bd: [8], hh: [10], jy: [10] , jl: [103]} },
        { key: 'scifi', name: '科幻片', en: 'SCI-FI', ids: { lz: [9], ff: [9], yy: [8], hy: [12], ry: [9], bd: [9], hh: [12], jy: [12] , jl: [104]} },
        { key: 'horror', name: '恐怖片', en: 'HORROR', ids: { lz: [10], ff: [10], yy: [9], hy: [13], ry: [10], bd: [10], hh: [13], jy: [13] , jl: [105]} },
        { key: 'drama', name: '剧情片', en: 'DRAMA', ids: { lz: [11], ff: [11], yy: [10], hy: [14], ry: [11], bd: [11], hh: [14], jy: [14] , jl: [106]} },
        { key: 'war', name: '战争片', en: 'WAR', ids: { lz: [12], ff: [12], yy: [11], hy: [15], ry: [12], bd: [12], hh: [15], jy: [15] , jl: [112]} },
        { key: 'docfilm', name: '纪录电影', en: 'DOC FILM', ids: { lz: [20], ff: [20], yy: [20], hy: [16], ry: [20], bd: [], hh: [], jy: [] , jl: [115]} },
        { key: 'trailer', name: '预告片', en: 'TRAILER', ids: { lz: [45], ff: [45], yy: [93], hy: [31], ry: [45], bd: [], hh: [39], jy: [] , jl: []} },
        { key: 'animation', name: '动画电影', en: 'ANIMATION', ids: { lz: [49], ff: [49], yy: [41], hy: [23], ry: [47], bd: [39], hh: [23], jy: [23] , jl: [116]} },
        { key: 'ethic', name: '伦理片', en: 'ETHIC', ids: { lz: [34], ff: [34], yy: [], hy: [8], ry: [], bd: [55], hh: [8], sub: [22], jy: [8] , jl: [190]} },
      ],
    },
    {
      key: 'tv', name: '剧集', en: 'SERIES',
      ids: { lz: [13,14,15,16,21,22,23,24], ff: [13, 14, 15, 16, 21, 22, 23, 24], yy: [2, 12, 13, 14, 15, 16, 17, 18, 54], hy: [3,4,5,6,7,20,28], ry: [13,14,15,16,21,22,23,24], bd: [13,14,15,16,17,18,19,23], hh: [3,4,5,6,7,20,28], jy: [3,4,5,6,7,20,28] , jl: [201, 202, 203, 204, 205, 206, 207, 208, 299]},
      subs: [
        { key: 'mainland', name: '大陆剧', en: 'MAINLAND', ids: { lz: [13], ff: [13], yy: [12], hy: [20], ry: [13], bd: [13], hh: [20], jy: [20] , jl: [201]} },
        { key: 'hktw', name: '港台剧', en: 'HK / TW', ids: { lz: [14, 21], ff: [14, 21], yy: [13, 16], hy: [4,28], ry: [14,21], bd: [17,18], hh: [4,28], jy: [4,28] , jl: [202, 203]} },
        { key: 'jpk', name: '日韩剧', en: 'JP / KR', ids: { lz: [15, 22], ff: [15, 22], yy: [14, 18], hy: [5,6], ry: [15,22], bd: [15,16], hh: [5,6], jy: [5,6] , jl: [204, 205]} },
        { key: 'western', name: '欧美剧', en: 'US / EU', ids: { lz: [16], ff: [16], yy: [15], hy: [3], ry: [16], bd: [14], hh: [3], jy: [3] , jl: [206]} },
        { key: 'thai', name: '泰国剧', en: 'THAI', ids: { lz: [24], ff: [24], yy: [17], hy: [7], ry: [24], bd: [19], hh: [7], jy: [7] , jl: [207]} },
        { key: 'overseas', name: '海外剧', en: 'OVERSEAS', ids: { lz: [23], ff: [23], yy: [54], hy: [], ry: [23], bd: [23], hh: [], jy: [] , jl: [299]} },
      ],
    },
    {
      key: 'variety', name: '综艺', en: 'VARIETY',
      ids: { lz: [25,26,27,28], ff: [25, 26, 27, 28], yy: [62, 63, 64, 65], hy: [38,39,40,41], ry: [25,26,27,28], bd: [25,26,27,28], hh: [27,30,31,32,33], jy: [36,37,38,39] , jl: [401, 402, 403, 404, 405, 406, 407, 499]},
      subs: [
        { key: 'mainland', name: '大陆综艺', en: 'MAINLAND', ids: { lz: [25], ff: [25], yy: [62], hy: [38], ry: [25], bd: [25], hh: [30], jy: [36] , jl: [401]} },
        { key: 'hktw', name: '港台综艺', en: 'HK / TW', ids: { lz: [26], ff: [26], yy: [63], hy: [40], ry: [26], bd: [27], hh: [32], jy: [38] , jl: [402, 403]} },
        { key: 'jpk', name: '日韩综艺', en: 'JP / KR', ids: { lz: [27], ff: [27], yy: [64], hy: [39], ry: [27], bd: [26], hh: [31], jy: [37] , jl: [404, 405]} },
        { key: 'western', name: '欧美综艺', en: 'US / EU', ids: { lz: [28], ff: [28], yy: [65], hy: [41], ry: [28], bd: [28], hh: [33], jy: [39] , jl: [406]} },
      ],
    },
    {
      key: 'anime', name: '动漫', en: 'ANIME',
      ids: { lz: [29,30,31,32,33,52], ff: [4, 29, 30, 31, 32, 33], yy: [41, 66, 67, 68, 69, 70, 117], hy: [24,25,26,50], ry: [29,30,31,32,33], bd: [29,30,31], hh: [24,25,26,53], jy: [23,24,25,26,48] , jl: [301, 302, 303, 304, 305, 306, 307, 399, 701]},
      subs: [
        { key: 'domestic', name: '国产动漫', en: 'CN', ids: { lz: [29], ff: [29], yy: [66], hy: [24], ry: [29], bd: [29], hh: [24], jy: [24] , jl: [301]} },
        { key: 'jpk', name: '日韩动漫', en: 'JP / KR', ids: { lz: [30], ff: [30], yy: [67], hy: [25], ry: [30], bd: [30], hh: [25], jy: [25] , jl: [302, 304]} },
        { key: 'western', name: '欧美动漫', en: 'US / EU', ids: { lz: [31], ff: [31], yy: [68], hy: [26], ry: [31], bd: [31], hh: [26], jy: [26] , jl: [303]} },
        { key: 'hktw', name: '港台动漫', en: 'HK / TW', ids: { lz: [32], ff: [32], yy: [69], hy: [], ry: [32], bd: [], hh: [], jy: [] , jl: []} },
        { key: 'overseas', name: '海外动漫', en: 'OVERSEAS', ids: { lz: [33], ff: [33], yy: [70], hy: [], ry: [33], bd: [], hh: [], jy: [] , jl: []} },
        { key: 'ai', name: 'AI漫剧', en: 'AI COMIC', ids: { lz: [52], ff: [], yy: [117], hy: [50], ry: [], bd: [], hh: [53], jy: [48] , jl: [307, 701]} },
      ],
    },
    { key: 'doc', name: '纪录', en: 'DOCS', ids: { lz: [20], ff: [20], yy: [20], hy: [16], ry: [20], bd: [], hh: [16], jy: [16] , jl: [115]}, subs: [] },
    {
      key: 'short', name: '短剧', en: 'SHORTS',
      ids: { lz: [46], ff: [36], yy: [83], hy: [42,43,44,45,46,47,48], ry: [46], bd: [54], hh: [45,46,47,48,49,50,51], jy: [40,41,42,43,44,45,46] , jl: [501, 502, 503, 504, 505, 506, 599]},
      subs: [],
    },
    {
      key: 'sports', name: '体育', en: 'SPORTS',
      ids: { lz: [36, 37, 38, 39, 40], ff: [], yy: [], hy: [29,32,33,35], ry: [37,38,39], bd: [48], hh: [40,41,42,43,44], jy: [29,32,33,34,35] , jl: []},
      subs: [
        { key: 'football', name: '足球', en: 'FOOTBALL', ids: { lz: [37], ff: [], yy: [], hy: [32], ry: [37], bd: [], hh: [41], jy: [32] , jl: []} },
        { key: 'basketball', name: '篮球', en: 'BASKETBALL', ids: { lz: [38], ff: [], yy: [], hy: [33], ry: [38], bd: [], hh: [42], jy: [33] , jl: []} },
        { key: 'tennis', name: '网球', en: 'TENNIS', ids: { lz: [39], ff: [], yy: [], hy: [], ry: [39], bd: [], hh: [], jy: [] , jl: []} },
        { key: 'snooker', name: '斯诺克', en: 'SNOOKER', ids: { lz: [40], ff: [], yy: [], hy: [], ry: [], bd: [], hh: [], jy: [] , jl: []} },
      ],
    },
  ];
  const CAT_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

  // SUBO (sub) type ids.
  const SUB_IDS = {
    all: { ids: [], subs: {} },
    movie: { ids: [1, 6, 7, 8, 9, 10, 11, 12, 13],
      subs: { action: [6], comedy: [12], romance: [7], scifi: [8], horror: [11],
              drama: [10], war: [9], docfilm: [], trailer: [28], animation: [13] } },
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

  const BLOCK_WORDS = /福利|擦边|擦邊|里番|写真|約炮|约炮|色情|电影解说|解说|预告/i;
  const BLOCK_IDS = {
    lz: [],
    ff: [35],
    yy: [19, 61, 118],
    hy: [49],
    ry: [35],
    bd: [],
    hh: [],
    sub: [44],
    jy: [31, 47],
    jl: [121, 122, 191, 590, 601, 602, 603, 604, 605],
  };


  /* 咪咕视频直播页：按频道 pID 内嵌官方直播详情页，页面只裁出播放器区域 */
  const MIGU_LIVE = {
    base: 'https://m.miguvideo.com/m/liveDetail/',
    query: '?channelId=10010001005',
    groups: [
    { id: 'cctv', name: '央视', channels: [
      ['608807420', 'CCTV1综合'],
      ['631780532', 'CCTV2财经'],
      ['624878271', 'CCTV3综艺'],
      ['631780421', 'CCTV4中文国际'],
      ['641886683', 'CCTV5体育'],
      ['641886773', 'CCTV5+体育赛事'],
      ['624878396', 'CCTV6电影'],
      ['673168121', 'CCTV7国防军事'],
      ['624878356', 'CCTV8电视剧'],
      ['673168140', 'CCTV9纪录'],
      ['624878405', 'CCTV10科教'],
      ['667987558', 'CCTV11戏曲'],
      ['673168185', 'CCTV12社会与法'],
      ['608807423', 'CCTV13新闻'],
      ['624878440', 'CCTV14少儿'],
      ['673168223', 'CCTV15音乐'],
      ['673168256', 'CCTV17农业农村'],
      ['608807419', 'CCTV4欧洲'],
      ['608807416', 'CCTV4美洲'],
      ['609006487', 'CGTN外语纪录'],
      ['609154345', 'CGTN阿拉伯语'],
      ['609006450', 'CGTN西班牙语'],
      ['609006476', 'CGTN法语'],
      ['609006446', 'CGTN俄语'],
      ['884121956', '老故事'],
      ['624878970', '发现之旅'],
      ['609017205', 'CGTN'],
    ] },
    { id: 'sat', name: '卫视', channels: [
      ['651632648', '东方卫视'],
      ['623899368', '江苏卫视'],
      ['608831231', '广东卫视'],
      ['630287636', '北京卫视'],
      ['630291707', '辽宁卫视'],
      ['962042070', '河北卫视'],
      ['783847495', '江西卫视'],
      ['790187291', '河南卫视'],
      ['738910838', '陕西卫视'],
      ['608917627', '大湾区卫视'],
      ['947472496', '湖北卫视'],
      ['947472500', '吉林卫视'],
      ['947472506', '青海卫视'],
      ['849116810', '东南卫视'],
      ['947472502', '海南卫视'],
      ['849119120', '海峡卫视'],
      ['956904896', '中国农林卫视'],
      ['956923145', '兵团卫视'],
      ['738910535', '宁夏卫视'],
      ['738910914', '重庆卫视'],
      ['961023778', '三沙卫视'],
      ['738906901', '黑龙江卫视'],
    ] },
    { id: 'local', name: '地方', channels: [
      ['651632657', '上视新闻综合'],
      ['617290047', '上视东方影视'],
      ['608780988', '上海第一财经'],
      ['838109047', '南京新闻综合频道'],
      ['838153729', '南京教科频道'],
      ['838151753', '南京十八频道'],
      ['626064707', '体育休闲频道'],
      ['626064714', '江苏城市频道'],
      ['626064674', '江苏国际'],
      ['628008321', '江苏教育'],
      ['626064697', '江苏影视频道'],
      ['626065193', '江苏综艺频道'],
      ['626064693', '公共新闻频道'],
      ['639731825', '盐城新闻综合'],
      ['639731826', '淮安新闻综合'],
      ['639731818', '泰州新闻综合'],
      ['639731715', '连云港新闻综合'],
      ['639731832', '宿迁新闻综合'],
      ['639731747', '徐州新闻综合'],
      ['626064703', '优漫卡通频道'],
      ['955227985', '南通新闻综合'],
      ['955227996', '宜兴新闻综合'],
      ['639737327', '溧水新闻综合'],
      ['956909362', '陕西银龄频道'],
      ['956909358', '陕西都市青春频道'],
      ['956909356', '陕西体育休闲频道'],
      ['956909303', '陕西秦腔频道'],
      ['956909289', '陕西新闻资讯频道'],
      ['956923159', '财富天下'],
      ['639731783', '镇江新闻综合'],
      ['962067517', '海南广播电视总台新闻频道'],
      ['962045226', '海南广播电视总台自贸频道'],
      ['962045223', '海南广播电视总台社会与法频道'],
      ['962067526', '海南广播电视总台文旅频道'],
      ['962067523', '海南广播电视总台少儿频道'],
      ['639731952', '广东珠江频道'],
      ['968553133', '吉林生活频道'],
      ['968553163', '吉林综艺文化频道'],
      ['968553176', '吉林乡村频道'],
      ['968553184', '吉林影视频道'],
      ['968553190', '吉林都市频道'],
    ] },
    ],
  };


  /* 直播电视：GitHub 上常维护的公开 M3U 直播源（通过同源 /api/proxy 读取） */
  const LIVE_SOURCES = [
    {
      id: 'fmml', name: '风鸣精选', short: '央视卫视', en: 'FMML',
      note: 'fanmingming/live · 央视 / 卫视高清',
      url: 'https://raw.githubusercontent.com/fanmingming/live/main/tv/m3u/index.m3u',
      color: '#c8ff3e',
    },
    {
      id: 'vbsky', name: '双栈高清', short: '双栈', en: 'VBSKY',
      note: 'vbskycn/iptv · 每 6 小时更新',
      url: 'https://raw.githubusercontent.com/vbskycn/iptv/master/tv/iptv4.m3u',
      color: '#7dd3fc',
    },
    {
      id: 'guovin', name: '每日优选', short: '海量', en: 'GUOVIN',
      note: 'Guovin/iptv-api · 每日两次更新',
      url: 'https://raw.githubusercontent.com/Guovin/iptv-api/gd/output/result.m3u',
      color: '#ff7a45',
    },
    {
      id: 'yang', name: '轮播赛事', short: '轮播', en: 'YANG',
      note: 'YanG-1989/m3u · 影视轮播 / 咪咕 / 赛事',
      url: 'https://raw.githubusercontent.com/YanG-1989/m3u/main/Gather.m3u',
      color: '#ffb020',
    },
    {
      id: 'iptvorg', name: '国际华语', short: '国际', en: 'IPTV-ORG',
      note: 'iptv-org/iptv · 中国区频道',
      url: 'https://raw.githubusercontent.com/iptv-org/iptv/master/streams/cn.m3u',
      color: '#8ee6c8',
    },
    {
      id: 'fmml6', name: 'IPv6 专线', short: 'IPv6', en: 'IPV6',
      note: 'fanmingming/live · 需要 IPv6 网络',
      url: 'https://raw.githubusercontent.com/fanmingming/live/main/tv/m3u/ipv6.m3u',
      color: '#f0abfc',
    },
  ];

  /* 官方地方台直播：只保留复测稳定的官网入口；坐标用于 iframe 只裁剪播放器 */
  const LOCAL_LIVE = {
    channels: [
      { id: 'hebei-sat', name: '河北卫视', url: 'https://www.hebtv.com/19/19js/st/xdszb/index.shtml?index=0', vw: 1280, vh: 1000, d: { x: 76, y: 138, w: 928, h: 522 }, m: { x: 40, y: 138, w: 1200, h: 675 } },
      { id: 'hebei-econ', name: '经济生活', url: 'https://www.hebtv.com/19/19js/st/xdszb/index.shtml?index=1', vw: 1280, vh: 1000, d: { x: 76, y: 138, w: 928, h: 522 }, m: { x: 40, y: 138, w: 1200, h: 675 } },
      { id: 'hebei-city', name: '河北都市', url: 'https://www.hebtv.com/19/19js/st/xdszb/index.shtml?index=2', vw: 1280, vh: 1000, d: { x: 76, y: 138, w: 928, h: 522 }, m: { x: 40, y: 138, w: 1200, h: 675 } },
      { id: 'hebei-sports', name: '文旅体育', url: 'https://www.hebtv.com/19/19js/st/xdszb/index.shtml?index=3', vw: 1280, vh: 1000, d: { x: 76, y: 138, w: 928, h: 522 }, m: { x: 40, y: 138, w: 1200, h: 675 } },
      { id: 'hebei-kids', name: '少儿科教', url: 'https://www.hebtv.com/19/19js/st/xdszb/index.shtml?index=4', vw: 1280, vh: 1000, d: { x: 76, y: 138, w: 928, h: 522 }, m: { x: 40, y: 138, w: 1200, h: 675 } },
      { id: 'hebei-farmer', name: '三农频道', url: 'https://www.hebtv.com/19/19js/st/xdszb/index.shtml?index=5', vw: 1280, vh: 1000, d: { x: 76, y: 138, w: 928, h: 522 }, m: { x: 40, y: 138, w: 1200, h: 675 } },
      { id: 'hebei-shopping', name: '三佳购物', url: 'https://www.hebtv.com/19/19js/st/xdszb/index.shtml?index=6', vw: 1280, vh: 1000, d: { x: 76, y: 138, w: 928, h: 522 }, m: { x: 40, y: 138, w: 1200, h: 675 } },
      { id: 'shanxi-sat', name: '山西卫视', url: 'https://www.sxrtv.com/tv/index.shtml', vw: 1280, vh: 1000, d: { x: 40, y: 256, w: 900, h: 506 }, m: { x: 40, y: 256, w: 900, h: 506 } },
      { id: 'zhejiang-sat', name: '浙江卫视', url: 'https://www.cztv.com/liveTV/101', mobileUrl: 'https://zmtv.cztv.com/cmsh5-share/prod/cztv-tvLive/index.html?pageId=101', vw: 1280, vh: 1000, mvw: 390, mvh: 844, d: { x: 0, y: 219, w: 896, h: 504 }, m: { x: 0, y: 123, w: 390, h: 212 } },
      { id: 'shaoxing-culture', name: '绍兴文化影视', url: 'http://www.shaoxing.com.cn/app/tv/75', vw: 1280, vh: 1000, d: { x: 40, y: 181, w: 900, h: 506 }, m: { x: 40, y: 181, w: 900, h: 506 } },
      { id: 'jiangsu-news', name: '江苏新闻', url: 'https://live.jstv.com/?channelId=536', vw: 1280, vh: 1000, d: { x: 40, y: 114, w: 1200, h: 716 }, m: { x: 40, y: 114, w: 1200, h: 716 } },
      { id: 'hainan-news', name: '海南新闻', url: 'https://www.hnntv.cn/live.html?playType=livePlay&channelId=3&referPage=home', vw: 1280, vh: 1000, d: { x: 40, y: 208, w: 880, h: 495 }, m: { x: 40, y: 208, w: 880, h: 495 } },
      { id: 'hainan-culture', name: '海南文旅', url: 'https://www.hnntv.cn/live.html?playType=livePlay&channelId=6&referPage=home', vw: 1280, vh: 1000, d: { x: 40, y: 208, w: 880, h: 495 }, m: { x: 40, y: 208, w: 880, h: 495 } },
      { id: 'hainan-ftz', name: '海南自贸', url: 'https://www.hnntv.cn/live.html?playType=livePlay&channelId=1&referPage=home', vw: 1280, vh: 1000, d: { x: 40, y: 208, w: 880, h: 495 }, m: { x: 40, y: 208, w: 880, h: 495 } },
      { id: 'shandong-edu', name: '山东教育电视台', url: 'https://www.sdetv.com.cn/edu/pc/live/index.html', mobileUrl: 'https://wap.sdetv.com.cn/edu/phone/live/index.html', vw: 1280, vh: 1000, mvw: 390, mvh: 844, d: { x: 40, y: 208, w: 930, h: 520 }, m: { x: 0, y: 88, w: 390, h: 218 } },
      { id: 'qingdao-news', name: '青岛新闻综合', url: 'http://www.qtv.com.cn/live/tv/index.shtml', vw: 1280, vh: 1000, d: { x: 40, y: 150, w: 880, h: 510 } },
      { id: 'qingdao-2', name: '青岛2', url: 'http://www.qtv.com.cn/live/tv/tv_qtv2.shtml', vw: 1280, vh: 1000, d: { x: 40, y: 150, w: 880, h: 510 } },
      { id: 'qingdao-4', name: '青岛4', url: 'http://www.qtv.com.cn/live/tv/tv_qtv4.shtml', vw: 1280, vh: 1000, d: { x: 40, y: 150, w: 880, h: 510 } },
      { id: 'qingdao-5', name: '青岛5', url: 'http://www.qtv.com.cn/live/tv/tv_qtv5.shtml', vw: 1280, vh: 1000, d: { x: 40, y: 150, w: 880, h: 510 } },
      { id: 'qingdao-6', name: '青岛6', url: 'http://www.qtv.com.cn/live/tv/tv_qtv6.shtml', vw: 1280, vh: 1000, d: { x: 40, y: 150, w: 880, h: 510 } },
      { id: 'taian-2', name: '泰安2', url: 'http://live.1545ts.net/zhibotatv2.html', vw: 1280, vh: 1000, d: { x: 0, y: 150, w: 1280, h: 720 }, m: { x: 0, y: 150, w: 1280, h: 720 } },
      { id: 'nanchang-news', name: '南昌新闻综合', url: 'https://www.nctv.net.cn/live?channel=1', vw: 1280, vh: 1000, d: { x: 99, y: 209, w: 850, h: 478 }, m: { x: 99, y: 209, w: 850, h: 478 } },
      { id: 'fujian-travel', name: '福建旅游', url: 'https://live.fjtv.net/dspd/', vw: 1280, vh: 1000, d: { x: 40, y: 188, w: 843, h: 505 }, m: { x: 40, y: 188, w: 843, h: 505 } },
      { id: 'xuchang-agri', name: '许昌农业科教', url: 'http://xctv.cn/3918', vw: 1280, vh: 1000, d: { x: 160, y: 478, w: 635, h: 357 }, m: { x: 160, y: 478, w: 635, h: 357 } },
    ],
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
    liveSource: 'mj.live.source.v1',
    miguLive: 'mj.live.migu.v1',
    localLive: 'mj.live.local.v1',
    liveTab: 'mj.live.tab.v1',
  };

  function classifyType(name = '') {
    const s = String(name);
    if (/短剧/.test(s)) return 'short';
    if (/动漫|动画|漫剧/.test(s)) return 'anime';
    if (/综艺/.test(s)) return 'variety';
    if (/纪录|记录/.test(s)) return 'doc';
    if (/伦理|倫理|福利|擦边|擦邊/.test(s)) return 'blocked';
    if (/剧|连续/.test(s)) return 'tv';
    if (/电影|片/.test(s)) return 'movie';
    return '';
  }

  window.MJ = window.MJ || {};
  Object.assign(window.MJ, {
    SITE, SOURCES, SOURCE_MAP, CATEGORIES, CAT_MAP, DATA_BASE, YEARS, AREAS,
    MIGU_LIVE, LOCAL_LIVE, LIVE_SOURCES, BLOCK_WORDS, BLOCK_IDS, KEYS, classifyType,
  });
})();
