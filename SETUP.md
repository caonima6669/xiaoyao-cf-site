# 逍遥 XIAOYAO 影视站 — 搭建、接入与运维交接文档

> 这份文档面向接手者（人或任意 AI）：即使原始对话已关闭，照着本文即可复现部署、新增线路、排查故障。
> 文档以仓库当前现状为准；若代码与本文不一致，**以仓库代码为准**，并回头更新本文。

---

## 0. 一句话概览

一个纯静态前端 + Cloudflare Pages Functions 代理 + 静态分片 JSON 数据 + GitHub Actions 定时增量采集的私人影视聚合站。
片库数据不依赖后端数据库：全量片目在构建期被切成小 JSON 分片放仓库内，浏览器优先读小文件，深页/搜索/详情才回退全量分片或走上游代理。

### 当前线上快照（接手时先核对）

| 项 | 值 |
|---|---|
| 线上主域名 | `https://tv8.us.ci` |
| CF Pages 项目名 | `xiaoyao` |
| GitHub 仓 | `git@github.com:caonima6669/xiaoyao-cf-site.git` |
| 本地开发分支 | `cf-pages`；推送远端 `main`：`git push origin cf-pages:main` |
| 当前版本号 | 见 `version.txt`（页面静态资源 `?v=` 与之同步） |
| 已有线路 | `lz` 量子、`ff` 非凡、`yy` 极速、`hy` 虎牙、`ry` 如意、`bd` 豆瓣、`hh` 花花、`sub` 速播、`jy` 金鹰 |
| 采集约束 | 单文件 < 25MB；文件总数 < 20000；仓库大小无硬性限制 |

> 历史上 `6tv.cc.cd` 被 SNI 拦截不可用，`0tv.cc.cd` 是旧 GitHub Pages 未更新；主推 `tv8.us.ci`。

---

## 1. 架构总览

```
浏览器
  │  首页/片库/分类/深页：读仓库内静态 JSON（data/...），快、可被 CDN 缓存
  │  搜索 / 未命中详情：经同源 Pages Function 代理转发到上游 API（绕 CORS）
  │  封面图：经 /img 代理转发（白名单域名），边缘缓存
  ▼
Cloudflare Pages（项目 xiaoyao）
  ├── 静态资源：HTML / CSS / JS / data/ 全部在仓库内
  ├── Functions（functions/*.js，按文件名自动挂路由）
  │     ├── /img   封面图代理（白名单正则）
  │     ├── /hy    虎牙 XML 代理
  │     ├── /ry    如意 XML 代理
  │     └── /bd    豆瓣 XML 代理
  └── 部署触发：push 到 main（GitHub 集成自动构建）或手动 wrangler 部署

采集侧（与运行时分离）
  ├── 全量构建脚本 scripts/build_*.py：抓取上游 → 分片 → 生成首屏文件
  ├── 增量更新 scripts/auto_update.py：只抓当天更新，去重合并，无变化不写文件
  ├── GitHub Actions .github/workflows/auto-update.yml：每 12h 跑一次增量，有变更才提交推送
  └── 分类首屏分片 scripts/split_top_categories.py：按分类生成 ≤120 条小文件 + 真实总数
```

**核心提速思路**（改前端/加线路时不要破坏）：
- 首屏只加载 `latest-<源>.json`（最新 120）；
- 分类首屏读 `topcat/<源>/<分类>.json`（≤120 条小文件）；深页/年份地区筛选才回退全量分片；
- 详情优先在 `latest-*`、`latest18-*`、`home-*` 小文件里找，找不到才扫全量分片；
- 搜索只对代理源（`hy/ry/bd`）走 `/<源>` 代理，其余走静态分片。

---

## 2. 目录结构与职责

