# 逍遥 XIAOYAO 影视站 — 搭建、接入与运维交接文档

> 这份文档面向接手者（人或任意 AI）：即使原始对话已关闭，照着本文即可复现部署、新增线路、排查故障。
> 文档以仓库当前现状为准；若代码与本文不一致，**以仓库代码为准**，并回头更新本文。

---

## 0. 一句话概览

一个纯静态前端 + Cloudflare Pages Worker（advanced mode `_worker.js`）同源代理 + 独立数据仓分片 + GitHub Actions 定时增量采集的私人影视聚合站。

**运行时数据流（务必先理解，避免改错）**：浏览器不读仓库里的静态片目 JSON；首页、片库、分类、深页、搜索、详情、封面、播放流全部经同源 `/api/proxy?u=<编码URL>` 转发到上游 API / 图床 / 播放 CDN。仓库内的 `latest-* / home-* / top-* / topcat/` 与全量分片索引是**构建产物与预留的静态加速层**，当前前端代码并未消费它们（见第 1 节）。

### 当前线上快照（接手时先核对）

| 项 | 值 |
|---|---|
| 线上主域名 | `https://tv8.us.ci` |
| CF Pages 项目名 | `xiaoyao` |
| GitHub 主仓 | `git@github.com:caonima6669/xiaoyao-cf-site.git` |
| 本地开发分支 | `main`，跟踪 `origin/main`：`git push origin main` |
| 当前版本号 | `20261215f`（见 `version.txt`，与 `app.html` 静态资源 `?v=` 同步；2026-12-15 安全修复后的版本） |
| 已有线路 | `lz` 量子、`ff` 非凡、`yy` 极速、`hy` 虎牙、`ry` 如意、`bd` 豆瓣、`hh` 花花、`sub` 速播、`jy` 金鹰 |
| 访问门禁口令 | 服务端 Worker 会话，口令取自 CF Pages 环境变量 `SITE_PASSCODE`（Production/Preview 均已设置，**不在仓库内**）；本地静态兜底另有一套，仅用于无 Worker 预览（见 3.6） |
| 采集约束 | 单分片 < 25MB；文件总数 < 20000；大分片放独立仓，不进主仓 |

> 历史上 `6tv.cc.cd` 被 SNI 拦截不可用，`0tv.cc.cd` 是旧 GitHub Pages 未更新；主推 `tv8.us.ci`。

---

## 1. 架构总览

```
浏览器
  │  首页/片库/分类/深页/搜索/详情：经同源 /api/proxy?u= 转发到上游 API（绕 CORS，带会话校验）
  │  封面图：经 /api/proxy?u= 转发到图床（白名单域名 / 媒体扩展名放行）
  │  播放流：m3u8 播放列表被 Worker 重写，key 与分片也改写走 /api/proxy
  ▼
Cloudflare Pages（项目 xiaoyao），advanced mode 入口 _worker.js
  ├── 静态资源：HTML / CSS / JS / data/ 全部在仓库内（线上按白名单放行，见 3.6、第 7 节）
  ├── _worker.js（唯一运行时 Worker）
  │     ├── /api/login  /api/logout  /api/session  /api/health  会话门禁
  │     ├── /api/proxy?u=  统一代理：API 白名单 + 媒体扩展名放行 + m3u8 重写 + 边缘缓存
  │     └── 静态资源回源：env.ASSETS.fetch，HTML 安全头 / 缓存头
  ├── functions/  历史/备用路由（advanced mode 下以 _worker.js 为准，见下）
  └── 部署触发：push 到 main（GitHub 集成自动构建）或手动 wrangler 部署

采集侧（与运行时分离）
  ├── 全量构建脚本 scripts/build_*.py：抓取上游 → 去重 → 流式切分片 → 生成首屏小文件
  ├── 增量更新 scripts/auto_update.py：只抓当天更新，去重合并，无变化不写文件
  ├── GitHub Actions .github/workflows/auto-update.yml：每 12h 跑一次增量，有变更才提交推送
  ├── 分类首屏分片 scripts/split_top_categories.py：按分类生成 ≤120 条小文件 + 真实总数
  └── 分片部署 .github/workflows/deploy-shard.yml：手动把某线路分片仓部署成独立 Pages 项目
```

### 1.1 关于 `functions/` 目录（重要，避免误判）

仓库 `functions/` 下还保留着早期 Functions 模式的路由：`img.js`（图床白名单）、`hy.js / ry.js / bd.js / hh.js / sub.js`（旧同源 XML 代理）、`shard/[[path]].js`（分片同源代理）。

- 当前线上入口是根目录 `_worker.js`（advanced mode Worker），运行时代理统一走 `/api/proxy`。
- `functions/` 这些文件属于**备用/历史实现**，保留以备切回 Functions 模式；新增线路时**不要**再去新建 `functions/xx.js`，代理白名单改 `_worker.js` 的 `API_HOSTS`。
- 实测：线上 `/shard/<源>/00N.json`、`/img`、`/<源>` 这些旧路径现在统一返回 **404 纯文本**（2026-12-15 之前是回退成 200 门禁页 HTML，容易误判），不要据此判断分片是否在线。

### 1.2 静态 JSON 与运行时的关系

- `assets/js/api.js` 里唯一的数据请求是 `fetch(proxyUrl(url))`，即 `/api/proxy`；代码中**没有**读取 `/data/*.json`、`index.json`、`/shard/` 的逻辑。
- `data/` 下的 `latest-<源>.json / latest18-<源>.json / home-<源>.json / top-<源>.json / topcat/<源>/` 以及 `data/pages/index.json` 分片元数据，是全量采集的产物，作为首屏加速/降级层预留；当前前端不依赖它们，缺文件不影响线上浏览。
- **2026-12-15 起 `/data/*` 需要登录**：Worker 对 `/data/` 做会话校验，匿名请求返回 404；前端仍不读这些文件，登录用户/采集脚本不受影响。
- 全量大分片按线路拆到独立仓 + 独立 Pages 项目（见第 10 节分仓）。

