# A号电影院 · 自动更新（采集更新管）

> **说明：本项目为个人测试脚本，仍在开发中，尚未开发完成，仅用于技术测试；仓库不存储任何影视、音频、图片文件或播放地址，也不提供任何影视资源。**

这个仓库只干一件事：**每天定时去上游采集新片 → 把变化推给 A 号 Cloudflare Pages → 推完把本地数据删干净**。
它**不存数据**：没有片目 JSON、没有海报图片，只有脚本 + 一份文本 manifest（路径 → hash）。

## 仓库里有什么

- `scripts/update_site.py` — 每日更新入口：拉现存 data → 跑 `auto_update` → 对比 manifest → 增量部署 `xiaoyao`（有数据变化时顺手把站点版本号 `version.txt`/`app.html`/`index.html`/`api.js`/`sw.js` 升一档，让回访用户的 Service Worker 清旧缓存）→ 调 `update_detail`
- `scripts/update_detail.py` — 把今天的新片补进详情桶 `data/<src>/dNNN.json`（fnv1a(id)%512），增量部署 `xiaoyao-detail`
- `scripts/update_match.py` — 把新片补进「匹配其它线路」索引 `data/match/mNNN.json`（titleKey → fnv % 128），随 `xiaoyao` 一起部署
- `scripts/update_list.py` — 把新片写进片库分页 `list/<src>/<cat>/pNNN.json`（主分类/子分类/all）：新片按 vod_time 倒序插到最前、顺延重排整列分页，已有 id 原位改字段；增量部署 `xiaoyao-list2`，并更新 `list/meta.json`
- `scripts/update_sprite.py` — 每日增量精灵图：今天新片的海报查 `data/sprite/bXXX.bin` 没有的 → 下载 → 按槽位拼成新 sheet（每天从新 sheet 起，`manifests/sprite_state.json` 的 `next_sheet` 递增，老 sheet 不改）→ 传 `xiaoyao-covers2` → 索引桶 + `meta.json` 并进 `xiaoyao` 同一次部署
- `scripts/auto_update.py` — 19 条源抓「今日更新」条目，写 `data/home-*.json`、`data/catalog/*.json`、搜索索引（19 源抓取 + 分类 + 搜索索引构建）
- `scripts/build_catalog_search.py` / `type_rules.py` / `catalog_type_map.json` — 分类与搜索索引构建
- `scripts/cf_pages_api.py` — CF Pages 增量部署（check-missing → upload → upsert-hashes → deployment）
- `manifests/<project>.tsv.gz` — 5 个 CF Pages 项目的**全站清单**（`路径\thash`），每次更新后只提交这个文件的 diff
- `site_headers` — 主站的 `_headers` 规则（部署时作为独立文件字段提交，不能进 manifest）
- `.github/workflows/update.yml` — 单一顺序更新 workflow（每 12 小时 + 手动触发）：一个 job 里先每日更新 → 再 VIP 更新，共用同一 concurrency 组

## 5 个 CF Pages 项目

| 项目 | 内容 |
|---|---|
| `xiaoyao` | 主站（前端 + data：home / catalog / search / match / topcat + `data/sprite/bXXX.bin` 精灵图槽位索引） |
| `xiaoyao-list2` | 片库静态分页（list/…/pNNN.json） |
| `xiaoyao-detail` | 详情播放地址桶（data/<src>/dNNN.json） |
| `xiaoyao-covers1` | 封面精灵图：主线路 s00000–s08499 + VIP 线路 s16992–s21240（_headers 长缓存 immutable） |
| `xiaoyao-covers2` | 封面精灵图：主线路 s08500–s16991 + VIP 线路 s21241–s25480（_headers 长缓存 immutable） |

前端接精灵图：`api.js` 的 `spriteSlice(pic)` 按 fnv1a32(归一化海报 URL) 高 12 位读 `data/sprite/bXXX.bin`（每桶 ~5KB，条目 7 字节：hash u32 + 槽位 u24）拿到槽位 → `app.js` 的 `watchSprites()` 在 `img[data-orig]` 快进视口时把 `src` 换成 `xiaoyao-covers1/2` 的精灵图并用 `object-view-box: inset(...)` 切出 140×200 那一格（只有 Chrome 系支持；查不到槽位/其它浏览器保持原海报直连）。VIP 线路（vip/vip2/vip3/vip4/vip5）的海报同样走这套：槽位接在主线路后面（1699158–2548021，sheet s16992–s25480 共 8489 张），VIP 片库/搜索的懒加载（`setupVipLazy`）在加载前先查索引、命中就切精灵图。

每日新片的精灵图由 `update_sprite.py` 在 Actions 里增量补：新海报排在 `next_sheet`（初始 25481，都在 covers2）起的新 sheet 里，每天 ≤100 张就 1 张新 sheet；槽位号 = sheet×100+格。旧 sheet 一律不动（covers 是 immutable 长缓存）。VIP 大索引上线前它会自动跳过（看线上 `meta.json` 的 `vip` 标记，云主机全量建索引时写上；老索引没字段才退回 `entries`<250万的旧判断）——不拿条目数当门槛，以后删线路/删数据条目变少也不会误判停更。