```
cf-site/
├── index.html              门禁页（输入访问密码进入）
├── app.html                主应用（SPA，hash 路由 #/home #/browse/... #/detail/...）
├── version.txt             当前版本号（与 HTML 内 ?v= 同步）
├── robots.txt              全站禁爬
├── _headers                data/ 静态文件的 CDN 缓存头
├── wrangler.toml           Pages 资源目录与 SPA 回退配置
├── assets/
│   └── js/
│       ├── config.js       线路表 SOURCES、分类表 CATEGORIES、屏蔽规则 BLOCK_IDS/WORDS、localStorage 键
│       ├── api.js          数据适配：静态分片读取、代理转发、图片代理、聚合优先级、重试
│       ├── app.js          页面渲染、路由、片库/分类/搜索/收藏/记录逻辑
│       ├── player.js       播放器（hls / 分片流）
│       ├── store.js        本地收藏/记录/设置读写
│       ├── auth.js         会话判定（服务端 cookie 优先，静态环境本地兜底）
│       └── gate.js         门禁页交互
├── functions/               Pages Functions（自动按文件名挂同源路由）
│   ├── img.js              封面图代理，HOST_OK 白名单正则
│   ├── hy.js / ry.js / bd.js  上游 XML 同域代理（UPSTREAM + ALLOWED 参数白名单）
├── data/
│   ├── books.json          各线路数据仓库基址（当前全部 "data/"，预留多仓拆分）
│   ├── catalog-<源>.json   空兜底 {"items":[]}，全量分片缺失时的降级
│   ├── pages/index.json    全量分片元数据：sources.<源>.pages[]（file/page/count/bytes）
│   ├── pages/<源>/001.json …  全量分片，结构 {"items":[...]}
│   ├── pages/<源>-raw/      采集原始缓存（已 gitignore，可断点续采，不入库）
│   ├── top-<源>.json       按类型分组的最新 120 + counts（分类筛选/筛选回退用）
│   ├── latest-<源>.json    最新 120 条（首屏/详情兜底）
│   ├── latest18-<源>.json  最新 18 条（增量合并、详情兜底）
│   ├── home-<源>.json      首页各模块最新 18 条
│   └── topcat/<源>/<分类>.json  分类首屏小文件 + total；topcat/counts.json 存真实总数
├── scripts/
│   ├── build_bd.py         豆瓣全量构建模板（最干净的新线路范本）
│   ├── build_ry.py         如意全量构建（代理版范本）
│   ├── build_hy_data.py / build_hy_shards.py  虎牙全量分片
│   ├── split_top_categories.py  生成 topcat 小文件与 counts.json
│   └── auto_update.py      定时增量更新（当天内容、去重、无变化不提交）
└── .github/workflows/
    ├── auto-update.yml     定时增量采集（cron 17 */12 * * *，UTC）
    └── cf-pages.yml        手动/Token 方式 wrangler 部署（备用）
```

---

## 3. 从零搭建（新机器 / 新仓复现）

### 3.1 前置条件
- 一个 GitHub 账号；仓库可私有。
- 一个 Cloudflare 账号；Pages 可绑定自定义域名。
- 本地：Python 3.12（采集脚本仅用标准库）、可选 Node（仅用于本地校验 JS 语法/配置）、git。

### 3.2 拉取与本地预览
```bash
git clone git@github.com:caonima6669/xiaoyao-cf-site.git
cd xiaoyao-cf-site
# 本地静态预览（无 Functions，/img /hy /ry /bd 会 404，封面占位属正常，不代表线上）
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

**方式 B：Wrangler / Actions Token 部署（备用，见 `.github/workflows/cf-pages.yml`）**
- 需要 GitHub Secret：`CLOUDFLARE_API_TOKEN`（有 Pages 编辑权限）。
- 工作流会自动 `pages project create xiaoyao`（已存在则忽略），再 `pages deploy . --project-name=xiaoyao --branch=main`。

### 3.4 绑定域名
- Pages 项目 → Custom domains → 添加 `tv8.us.ci`，按提示在 DNS 加 CNAME/记录，等待证书签发。
- 备选域名同理；被运营商 SNI 拦截的域名不要作为主推。

### 3.5 GitHub Secrets（按需）
| Secret 名 | 用途 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | `cf-pages.yml` 用 Token 部署 Pages |
| `AUTO_UPDATE_TOKEN` | `auto-update.yml` 增量采集后 `git push` 的凭证（缺省回退 `github.token`） |
| `CF_PAGES_DEPLOY_HOOK` | 可选：采集提交后主动触发一次 Pages 部署；不设则靠 GitHub 集成自动构建 |

### 3.6 访问门禁
- 静态环境（pages.dev / workers.dev / 自定义域名 / file: / `?static`）走本地兜底密码；`auth.js` 内 `LOCAL_PASS` 为兜底口令（base64）。
- 若未来加服务端会话，`/api/session`、`/api/login` 由 Worker 提供；当前纯静态，无需后端。

---

## 4. 数据文件格式字典

> 所有 JSON 均 `ensure_ascii=False, separators=(",",":")` 紧凑写入；写文件先写 `.tmp` 再 `os.replace` 原子替换。

### 4.1 `data/books.json`
```json
{ "repos": { "lz": "data/", "ff": "data/", "bd": "data/" } }
```
`baseFor(源)` 据此拼数据基址；预留把某线路数据拆到独立仓/独立基址。

### 4.2 `data/pages/index.json`
```json
{
  "pageLimitMB": 24,
  "sources": {
    "bd": { "pages": [
      { "file": "bd/001.json", "page": 1, "count": 22612, "bytes": 25165469 }
    ] }
  }
}
```
前端按 `pages[].file` 顺序并发拉取分片（最多 3 并发），合并成全量列表。

### 4.3 全量分片 `data/pages/<源>/NNN.json`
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
{ "updated": "...", "source": "bd", "cat": "movie", "count": 120, "total": 36915, "items": [...] }
```
- 子分类文件名：`<主分类>-<子分类>.json`，如 `tv-jpk.json`。
- `data/topcat/counts.json`：顶层 `{ <源>: { all, movie, tv, variety, anime, doc, short, sports, "<主>-<子>": n } }`，供 UI 显示「共 N 部作品」。某线路没有的分类计数写 0，不要留空回退成全量。