---

## 2. 目录结构与职责

```
cf-site/
├── index.html              门禁页（输入访问密码进入；内联，无需随版本 bump）
├── app.html                主应用（SPA，hash 路由 #/home #/browse/... #/detail/...）
├── version.txt             当前版本号（与 app.html 内 css/js ?v= 同步）
├── robots.txt              全站禁爬
├── _headers                data/ 与 js/css/vendor 的 CDN 缓存头（js/css/vendor 为 private）
├── wrangler.toml           Pages 资源目录与 SPA 回退配置（回退仍开着，Worker 已把非页面 HTML 改成 404）
├── _worker.js              advanced mode Worker：门禁 + 统一 /api/proxy 代理 + 静态回源
├── assets/
│   └── js/
│       ├── config.js        线路表 SOURCES、分类表 CATEGORIES、屏蔽规则 BLOCK_IDS/WORDS、localStorage 键
│       ├── api.js           数据适配：上游 XML/JSON 解析、代理转发、图片代理、聚合优先级、重试、会话缓存
│       ├── app.js           页面渲染、路由、片库/分类/搜索/收藏/记录逻辑
│       ├── player.js        播放器（hls / 分片流）
│       ├── store.js         本地收藏/记录/设置读写
│       ├── auth.js          会话判定（服务端 cookie 优先，静态环境本地兜底）
│       └── gate.js          门禁页交互
├── functions/               历史/备用路由（advanced mode 下不参与运行时，见 1.1）
│   ├── img.js               封面图代理，HOST_OK 白名单正则（备用）
│   ├── hy/ry/bd/hh/sub.js   旧同源 XML 代理（备用）
│   └── shard/[[path]].js    分片同源代理（备用）
├── data/
│   ├── books.json          各线路数据仓库基址（当前全部 "data/"，预留多仓拆分）
│   ├── catalog-<源>.json    空兜底 {"items":[]}，全量分片缺失时的降级
│   ├── pages/index.json    全量分片元数据：sources.<源>.pages[]（file/page/count/bytes/base）
│   ├── top-<源>.json       按类型分组的最新 120 + counts（分类筛选/计数回退用）
│   ├── latest-<源>.json    最新 120 条（预留首屏/详情兜底）
│   ├── latest18-<源>.json  最新 18 条（增量合并、详情兜底）
│   ├── home-<源>.json      首页各模块最新 18 条
│   └── topcat/<源>/<分类>.json  分类首屏小文件 + total；topcat/counts.json 存真实总数
├── scripts/
│   ├── build_jy.py         金鹰线路全量构建（新线路分仓范本，分片体写独立仓）
│   ├── build_bd.py         豆瓣全量构建模板（单仓范本）
│   ├── build_ry.py         如意全量构建（代理版范本）
│   ├── build_hh.py         花花全量构建
│   ├── build_sub.py         速播全量构建
│   ├── build_hy_data.py / build_hy_shards.py  虎牙全量分片
│   ├── split_top_categories.py  生成 topcat 小文件与 counts.json
│   └── auto_update.py      定时增量更新（当天内容、去重、无变化不提交）
└── .github/workflows/
    ├── auto-update.yml      定时增量采集（cron 17 */12 * * *，UTC）
    ├── cf-pages.yml         手动/Token 方式 wrangler 部署主站（备用）
    └── deploy-shard.yml     手动把分片仓部署成独立 Pages 项目（workflow_dispatch）
```

---

## 3. 从零搭建（新机器 / 新仓复现）

### 3.1 前置条件
- 一个 GitHub 账号；**仓库必须设为私有**。当前 `caonima6669/xiaoyao-cf-site` 是公开仓，`data/*.json`、本文档、采集脚本都能被匿名下载，站点侧门禁拦不住（见第 7 节）。
- 一个 Cloudflare 账号；Pages 可绑定自定义域名。
- 本地：Python 3.12（采集脚本仅用标准库）、可选 Node（仅用于本地校验 JS 语法/配置）、git。

### 3.2 拉取与本地预览
```bash
git clone git@github.com:caonima6669/xiaoyao-cf-site.git
cd xiaoyao-cf-site
# 本地静态预览（无 Worker，/api/proxy、/img、/<源>、/shard 都会 404，封面占位属正常，不代表线上）
python3 -m http.server 8099
# 浏览器打开：
#   http://127.0.0.1:8099/app.html?static
#   http://127.0.0.1:8099/            门禁页
```
本地免登录测试：在控制台写入
```js
localStorage.setItem('lc.session.v1', JSON.stringify({exp: Date.now()+7*86400000, v:1}));
localStorage.setItem('mj.source.v1', JSON.stringify('bd')); // 可选：默认线路
```

### 3.3 Cloudflare Pages 部署
两种方式，二选一：

**方式 A：GitHub 集成自动构建（当前主用）**
1. CF 控制台 → Workers & Pages → 创建 Pages 项目 → 连接 GitHub 仓 `caonima6669/xiaoyao-cf-site`。
2. 构建配置：框架预设 `None`；构建命令留空；输出目录 `/`（仓库根）。
3. 生产分支 `main`。之后每次 push 到 `main` 自动构建发布。
4. **Settings → Environment variables**（Production 和 Preview 都加）：
   - `SITE_PASSCODE`：访问口令，必填；不填会落到代码兜底口令。
   - `SESSION_SECRET`：会话签名密钥，建议 32 字节以上随机串；不填会用代码默认值。
   改完环境变量必须**重新部署一次**才生效。

**方式 B：Wrangler / Actions Token 部署（备用，见 `.github/workflows/cf-pages.yml`）**
- 需要 GitHub Secret：`CLOUDFLARE_API_TOKEN`（有 Pages 编辑权限）。
- 工作流会自动 `pages project create xiaoyao`（已存在则忽略），再 `pages deploy . --project-name=xiaoyao --branch=main`。