精灵图编号物理隔离：普通更新用 `next_sheet`（0..59999），VIP 更新用 `next_sheet_vip`（60000..99999），两边各自计数互不占用；covers2 到 19,900 冻结切 covers3 时 `project_split.json` 同时记录 `split_sheet` / `split_sheet_vip` 两个起始号，前端 `api.js` 按号段路由。部署前会检查新 sheet 是否已存在于任意 covers 清单，重复即中止。

## 更新流程（每次跑）

1. 从 `https://xiaoyao-9dw.pages.dev` 把当前 `data/`（home-*.json、catalog、search）拉到 runner 临时目录（`.gitignore` 忽略，不进库）
2. `auto_update.main()`：19 条上游 API 抓今天更新的片子 → 更新 home、catalog、搜索索引
3. 逐个文件算 CF Pages 资产 hash（blake3(base64(内容)+扩展名)[:32]），跟 manifest 对比：
   - 变了的文件 → check-missing → 只上传 CF 缺的 → upsert-hashes
   - 用「整站 manifest（旧 hash + 新 hash）」建一次 deployment（`xiaoyao`），带 `_headers` 文件字段
   - 有变化时版本号升一档（同 `scripts/bump.sh` 的 5 个文件），否则回访用户会一直读 SW 里的旧缓存
4. `update_match.merge(fresh_by_source, changed)`：新片并进 `data/match/mNNN.json`（匹配其它线路），随主站一起上传
5. `update_sprite.update(fresh_by_source)`：新片海报补进精灵图（下海报 → 拼新 sheet 传 covers2 → 索引桶 + `meta.json` 进 changed，随主站一起传）；VIP 索引没上线时跳过
6. `update_detail.update(fresh_by_source)`：今日新片写进详情桶（已有行有新集数/新播放地址就覆盖）→ 同样走 check-missing → upload → deployment（`xiaoyao-detail`），并更新其 `meta.json`
7. `update_list.update(fresh_by_source)`：今日新片写进片库分页（新片插最前、整列分页顺延重排）→ 增量部署 `xiaoyao-list2`，更新 `list/meta.json`
8. 写回 `manifests/*.tsv.gz`（含 covers2 的 manifest）和 `manifests/sprite_state.json`；workflow 只 `git add manifests/` 提交这几份文本
9. runner 结束自动销毁，`data/` 不提交、不残留

## 约定

- **绝不在仓库里存数据/图片**；`data/` 永远被 .gitignore 忽略
- secrets：`CLOUDFLARE_API_TOKEN`（A 号账号 Pages 权限）、`CF_ACCOUNT_ID`
- 跑完不 commit 任何采集内容；只有 manifest 文本会变
- 定时 `cron: "41 1,13 * * *"`（UTC）≈ 北京时间 09:41 / 21:41

## VIP 线路顺序更新（同一 update.yml，每日更新之后跑）

`scripts/vip_update.py` 在同一个 `.github/workflows/update.yml` 里排在每日更新后面串行执行（单 job，日常→VIP 提交成功后才进入下一步）：

1. `scripts/vip/crawl_vip*.py` 抓五条 VIP 源站 → runner 临时缓存（`_vipwork/`，不进库）；每条线最多 1 分钟，超时/没进展/失败直接跳过该线（保留线上旧数据，不重试）
2. `scripts/vip/build_vip_data.py` 构建各线静态片库（list/detail/search/meta）→ `xiaoyao-vip`（vip..vip5 合一个项目）
3. `scripts/vip/build_vip_match.py` 构建跨 VIP 匹配索引 → `xiaoyao-vip-match`
4. 两个 VIP 项目走 CF Pages API 增量部署（同一个A号账号），manifest 存 `manifests/xiaoyao-vip*.tsv.gz`
5. `update_sprite.update_urls(VIP 全部封面 URL)`：索引里没有的新 VIP 封面 → 下载 → 拼新 sheet 传 `xiaoyao-covers2` → 索引桶 + meta 并进 `xiaoyao` 部署（bump 版本号）；下载失败/坏图/裂图直接丢弃并记入死图清单，不占槽位不拼 sheet
6. VIP 新 sheet 用独立计数器 `next_sheet_vip`（60000 起）且文件名以 `v` 开头（`v60000.webp` 起），普通用 `s` 开头（0..59999）；两套编号物理隔离，发布前查重，重复即中止

防撞靠三层：单 workflow 单 job 顺序执行、同一 concurrency 组（手动/定时都只能排队）、普通与 VIP 精灵图号段物理隔离 + 发布前重复校验。workflow 内 `git rebase origin/main && git push` 失败会直接报错退出，不吞错。


## 其他站

A 号账号里除电影院外的其他站（居家电视 / 游戏厅 / 听书吧 / 观阴书院 / 传奇 / YSD 等）不归本仓库管，各自照原来的方式更新。