---

## 5. 新增一条线路（标准流程，照 `bd` 范本）

> 假设新线路 id 取 `xx`，上游为 XML（JSON 线路同理，参考 `lz/ff`）。每一步都不能漏，漏一处线上就会缺对应能力。

### 5.1 探测上游
1. 先用 curl 直连上游，确认返回格式（json/xml）、`recordcount`、`pagecount`、`pagesize` 是否被强制、字段是否齐全（pic/year/area/actor/director/dl/des）。
2. 记录：播放 flag、图片域名、播放 CDN 域名、各 tid → 站点大类的映射、需要屏蔽的 tid/关键词。
3. 判断可达性：
   - 采集机/海外 runner 直连不通、只有 CF 边缘能到 → 必须走自有 Pages Function 代理（同 `ry`）。
   - 直连可达 → 采集可直连；但搜索/详情在浏览器端仍建议评估是否需要代理（跨域 CORS）。

### 5.2 前端配置 `assets/js/config.js`
1. `SOURCES` 数组追加对象：`id/name/short/en/api/format/detail/timeout/color/note`。
2. `CATEGORIES` 每个主分类与子分类的 `ids` 里补 `xx: [...]`；没有的子分类写空数组 `[]`。
3. `BLOCK_IDS.xx = [屏蔽 tid]`；`BLOCK_WORDS` 已含通用成人/解说关键词，按需补充。

### 5.3 前端适配 `assets/js/api.js`
1. 图片代理正则 `NEED_IMG_PROXY`：新图片域名关键字加入（命中即走 `/img`）。
2. 上游域名 → 源 id 识别（`srcId` 三元链）：按域名关键字识别，兜底到 `yy`。
3. 若需要代理：`PROXY_SOURCES.xx = '/xx'`；`proxyApi` 白名单参数已含 `ac,pg,t,ids,wd,pagesize`。
4. 聚合排序 `priority`：`{ lz:3, bd:2, ry:2, hy:2, ff:2, yy:1 }`，给 `xx` 定优先级。

### 5.4 图片白名单 `functions/img.js`
- `HOST_OK` 正则追加新图片域名（可写通配，如 `bdzyimg\d*\.com`）。未加白名单的封面会被 `/img` 拒 403。

### 5.5 代理 Function（仅代理源需要）
- 复制 `functions/hy.js`（或 `bd.js`）为 `functions/xx.js`：
  - `UPSTREAM` 改为新上游；
  - `ALLOWED` 保持参数白名单；
  - 带浏览器 UA / Referer；返回 `access-control-allow-origin: *`，缓存 5 分钟。
- 注意：Function 文件名即路由（`xx.js` → `/xx`）。

### 5.6 静态数据兜底
- `data/books.json` 的 `repos` 加 `"xx": "data/"`。
- 建空兜底 `data/catalog-xx.json`：`{"items":[]}`。

### 5.7 全量采集脚本
- 复制 `scripts/build_bd.py` 为 `scripts/build_xx.py`，改：
  - `RAW = pages/xx-raw`、`OUT = pages/xx`、`PROXY/API` 常量（可用环境变量覆盖）；
  - `TYPE_CAT`：tid → `movie/tv/variety/anime/short/sports/doc`；
  - `BLOCK_IDS`、`BLOCK_WORDS`；
  - 输出文件名 `top-xx/latest-xx/latest18-xx/home-xx`；
  - `index.json` 写入 `sources.xx`。