### 3.4 绑定域名
- Pages 项目 → Custom domains → 添加 `tv8.us.ci`，按提示在 DNS 加 CNAME/记录，等待证书签发。
- 备选域名同理；被运营商 SNI 拦截的域名不要作为主推。

### 3.5 GitHub Secrets（按需）
| Secret 名 | 用途 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | `cf-pages.yml` / `deploy-shard.yml` 用 Token 部署 Pages |
| `CLOUDFLARE_ACCOUNT_ID` | 分片部署用账号 ID（`deploy-shard.yml` 内置默认值，可覆盖） |
| `AUTO_UPDATE_TOKEN` | `auto-update.yml` 增量采集后 `git push` 的凭证（缺省回退 `github.token`） |
| `CF_PAGES_DEPLOY_HOOK` | 可选：采集提交后主动触发一次 Pages 部署；不设则靠 GitHub 集成自动构建 |

### 3.6 访问门禁、静态资源放行与会话

**口令来源**
- 线上口令取 CF Pages 环境变量 `SITE_PASSCODE`（Production/Preview 各一份），仓库里不写真实口令。
- `SESSION_SECRET` 同理，建议随机 32 字节以上；改这两个变量后要重新部署。
- 代码里的 `123456` 只是“没配环境变量”时的兜底，线上不要依赖它。

**静态资源放行规则（`_worker.js` 顶部白名单）**

| 路径 | 匿名 | 登录后 |
|---|---|---|
| `/`、`/index.html`、`/favicon.ico`、`/robots.txt`、`/version.txt` | 200 | 200 |
| `/assets/gate/*`、`/assets/img/*`、`/assets/fonts/*` | 200 | 200 |
| `/app.html`、`/app` | 302 → `/?access=1` | 200（Pages 会把 `/app.html` 308 到 `/app`） |
| `/data/*`、`/assets/js/*`、`/assets/css/*`、`/assets/vendor/*` | 404 | 200 |
| `/scripts/*`、`/deploy/*`、`.github/*`、`SETUP.md`、`wrangler.toml`、`_worker.js`、`_headers` 等 | 404 | 404 |
| 其它不存在的路径 | 404 | 404 |

> 注：`.js/.css/.woff2` 等静态资源受 Cloudflare 边缘缓存影响，登录用户访问过后匿名也可能命中缓存；**敏感数据不要放进脚本/样式**（见第 7 节第 14 条）。

- **不要给 `/app` 再加“跳回 `/app.html`”的 302**：Pages 的 `.html` 规范化会把 `/app.html` 308 到 `/app`，两边对跳会死循环（2026-12-15 踩过）。
- `/api/proxy` 必须带有效会话，否则 401；`/api/login`、`/api/session`、`/api/health` 例外。
- 会话 cookie `mj_auth` 为 HttpOnly、7 天；token 是 `exp.HMAC-SHA256`，密钥由 `SESSION_SECRET::SITE_PASSCODE` 派生。改口令或密钥会让所有旧 cookie 立即失效。

**静态/本地兜底（无 Worker）**
- `auth.js` 的 `LOCAL_PASS` 是 base64 形式的口令（`MTIzNDU2`），写入 `localStorage` 键 `lc.session.v1` 即视为登录；只在 `/api/session` 返回 404 的纯静态预览下生效。
- 线上不要用这个兜底；它和 CF 环境变量里的口令无关。

---

## 4. 数据文件格式字典

> 所有 JSON 均 `ensure_ascii=False, separators=(",",":")` 紧凑写入；写文件先写 `.tmp` 再 `os.replace` 原子替换。

### 4.1 `data/books.json`
```json
{ "repos": { "lz": "data/", "ff": "data/", "yy": "data/", "hy": "data/", "ry": "data/", "bd": "data/", "hh": "data/", "sub": "data/", "jy": "data/" } }
```
`baseFor(源)` 据此拼数据基址；预留把某线路数据拆到独立仓/独立基址。当前全部回主仓 `data/`。

### 4.2 `data/pages/index.json`
```json
{
  "pageLimitMB": 24,
  "sources": {
    "jy": { "pages": [
      { "file": "jy/001.json", "page": 1, "count": 31522, "bytes": 25164401, "base": "/shard/" }
    ] }
  }
}
```
- `base` 预留：分片体实际地址为 `base + file`，由分片同源代理 `/shard/<源>/00N.json` 回源到独立 Pages 项目（见第 10 节）。
- 当前前端运行时不读此索引（见 1.2）；它服务于分片重建与分类计数回退。

### 4.3 全量分片 `<分片仓>/data/<源>/NNN.json`
```json
{ "items": [ { "vod_id": 52720, "vod_name": "...", "vod_pic": "https://...",
  "type_id": 14, "type_id_1": 0, "type_name": "欧美剧", "vod_year": "2026",
  "vod_area": "澳大利亚", "vod_lang": "英语", "vod_remarks": "更新第02集",
  "vod_actor": "...", "vod_director": "...", "vod_douban_score": "",
  "vod_time": "2026-12-14 16:40:54", "vod_play_from": "dbm3u8",
  "vod_play_url": "第01集$https://...m3u8#第02集$https://...m3u8" } ] }
```
- 分片大小上限 `CAP = 24MB`（留余量，硬限制 25MB）。
- 同一 `vod_id` 去重；`type_id_1` 为父类（本项目统一写 0，避免误匹配）。

### 4.4 首屏/首页文件
- `latest-<源>.json`：`{updated, source, total, count, items[≤120]}`
- `latest18-<源>.json`：`{updated, total, items[18]}`
- `home-<源>.json`：`{updated, source, cats: {movie:[…18], tv:[…], variety:[…], anime:[…], short:[…]}}`
- `top-<源>.json`：`{updated, source, top:120, counts:{tid:n}, items:{tid:[…120]}}`

