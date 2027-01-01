#!/usr/bin/env python3
"""VIP 线路按 vod_id 存储的增量库（sqlite，放在每条线的缓存目录里）。

作用：
  · 首次（缓存里还是旧的按页 raw 快照）把整份 raw 灌成按 vod_id 去重后的库，标记 complete；
  · 之后每次抓源只抓最新几页，拿 vod_id 和库里已有记录比对，新片插入、老片刷新，
    再也不会因为源站翻页位移把边界条目丢掉；
  · build_vip_data.py 直接从这个库出静态数据，不依赖页码顺序。
"""
import json
import os
import sqlite3

DB_NAME = "vip_items.sqlite"


class VipStore:
    def __init__(self, cache_dir):
        self.cache_dir = cache_dir
        os.makedirs(cache_dir, exist_ok=True)
        self.path = os.path.join(cache_dir, DB_NAME)
        self.conn = sqlite3.connect(self.path)
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.execute("CREATE TABLE IF NOT EXISTS items (vod_id TEXT PRIMARY KEY, data TEXT NOT NULL)")
        self.conn.execute("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)")
        self.conn.commit()

    def is_complete(self):
        try:
            row = self.conn.execute("SELECT v FROM meta WHERE k='complete'").fetchone()
        except sqlite3.DatabaseError:
            return False
        return bool(row and row[0] == "1")

    def count(self):
        return self.conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]

    def existing_ids(self, ids):
        ids = [str(x) for x in ids if x is not None]
        out = set()
        for i in range(0, len(ids), 80):
            chunk = ids[i:i + 80]
            q = "SELECT vod_id FROM items WHERE vod_id IN (%s)" % ",".join("?" * len(chunk))
            for (v,) in self.conn.execute(q, chunk):
                out.add(v)
        return out

    def upsert(self, items):
        rows = []
        for it in items:
            vid = it.get("vod_id")
            if vid is None:
                continue
            rows.append((str(vid), json.dumps(it, ensure_ascii=False, separators=(",", ":"))))
        if rows:
            self.conn.executemany(
                "INSERT INTO items(vod_id,data) VALUES(?,?) "
                "ON CONFLICT(vod_id) DO UPDATE SET data=excluded.data", rows)
            self.conn.commit()
        return len(rows)

    def set_meta(self, key, value):
        self.conn.execute("INSERT INTO meta(k,v) VALUES(?,?) "
                          "ON CONFLICT(k) DO UPDATE SET v=excluded.v", (key, str(value)))
        self.conn.commit()

    def get_meta(self, key, default=""):
        row = self.conn.execute("SELECT v FROM meta WHERE k=?", (key,)).fetchone()
        return row[0] if row else default

    def seed_from_raw(self, raw_dir):
        """把完整 raw 页缓存一次性灌进库（单事务，失败自动回滚，raw 原样保留）。"""
        # 倒序读：老的页先写、最新页（0001）最后写，保证同一 vid 以最新页的数据为准
        files = sorted((f for f in os.listdir(raw_dir)
                        if len(f) == 9 and f.endswith(".json") and f[:4].isdigit()), reverse=True)
        batch = []
        self.conn.execute("BEGIN")
        self.conn.execute("DELETE FROM items")
        for fn in files:
            try:
                arr = json.load(open(os.path.join(raw_dir, fn), encoding="utf-8"))
            except Exception:  # noqa: BLE001
                continue
            for it in arr:
                vid = it.get("vod_id")
                if vid is None or not it.get("vod_name"):
                    continue
                batch.append((str(vid), json.dumps(it, ensure_ascii=False, separators=(",", ":"))))
            if len(batch) >= 5000:
                self.conn.executemany(
                    "INSERT OR REPLACE INTO items(vod_id,data) VALUES(?,?)", batch)
                batch = []
        if batch:
            self.conn.executemany(
                "INSERT OR REPLACE INTO items(vod_id,data) VALUES(?,?)", batch)
        self.conn.execute("INSERT OR REPLACE INTO meta(k,v) VALUES('complete','1')")
        self.conn.commit()
        return self.count()

    def iter_items(self):
        cur = self.conn.execute("SELECT data FROM items")
        for (raw,) in cur:
            yield json.loads(raw)

    def close(self):
        try:
            self.conn.close()
        except Exception:  # noqa: BLE001
            pass