- 跑全量（支持断点续采，原始缓存存 `xx-raw/`，已 gitignore）：
```bash
python3 scripts/build_xx.py            # 缺页续采 + 构建
python3 scripts/build_xx.py --build    # 仅用缓存重建
```

### 5.8 分类首屏分片
- `scripts/split_top_categories.py` 的 `SOURCES` 元组加入 `"xx"`。
- 生成小文件与计数：
```bash
python3 scripts/split_top_categories.py --counts
```
- 跑完检查 `data/topcat/xx/` 各文件 `total`；新线路没有的大类（如纪录片）在 `counts.json` 里把该计数置 0。

### 5.9 定时增量更新 `scripts/auto_update.py`
1. 常量：加 `XX = "https://<站点>/xx"`（代理源走自有代理；直连源填上游）。
2. `BLOCK_IDS` 加 `"xx": {tid}`。
3. 加 `XX_TYPE_CAT` 映射表；`category()` 识别 `xx` 走该表。
4. 来源表加 `"xx": "xml"`（json 源用 `"json"`）；URL 映射字典加 `xx: XX`。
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

### 5.10 版本号与发布
- 版本号三处同步：`index.html`、`app.html`、`version.txt`（当前规则：日期 + 字母递增，如 `20261214cb`）。
- 提交推送：
```bash
git add -A
git commit -m "新增 xx 线路：全量分片、分类首屏、代理与增量更新"
git push origin cf-pages:main
```
- 等 CF 构建完成后按第 9 节核验。

---

## 6. 采集脚本说明

### 6.1 全量构建 `build_<源>.py`
- 阶段一：逐页抓上游 XML/JSON，原始结果存 `pages/<源>-raw/pgNNNN.json`，存在且 >100B 即跳过（可断点续采）。
- 阶段二：读全部原始缓存 → 去重 → 按 24MB 流式切分片 → 写 `pages/index.json` → 生成 `top/latest/latest18/home`。
- 失败重试：`get()` 内 4 次重试，指数退避；失败页记录到 `fails`，可重跑补齐。

### 6.2 定时增量 `auto_update.py`
- 只收 `vod_time` 为当天（Asia/Shanghai）的条目；按 `vod_id` 去重合并进 `latest18-*` 与 `home-*`。
- 页面从新到旧翻，某页无当天条目即停止，不重下老数据。
- 无实际变化不写文件；工作流检测到无 diff 就不 commit、不触发部署。
- 环境变量：`MAX_PAGES=10`（每源翻页上限，安全阀）、`DATA_DIR`。
- 工作流 `.github/workflows/auto-update.yml`：
  - cron `17 */12 * * *`（UTC，北京时间约 08:17 / 20:17）；
  - 提交 glob：`data/home-*.json data/latest18-*.json`；
  - 可选 `CF_PAGES_DEPLOY_HOOK` 触发部署，否则靠 GitHub 集成自动构建。

### 6.3 分类首屏 `split_top_categories.py`
- 读 `top-<源>.json` 分组与 `config.js` 分类表，生成 `topcat/<源>/<分类>.json`（每文件 ≤120 条）和 `counts.json` 真实总数。
- 不带 `--counts` 复用已有 `counts.json`；带 `--counts` 全量重算计数。

---

## 7. 关键约束与红线

1. **单文件 < 25MB**：分片 `CAP=24MB` 留余量；超了前端拉取会失败/超时。
2. **文件总数 < 20000**：新增线路前估算分片数；图片不入库，走代理。
3. **内容屏蔽**：成人/伦理/擦边/情色/里番/写真/约炮/色情/三级/电影解说 一律过滤；`BLOCK_IDS` 按 tid 屏蔽，`BLOCK_WORDS` 按类型名关键词屏蔽。新线路上线前核对屏蔽清单。
4. **分类映射必须显式维护**：站点大类（movie/tv/variety/anime/short/sports/doc）与上游 tid 没有通用对应，每条线路都要在 `config.js` 和采集脚本两处各写一份映射，缺一边就会出现分类数为 0 或归类错。
5. **图片域名白名单两处都要加**：`api.js` 的 `NEED_IMG_PROXY`（决定是否走代理）和 `functions/img.js` 的 `HOST_OK`（代理是否放行）。
6. **代理参数白名单**：`functions/*.js` 只透传 `ALLOWED` 内参数，防止代理被当开放中转。
7. **直连不通的上游必须走代理**：采集侧用自有 `/<源>` 代理（CF 边缘可达上游）；浏览器端搜索/详情同理。
8. **不要把原始缓存 `pages/*-raw/` 提交入库**（已 gitignore）。
9. **版本号必须三处同步**，否则浏览器缓存旧 JS/CSS，改动不生效。
10. **播放流不做服务端转码**：浏览器直连播放 CDN；采集只存播放地址，不代理 m3u8/ts。