### 4.5 分类首屏 `data/topcat/<源>/<分类>.json`
```json
{ "updated": "...", "source": "jy", "cat": "movie", "count": 120, "total": 40647, "items": [...] }
```
- 子分类文件名：`<主分类>-<子分类>.json`，如 `tv-jpk.json`。
- `data/topcat/counts.json`：顶层 `{ <源>: { all, movie, tv, variety, anime, doc, short, sports, "<主>-<子>": n } }`，供 UI 显示「共 N 部作品」。某线路没有的分类计数写 0，不要留空回退成全量。

---

## 5. 新增一条线路（标准流程，照 `jy` 范本）

> 假设新线路 id 取 `xx`，上游为 XML（JSON 线路同理，参考 `lz/ff`）。每一步都不能漏，漏一处线上就会缺对应能力。

### 5.1 探测上游
1. 先用 curl 直连上游，确认返回格式（json/xml）、`recordcount`、`pagecount`、`pagesize` 是否被强制、字段是否齐全（pic/year/area/actor/director/dl/des）。
2. 记录：播放 flag、图片域名、播放 CDN 域名、各 tid → 站点大类的映射、需要屏蔽的 tid/关键词。
3. 判断可达性：
   - 采集机/海外 runner 直连不通、只有 CF 边缘能到 → 采集侧需走自有代理（历史上 `ry` 即如此）；浏览器端统一走 `/api/proxy`。
   - 直连可达 → 采集可直连；浏览器端搜索/详情仍经 `/api/proxy` 绕 CORS。

### 5.2 前端配置 `assets/js/config.js`
1. `SOURCES` 数组追加对象：`id/name/short/en/api/format/detail/timeout/color/note`；上游不支持关键词搜索（忽略 `wd`）时加 `search: false`，前端会显示“无搜索”并跳过。
2. `CATEGORIES` 每个主分类与子分类的 `ids` 里补 `xx: [...]`；没有的子分类写空数组 `[]`。
3. `BLOCK_IDS.xx = [屏蔽 tid]`；`BLOCK_WORDS` 已含通用成人/擦边/解说关键词，按需补充。

### 5.3 前端适配 `assets/js/api.js`
1. 线路状态由 `request()` 按 `sourceId` 统一写入 `status`；**不要**再在 `getText` 里按域名猜源写状态（旧实现会把 hy/ry/bd/hh/sub 全记到 yy，失败也标 ok，已删除）。新增线路只需保证 `SOURCES` 里有对应对象。
2. 聚合排序 `mergeItems` 的 `priority`：`{ lz:5, ff:4, hy:3, ry:3, bd:2, hh:2, jy:2, yy:1, sub:1 }`，给 `xx` 定优先级。
3. 图片：`imgUrl`（`http://` 走代理；`https://` 直连，但 `doubanio.com`、`feifeiacc.vip` 因校验 Referer 会直接走代理）与 `imgProxy`（一律代理）。新图床若返回 418/503，把它补进 `IMG_REFERER_HOSTS`。
4. 片库排序：`sortNewest(items)` 按上映年份降序 → 更新时间降序 → id 兜底，空年份沉底；`byType`/`byTypes` 在非热度榜（`order !== 'hits'`）出口应用，热度榜保持上游顺序。选集分组标签：`player.js` 的 `groupLabel(g)` 取 `SOURCE_MAP[g.source].short → g.sourceName → g.from`，抽屉按钮、详情标签、播放器标题三处共用，勿再写死“线路 N”。
5. 搜索相关性：`matchKeyword(item, wd)` 在片名 / 副名 / 主演 / 导演文本中命中关键词（空格分词 AND）才保留，剔除上游松匹配联想片与默认片库；`search()` 出口过滤，超时对齐源 `timeout`，避免慢源被 12s 硬超时丢掉。`search: false` 的源直接返回 `unsupported`，搜索面板显示“无搜索”，`enrichDetail` 也会跳过。

### 5.4 代理白名单 `_worker.js`
- `API_HOSTS` 集合追加新上游域名（含 `www.` 变体）。
- 图床/媒体文件按扩展名自动放行（`MEDIA_RE` / `IMAGE_RE`），无需逐个加域名；m3u8 会被自动重写。
- 注意：**不要再新建 `functions/xx.js`**（1.1）；旧 `functions/img.js` 的 `HOST_OK` 仅作备用，可同步补图床域名。
- 新增静态目录时同步更新 `_worker.js` 顶部的 `PUBLIC_PATHS / PUBLIC_PREFIXES / INTERNAL_RE`：默认全部要登录，只有门禁页资源才放行。

### 5.5 静态数据兜底
- `data/books.json` 的 `repos` 加 `"xx": "data/"`。
- 建空兜底 `data/catalog-xx.json`：`{"items":[]}`。

### 5.6 全量采集脚本
- 复制 `scripts/build_jy.py` 为 `scripts/build_xx.py`，改：
  - `RAW`（原始缓存，断点续采）、`OUT`（分片输出）、`PROXY/API` 常量（可用环境变量覆盖）；
  - `TYPE_CAT`：tid → `movie/tv/variety/anime/short/sports/doc`；
  - `BLOCK_IDS`、`BLOCK_WORDS`；
  - 输出文件名 `top-xx/latest-xx/latest18-xx/home-xx`；
  - `index.json` 写入 `sources.xx`。
- 大分片走独立仓时：参照 `build_jy.py`，`SHARD` 指向分片仓，分片体写 `<shard>/data/xx/`，主仓只留索引与小文件（见第 10 节）。
- 跑全量（支持断点续采，原始缓存存 `xx-raw/`，已 gitignore）：
```bash
python3 scripts/build_xx.py            # 缺页续采 + 构建
python3 scripts/build_xx.py --build    # 仅用缓存重建
```

### 5.7 分类首屏分片
- `scripts/split_top_categories.py` 的 `SOURCES` 元组加入 `"xx"`。
- 生成小文件与计数：
```bash
python3 scripts/split_top_categories.py --counts
```
- 跑完检查 `data/topcat/xx/` 各文件 `total`；新线路没有的大类（如纪录片）在 `counts.json` 里把该计数置 0。
- 若分片体在独立仓、本地未检出：脚本自动回退用 `top-<源>.json` 的 `counts` 汇总计数（`_counts_from_top`），不扫分片体。

### 5.8 定时增量更新 `scripts/auto_update.py`
1. 常量：加 `XX = "https://<站点>/xx"`（直连源填上游；需走自有代理时填同源代理地址）。
2. `BLOCK_IDS` 加 `"xx": {tid}`。
3. 加 `XX_TYPE_CAT` 映射表；`category()` 识别 `xx` 走该表。
4. 来源表加 `"xx": "xml"`（json 源用 `"json"`）；URL 映射字典加 `xx: XX`；`main()` 来源表与 xml/json 分组同步补 `xx`。
5. 本地干跑验证（只抓当天、打印 today 条数，不写库）：
```bash
python3 - <<'PY'
import importlib.util
spec=importlib.util.spec_from_file_location("au","scripts/auto_update.py")
au=importlib.util.module_from_spec(spec); spec.loader.exec_module(au)
fresh,total=au.fetch_xml_today(au.XX,"xx")   # json 源用 fetch_json_today
print("total",total,"today",len(fresh))
PY
```

### 5.9 版本号与发布
- 版本号同步点：`version.txt`、`app.html` 内 css/js 的 `?v=`（`index.html` 是内联门禁，无需 bump）。规则：日期 + 字母递增，如 `20261215a`。
- 提交推送：
```bash
git add -A
git commit -m "新增 xx 线路：全量分片、分类首屏、代理白名单与增量更新"
git push origin main
```
- 等 CF 构建完成后按第 8 节核验。

---

## 6. 采集脚本说明

### 6.1 全量构建 `build_<源>.py`
- 阶段一：逐页抓上游 XML/JSON，原始结果存 `pages/<源>-raw/pgNNNN.json`，存在且 >100B 即跳过（可断点续采）。
- 阶段二：读全部原始缓存 → 去重 → 按 24MB 流式切分片 → 写 `pages/index.json` → 生成 `top/latest/latest18/home`。
- 失败重试：`get()` 内 4 次重试，指数退避；失败页记录到 `fails`，可重跑补齐。
- `build_jy.py` 环境变量：`SHARD_DIR`（分片仓根，默认 `../mujian-shard-04`）、`JY_API`（覆盖上游 URL）、`JY_WORKERS`（并发，默认 5）。

### 6.2 定时增量 `auto_update.py`
- 只收 `vod_time` 为当天（Asia/Shanghai）的条目；按 `vod_id` 去重合并进 `latest18-*` 与 `home-*`。
- 页面从新到旧翻，某页无当天条目即停止，不重下老数据。
- 无实际变化不写文件；工作流检测到无 diff 就不 commit、不触发部署。
- 环境变量：`MAX_PAGES=10`（每源翻页上限，安全阀）、`DATA_DIR`。
- 工作流 `.github/workflows/auto-update.yml`：
  - cron `17 */12 * * *`（UTC，北京时间约 08:17 / 20:17）；
  - 提交 glob：`data/home-*.json data/latest18-*.json`（新线路同名文件自动覆盖，无需改工作流）；
  - 可选 `CF_PAGES_DEPLOY_HOOK` 触发部署，否则靠 GitHub 集成自动构建。

### 6.3 分类首屏 `split_top_categories.py`
- 读 `top-<源>.json` 分组与 `config.js` 分类表，生成 `topcat/<源>/<分类>.json`（每文件 ≤120 条）和 `counts.json` 真实总数。
- 不带 `--counts` 复用已有 `counts.json`；带 `--counts` 全量重算计数。
- 分片体不在本地时（独立仓），计数回退 `top-<源>.json`；`shard_path()` 对 `jy` 回退到分片仓 `data/`。

---

## 7. 关键约束与红线

1. **单分片 < 25MB**：分片 `CAP=24MB` 留余量；超了前端拉取会失败/超时。
2. **文件总数 < 20000**：新增线路前估算分片数；图片不入库，走代理。
3. **大分片不进主仓**：主仓只放代码、索引、首屏小文件；全量分片放独立仓 + 独立 Pages 项目（第 10 节），避免主仓爆仓。
4. **内容屏蔽口径（按线路维护，不要一刀切）**：
   - 通用 `BLOCK_WORDS`：福利/擦边/里番/写真/约炮/色情/三级/电影解说 等关键词，按类型名过滤。
   - `BLOCK_IDS` 按 tid 屏蔽。**各线路口径不同**，接入前核对该线路 tid 清单。
   - **jy 金鹰口径（明确）**：屏蔽 tid `31`（预告片）、`47`（擦边短剧）；**伦理片 tid `8` 保留、归入电影，不屏蔽**。不要把"伦理"并入通用屏蔽。