---

## 8. 发布与核验清单

### 8.1 推送后等待构建
- push 到 `main` 后 CF 自动构建；约 1–2 分钟。
- 查线上版本：`curl -s https://tv8.us.ci/version.txt` 应等于新版本号。

### 8.2 线上核验（新增线路必做）
- 静态数据可达：`/data/pages/<源>/001.json`、`/data/topcat/<源>/movie.json`、`/data/home-<源>.json` 返回 200。
- 代理探活：`curl "https://tv8.us.ci/<源>?ac=videolist&pg=1"` 返回上游 XML/JSON。
- 图片代理：`/img?u=<编码后封面地址>` 返回 200 且 `content-type: image/*`。
- 浏览器：线路切换面板出现新线路；首页各模块 2 行（PC 每行 7 个）；片库分类计数正确；详情选集与起播正常（`video.readyState=4`、有画面、时间推进）；搜索经代理出结果。
- 手机端：封面经代理加载、每行 3 卡、列表与详情可打开。

### 8.3 常用探活命令
```bash
curl -s https://tv8.us.ci/version.txt
curl -o /dev/null -w "%{http_code} %{size_download}\n" https://tv8.us.ci/data/pages/bd/001.json
curl "https://tv8.us.ci/bd?ac=videolist&pg=1" | head -c 300
curl -o /dev/null -w "%{http_code} %{content_type}\n" "https://tv8.us.ci/img?u=$(python3 -c "import urllib.parse;print(urllib.parse.quote('https://<封面地址>'))")"
```
> 代理查询中文关键词 `wd` 必须 URL 编码，未编码会 400。

---

## 9. 排障手册

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 站点打不开 / 一直门禁 | 域名被 SNI 拦截；CF 构建失败；会话过期 | 换 `*.pages.dev` 临时地址先测；查 CF 部署日志；本地写 `lc.session.v1` 兜底 |
| 片库「加载失败」 | 全量分片缺失/损坏；`index.json` 无该源；首屏小文件缺失 | 核对 `data/pages/index.json` 的 `sources.<源>`；重跑 `build_<源>.py --build` 与 `split_top_categories.py --counts` |
| 封面不出图、显示占位字 | 图片域名没进白名单；上游图床本身不通 | 同时加 `api.js` 正则与 `img.js` `HOST_OK`；走 `/img` 二次兜底（weserv） |
| 搜索无结果 / 详情找不到 | 代理源没配 `PROXY_SOURCES`；代理 Function 未上线；参数白名单漏字段 | 检查 `api.js` 代理映射、`functions/<源>.js`；浏览器网络面板看 `/<源>?` 是否 200 |
| 播放黑屏 / 起不来 | 播放 CDN 跨域缺 CORS；分片地址失效；流本身损坏 | curl 直连 m3u8 与首片 jpeg/ts 看状态码；对照其它可播线路；该源兜底「匹配其它线路」 |
| 手机打不开、电脑能开 | 移动网络直连源站/图床被拦；图片未走代理 | 确认图片走 `/img`；代理源走同源 Function；PC 能开不能证明手机通 |
| 分类计数不对 / 某分类空 | `config.js` ids 与采集脚本 `TYPE_CAT` 不一致；counts 未重算 | 两处映射对齐；重跑 split 脚本 `--counts`；空分类计数置 0 |
| 改动上线后看不到 | 版本号没 bump，浏览器缓存旧资源 | 同步三处版本号再发一次；强制刷新 |
| Actions 采集报错 | 海外 runner 直连上游不通；Token 无推送权限 | 采集改走自有代理 `/<源>`；检查 `AUTO_UPDATE_TOKEN`；看 Actions 日志 |