5. **分类映射必须显式维护**：站点大类（movie/tv/variety/anime/short/sports/doc）与上游 tid 没有通用对应，每条线路都要在 `config.js`、`build_<源>.py`、`auto_update.py` 三处各写一份映射，缺一边就会出现分类数为 0 或归类错。
6. **代理域名白名单在 `_worker.js`**：`API_HOSTS` 决定 API 域名能否代理；图床/媒体按扩展名放行。旧 `functions/img.js` 的 `HOST_OK` 仅备用。
7. **直连不通的上游必须走代理**：采集侧用同源代理（CF 边缘可达上游）；浏览器端搜索/详情经 `/api/proxy`。
8. **不要把原始缓存 `pages/*-raw/` 提交入库**（已 gitignore）。
9. **版本号必须同步**：`version.txt` 与 `app.html` 的 `?v=` 一致，否则浏览器缓存旧 JS/CSS，改动不生效。
10. **播放流不做服务端转码**：浏览器直连播放 CDN；采集只存播放地址，m3u8/ts 经代理透传 + 列表重写，不转码。
11. **静态资源默认不公开**：只有 `PUBLIC_PATHS/PUBLIC_PREFIXES` 里的门禁页资源可匿名访问；`/data/*`、`/assets/js|css|vendor` 需登录；`scripts/`、`.github/`、`deploy/`、`SETUP.md`、`wrangler.toml` 等内部文件永远 404。新增目录先想清楚放不放行。
12. **口令/密钥只放 CF 环境变量**：`SITE_PASSCODE`、`SESSION_SECRET` 不写进仓库、不写进本文档；`123456` 只是本地静态兜底。
13. **不要给 `/app` 加反向跳转**：Pages 会把 `/app.html` 308 到 `/app`，反向 302 会死循环。
14. **Pages 的 JS/CSS 边缘缓存会绕过 Worker**：Cloudflare 会把 `.js/.css` 以约 4 小时边缘缓存，登录用户访问后匿名也可能取到；所以**不要把敏感数据放进 js/css**，片目数据只放 `/data/*.json`（JSON 不参与该缓存）。

---

## 8. 发布与核验清单

### 8.1 推送后等待构建
- push 到 `main` 后 CF 自动构建；约 1–2 分钟。
- 查线上版本：`curl -s https://tv8.us.ci/version.txt` 应等于新版本号。

### 8.2 线上核验（新增线路必做）
先做门禁回归（不带 cookie）：
- `curl -s -o /dev/null -w "%{http_code}" https://tv8.us.ci/SETUP.md` → **404**
- `curl -s -o /dev/null -w "%{http_code}" https://tv8.us.ci/data/latest-jy.json` → **404**
- `curl -s -o /dev/null -w "%{http_code}" https://tv8.us.ci/nope` → **404**
- `curl -s -o /dev/null -w "%{http_code}" https://tv8.us.ci/app.html` → **302**
- `curl -s -o /dev/null -w "%{http_code}" https://tv8.us.ci/` → **200**

再登录取会话 cookie（口令用 CF 环境变量里的 `SITE_PASSCODE`）：
```bash
curl -s -c /tmp/cj.txt -X POST "https://tv8.us.ci/api/login" \
  -H "content-type: application/json" -d "{\"password\":\"$SITE_PASSCODE\"}"
```
然后带 cookie 逐项验：
- 代理探活：`/api/proxy?u=<编码后的上游列表接口>` 返回上游 XML/JSON，HTTP 200。
- 分类：`/api/proxy?u=<上游>&ac=videolist&pg=1&t=<tid>` 200，条数与 `counts.json` 对得上。
- 中文搜索：`wd=<关键词>`（必须 URL 编码）200，出结果。
- 详情：`ac=detail&ids=<id>` 200，带 `dd flag` 播放线路与 m3u8 地址。
- 封面：`/api/proxy?u=<编码封面地址>` 返回 200 且 `content-type: image/*`。
- 播放流：curl 直连 m3u8 返回 `application/vnd.apple.mpegurl`，可起播（AES-128 时 key 也经代理）。
- 浏览器：线路切换面板出现新线路；片库分类计数正确；详情选集与起播正常（有画面、时间推进）；搜索出结果。
- 手机端：封面经代理加载、每行 3 卡、列表与详情可打开。

### 8.3 常用探活命令
```bash
curl -s https://tv8.us.ci/version.txt
curl -s -o /dev/null -w "%{http_code}\n" https://tv8.us.ci/SETUP.md   # 应为 404
curl -s -o /dev/null -w "%{http_code}\n" https://tv8.us.ci/nope       # 应为 404
curl -s -b /tmp/cj.txt "https://tv8.us.ci/api/proxy?u=$(python3 -c "import urllib.parse;print(urllib.parse.quote('https://<上游列表接口>'))")" | head -c 300
curl -s -b /tmp/cj.txt -o /dev/null -w "%{http_code} %{content_type}\n" \
  "https://tv8.us.ci/api/proxy?u=$(python3 -c "import urllib.parse;print(urllib.parse.quote('https://<封面地址>'))")"
```
> 代理查询中文关键词 `wd` 必须 URL 编码，未编码会 400。

---

## 9. 排障手册

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 站点打不开 / 一直门禁 | 域名被 SNI 拦截；CF 构建失败；会话过期 | 换 `*.pages.dev` 临时地址先测；查 CF 部署日志；本地写 `lc.session.v1` 兜底 |
| `/api/proxy` 返回 401 | 未登录 / 会话过期 | 重新 `POST /api/login` 取 `mj_auth` cookie；前端 401 会自动跳门禁 |
| `/api/proxy` 返回 403 host not allowed | 上游域名没进 `API_HOSTS`；非媒体扩展名 | 核对 `_worker.js` `API_HOSTS`；媒体按扩展名放行 |
| 片库「加载失败」 | 上游接口报错；代理超时；该源上游不可用 | 浏览器网络面板看 `/api/proxy?u=` 状态码；对照其它可播线路；详情兜底「匹配其它线路」 |
| 封面不出图、显示占位字 | 图床域名未放行；上游图床本身不通 | 图床域名确认可被 `MEDIA_RE/IMAGE_RE` 放行；走 `/api/proxy` 二次兜底；PC 能开不能证明手机通 |
| 搜索无结果 / 详情找不到 | 上游无此片；代理参数白名单漏字段；上游改版 | 检查 `api.js` 请求参数；网络面板看 `/api/proxy` 是否 200；换关键词复核 |
| 播放黑屏 / 起不来 | 播放 CDN 跨域缺 CORS；分片地址失效；流本身损坏 | curl 直连 m3u8 与首片 key/ts 看状态码；对照其它可播线路；该源兜底「匹配其它线路」 |
| 手机打不开、电脑能开 | 移动网络直连源站/图床被拦；图片未走代理 | 确认图片走 `/api/proxy`；API 走同源代理；PC 能开不能证明手机通 |
| 分类计数不对 / 某分类空 | `config.js` ids 与采集脚本 `TYPE_CAT` 不一致；counts 未重算 | 三处映射对齐（config/build/auto_update）；重跑 split 脚本 `--counts`；空分类计数置 0 |
| 改动上线后看不到 | 版本号没 bump，浏览器缓存旧资源 | 同步 `version.txt` 与 `app.html ?v=` 再发一次；强制刷新 |
| 登录后一直跳转/白屏 | `/app` 与 `/app.html` 互相 302 | 只让 `/app` 放行，不要再跳回 `/app.html`（3.6） |
| 匿名能下 `data/*.json` / `SETUP.md` | Worker 白名单漏了路径 | 核对 `_worker.js` 的 `PUBLIC_* / INTERNAL_RE`；用 8.2 门禁回归 |
| 海报 418/503 空白 | 豆瓣/非凡图床校验 Referer | 确认 `IMG_REFERER_HOSTS` 包含该域名，首次即走 `/api/proxy` |
| Actions 采集报错 | 海外 runner 直连上游不通；Token 无推送权限 | 采集改走同源代理；检查 `AUTO_UPDATE_TOKEN`；看 Actions 日志 |

### 已知死路 / 实测限制（避免重复踩坑）
- 本 VM 出口 ALB 会拦截 `cj.rycjapi.com`（503 envoy，TLS 被网关拦截）；只有 CF 边缘可达 → 采集与前端代理都走自有代理。
- 公共代理 codetabs / allorigins 访问 ry 上游返回 CF 521/522，不可用。
- `images.weserv.nl`、`6tv.cc.cd` 国内直连失败；只作为图片二次兜底。
- `sub`（速播）上游 `subocj.com` 本机可直连，播放 `play.xluuss.com`（AES-128，key 与分片均带 CORS），封面 `xl.xltupian.com` 走代理；接口无 CORS，搜索/详情经 `/api/proxy`。
- `hh`（花花）上游 `hhzyapi.com` 本机与 CF 边缘均可直连，播放 `play.hhuus.com` 的真实 m3u8（AES-128），封面 `hhmage.com` 需走代理；搜索/详情无 CORS，经 `/api/proxy`。
- `jy`（金鹰）上游 `jyzyapi.com`，图片 `image.jinyingimg.com`，播放 CDN `hd.kuktxu.com`，播放 flag `jinyingm3u8`；`pagesize` 被上游强制压到 20/页，分页以上游 `pagecount` 为准。
- `pagesize=100/200/500` 在部分上游被强制压到 20/页；分页页数以上游 `pagecount` 为准。
- 本地 `python3 http.server` 环境没有 Worker，`/api/proxy`、`/img`、`/<源>`、`/shard` 404 属正常，不能据此判断线上。
- `/img` 是遗留 Function 路径；线上封面实际经 `/api/proxy` 出图，不要依赖 `/img`。

---

## 10. 数据分仓（按线路拆 Pages 项目）

主仓只放代码、索引和首屏小文件（latest / top / topcat / home）。大分片按线路拆到独立仓 + 独立 Pages 项目，每条线路一个项目：

| 线路 | 分片 GitHub 仓 | Pages 项目 | 分片规模 | 前端/代理路径 |
| --- | --- | --- | --- | --- |
| lz | `caonima6669/mujian-shard-01` | `xiaoyao-lz` | 9 片 / 208 MB | `/shard/lz/00N.json` |
| ff | `caonima6669/mujian-shard-02` | `xiaoyao-ff` | 9 片 / 198 MB | `/shard/ff/00N.json` |
| hh | `caonima6669/mujian-shard-03` | `xiaoyao-hh` | 4 片 / 94 MB | `/shard/hh/00N.json` |
| jy | `caonima6669/mujian-shard-04` | `xiaoyao-jy` | 5 片 / 98 MB（120675 部） | `/shard/jy/00N.json` |
| yy / hy / ry / bd / sub | 按 `mujian-shard-0X` 顺延 | `xiaoyao-<源>` | 见 `data/pages/index.json` | `/shard/<源>/00N.json` |

- `data/pages/index.json` 每个分片带 `base: "/shard/"`，实际地址是 `base + file`。
- 分片同源代理（备用 `functions/shard/[[path]].js`）：`/shard/<线路>/00N.json` → `https://xiaoyao-<线路>.pages.dev/data/<线路>/00N.json`，边缘缓存 7 天。境内走主站域名，不依赖 `pages.dev`，不需要额外 DNS。
- **当前状态**：`jy` 分片仓 `mujian-shard-04` 已推送 `data/jy/001..005.json`；对应 Pages 项目 `xiaoyao-jy` **尚未在 CF 控制台创建**。由于前端运行时不读分片（1.2），项目未建不影响正常浏览、搜索、详情、起播；仅静态首屏缓存加速层未生效。
- 部署某条线路分片（需 `CLOUDFLARE_API_TOKEN`）：
```bash
# 方式一：deploy-shard.yml 手动触发，填 source / repo / project
# 方式二：wrangler
CLOUDFLARE_API_TOKEN=xxx npx wrangler@3 pages deploy <分片仓目录> \
  --project-name=xiaoyao-<线路> --branch=main
```
- 分片项目里的 `_headers` 带 `Access-Control-Allow-Origin: *`，便于以后直接跨域取。
- 环境约束：当前 VM **没有 GitHub API token**，不能自动改仓库可见性或建仓；CF 侧可用具备 Pages 编辑权限的 API Token 设置环境变量/部署（Token 不入库）。`xiaoyao-jy` 仍需手动创建。