### 已知死路 / 实测限制（避免重复踩坑）
- 本 VM 出口 ALB 会拦截 `cj.rycjapi.com`（503 envoy，TLS 被网关拦截）；只有 CF 边缘可达 → 采集与前端代理都走自有 Function。
- 公共代理 codetabs / allorigins 访问 ry 上游返回 CF 521/522，不可用。
- `images.weserv.nl`、`6tv.cc.cd` 国内直连失败；只作为 `/img` 的二次兜底。
- `sub`（速播）上游 `subocj.com` 本机可直连，播放 `play.xluuss.com`（AES-128，key 与 `g.xlzyd.com:9999` 分片均带 CORS），封面 `xl.xltupian.com` 走 `/img`；接口无 CORS，搜索/详情走自有 `/sub` 代理。
- `hh`（花花）上游 `hhzyapi.com` 本机与 CF 边缘均可直连，播放地址为 `play.hhuus.com` 的真实 m3u8（AES-128，key 与分片均带 CORS），封面 `hhmage.com` 需走 `/img`；搜索/详情无 CORS，走自有 `/hh` 代理。
- `pagesize=100/200/500` 在部分上游被强制压到 20/页；分页页数以上游 `pagecount` 为准。
- 本地 `python3 http.server` 环境没有 Pages Functions，`/img /hy /ry /bd` 404 属正常，不能据此判断线上。

---

## 10. 常用命令速查

```bash
# 本地预览
python3 -m http.server 8099

# 全量采集 / 重建（以 bd 为例）
python3 scripts/build_bd.py
python3 scripts/build_bd.py --build

# 分类首屏分片 + 计数
python3 scripts/split_top_categories.py --counts

# 手动触发增量（平时由 Actions 定时跑）
python3 scripts/auto_update.py

# 语法/配置校验
node --check assets/js/api.js
node -e "const fs=require('fs'),vm=require('vm');const c={window:{},console};vm.createContext(c);vm.runInContext(fs.readFileSync('assets/js/config.js','utf8'),c);console.log(c.window.MJ.SOURCES.map(x=>x.id));"

# 推送发布
git add -A && git commit -m "..." && git push origin cf-pages:main
```

---

## 11. 接手第一步建议
1. 读 `assets/js/config.js`（线路/分类/屏蔽）与 `assets/js/api.js`（静态读取 + 代理 + 优先级），这两处决定全站行为。
2. 对照第 4 节数据字典，抽查 `data/pages/index.json`、`data/topcat/counts.json`、`home-<源>.json` 结构。
3. 新需求先判断属于哪一类：前端展示 / 数据采集 / 代理转发 / 部署配置，再按对应章节改。
4. 任何改完都走第 8.2 节线上核验；动数据脚本后先本地干跑增量，确认无重复、无错误再提交。

## 数据分仓（按线路拆 Pages 项目）

主仓只放代码、索引和小文件（latest / top / topcat / home）。大分片按线路拆到独立 Pages 项目，每条线路一个项目：

| 线路 | Pages 项目 | 分片 | 前端路径 |
| --- | --- | --- | --- |
| lz | `xiaoyao-lz` | 9 片 / 208 MB | `/shard/lz/00N.json` |
| ff | `xiaoyao-ff` | 9 片 / 198 MB | `/shard/ff/00N.json` |
| yy | `xiaoyao-yy` | 10 片 / 221 MB | `/shard/yy/00N.json` |
| hy | `xiaoyao-hy` | 4 片 / 95 MB | `/shard/hy/00N.json` |
| ry | `xiaoyao-ry` | 6 片 / 142 MB | `/shard/ry/00N.json` |
| bd | `xiaoyao-bd` | 3 片 / 49 MB | `/shard/bd/00N.json` |
| hh | `xiaoyao-hh` | 4 片 / 94 MB | `/shard/hh/00N.json` |
| sub | `xiaoyao-sub` | 4 片 / 96 MB | `/shard/sub/00N.json` |
| jy | `xiaoyao-jy` | 5 片 / 98 MB | `/shard/jy/00N.json`（分片仓 `caonima6669/mujian-shard-04`，`data/jy/`） |

- `data/pages/index.json` 每个分片带 `base: "/shard/"`，实际地址是 `base + file`。
- `functions/shard/[[path]].js` 同源代理：`/shard/<线路>/00N.json` → `https://xiaoyao-<线路>.pages.dev/data/<线路>/00N.json`，边缘缓存 7 天。境内走主站域名，不依赖 `pages.dev`，不需要额外 DNS。
- 更新某条线路分片：
  `CLOUDFLARE_API_TOKEN=xxx npx wrangler@4 pages deploy <目录> --project-name=xiaoyao-<线路> --branch=main`
- 分片项目里的 `_headers` 带 `Access-Control-Allow-Origin: *`，便于以后直接跨域取。