---

## 11. jy 金鹰线路接入记录（备查）

- 上游：`https://jyzyapi.com/provide/vod/from/jinyingm3u8/at/xml/`（XML，苹果 CMS 格式）。
- 采集结果：120675 部，5 片约 98MB，1210 页，0 失败。
- 分类分布：movie 40647 / short 39260 / tv 15312 / sports 10391 / anime 9598 / variety 2958 / doc 2509。
- tid → 站点大类映射（`config.js`、`build_jy.py`、`auto_update.py` 三处一致）：
  - **movie**：2 电影、8 伦理片、9 动作、10 爱情、11 喜剧、12 科幻、13 恐怖、14 剧情、15 战争
  - **tv**：3 欧美剧、4 香港剧、5 韩剧、6 日剧、7 马泰剧、20 内地剧、28 台湾剧
  - **variety**：36 大陆综艺、37 日韩综艺、38 港台综艺、39 欧美综艺
  - **anime**：23 动画片、24 中国动漫、25 日本动漫、26 欧美动漫、48 AI漫剧
  - **short**：40 古装仙侠、41 现代都市、42 穿越年代、43 言情总裁、44 重生民国、45 反转爽剧、46 脑洞悬疑
  - **sports**：29 体育赛事、32 足球、33 篮球、34 台球、35 其他赛事
  - **doc**：16 记录片
- 屏蔽：`BLOCK_IDS.jy = [31, 47]`（31 预告片、47 擦边短剧）；伦理片 tid 8 保留。
- 已知数据情况：606 条无播放地址（其中 594 为体育赛事），按既有口径保留，详情兜底匹配其它线路；未发现屏蔽词泄漏，tid 31/47 未混入。
- 增量：`auto_update.py` 已接入 jy（URL/类型映射/屏蔽/来源表）；`auto-update.yml` 提交 glob 自动覆盖 jy，无需改工作流。

---

## 12. 接手第一步建议
0. 先读第 7 节红线与 3.6 门禁表，确认没有把内部文件或 `data/` 放成公开。
1. 读 `assets/js/config.js`（线路/分类/屏蔽）与 `assets/js/api.js`（代理解析 + 优先级），这两处决定全站行为。
2. 对照第 4 节数据字典，抽查 `data/pages/index.json`、`data/topcat/counts.json`、`home-<源>.json` 结构。
3. 新需求先判断属于哪一类：前端展示 / 数据采集 / 代理转发 / 部署配置，再按对应章节改。
4. 任何改完都走第 8.2 节线上核验；动数据脚本后先本地干跑增量，确认无重复、无错误再提交。

## 常用命令速查

```bash
# 本地预览
python3 -m http.server 8099

# 全量采集 / 重建（以 jy 为例）
python3 scripts/build_jy.py
python3 scripts/build_jy.py --build

# 分类首屏分片 + 计数
python3 scripts/split_top_categories.py --counts

# 手动触发增量（平时由 Actions 定时跑）
python3 scripts/auto_update.py

# 语法/配置校验
node --check assets/js/api.js
node -e "const fs=require('fs'),vm=require('vm');const c={window:{},console};vm.createContext(c);vm.runInContext(fs.readFileSync('assets/js/config.js','utf8'),c);console.log(c.window.MJ.SOURCES.map(x=>x.id));"

# 登录取会话 cookie（口令用环境变量 SITE_PASSCODE）
curl -s -c /tmp/cj.txt -X POST "https://tv8.us.ci/api/login" -H "content-type: application/json" -d "{\"password\":\"$SITE_PASSCODE\"}"

# 推送发布
git add -A && git commit -m "..." && git push origin main
```

---

## 13. 2026-12-15 修复记录（版本 20261215f）

本轮修复围绕「门禁只拦入口页」展开，均已上线：

1. **静态资源门禁收紧**：`/data/*`、`/assets/js|css|vendor` 需登录；`scripts/`、`.github/`、`deploy/`、`SETUP.md`、`wrangler.toml` 等内部文件永远 404；不存在的路径统一 404（不再回退成 200 门禁页）。
2. **轮换口令与会话密钥**：Pages 的 Production/Preview 已设置 `SITE_PASSCODE`、`SESSION_SECRET`；旧口令 401、旧 cookie 全部失效。口令值不在仓库/本文档里。
3. **修复 `/app` 重定向死循环**：Pages 把 `/app.html` 308 到 `/app`，Worker 不再反向跳。
4. **线路状态归属**：删除 `getText` 里按域名猜源写 `status` 的逻辑，状态只由 `request()` 按真实 `sourceId` 写。
5. **合并线路起播**：详情页「匹配其它线路」后，播放按钮改用合并后的 `groups`，匹配到的线路能在播放器里看到；匹配成功自动启用按钮。
6. **极速线路无搜索**：`config.js` 的 `yy` 标记 `search:false`，搜索面板显示「无搜索」，搜索/自动匹配跳过。
7. **分类映射补全**：`anime/ai` 补 `ff`，`sports` 四个子类补 `ff/yy` 空数组。
8. **图床 Referer**：豆瓣 `doubanio.com`、非凡 `feifeiacc.vip` 首次即走 `/api/proxy`，解决 418/503 空白海报。
9. **catalog 兜底**：补 `data/catalog-lz.json`、`catalog-ff.json`、`catalog-yy.json`。
10. **版本号**：`version.txt` 与 `app.html ?v=` 统一为 `20261215f`。

> **仍未处理**：GitHub 主仓目前是公开的，`data/*.json` 与本文档可从 GitHub 直接下载；站点侧门禁无法覆盖仓库内容，建议尽快把仓库改为 Private（见 3.1、第 7 节）。
