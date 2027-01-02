#!/usr/bin/env python3
"""Cloudflare Pages 增量部署小库（A 号电影站自动更新用）。

流程（和听书吧 cf_pages_deploy 同一套路）：
  1. 每个项目在 manifests/<project>.tsv.gz 里存着「全站路径 -> hash」文本清单（git 里只放这个，不放文件内容）
  2. 更新时只把改动的文件内容算 hash，check-missing 问 CF 哪些还没传 → upload → upsert-hashes
  3. 用「整站 manifest（旧 hash + 新 hash）」建一次 deployment
"""
import base64
import gzip
import json
import mimetypes
import os
import time
import uuid

import requests

API = "https://api.cloudflare.com/client/v4"

_UPLOAD_SESS = requests.Session()
_UPLOAD_ADAPTER = requests.adapters.HTTPAdapter(pool_connections=64, pool_maxsize=64)
_UPLOAD_SESS.mount("https://", _UPLOAD_ADAPTER)
BRANCH = "main"

_CT_FIX = {".mp3": "audio/mpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json",
           ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".ico": "image/x-icon",
           ".woff2": "font/woff2", ".js": "application/javascript", ".css": "text/css", ".html": "text/html",
           ".txt": "text/plain", ".jsonl": "application/json"}


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def env_cf():
    acc = os.environ.get("CF_ACCOUNT_ID") or os.environ.get("CLOUDFLARE_ACCOUNT_ID") or ""
    tok = os.environ.get("CLOUDFLARE_API_TOKEN") or os.environ.get("CF_API_TOKEN") or ""
    if not acc or not tok:
        raise SystemExit("missing CF_ACCOUNT_ID / CLOUDFLARE_API_TOKEN env")
    return acc.strip(), tok.strip()


def content_type(rel):
    ext = os.path.splitext(rel)[1].lower()
    return _CT_FIX.get(ext) or mimetypes.guess_type(rel)[0] or "application/octet-stream"


def file_hash(rel, data: bytes) -> str:
    """CF Pages 资产 hash：blake3(base64(内容) + 扩展名(无点))[:32]"""
    import blake3 as _b3
    b64 = base64.b64encode(data).decode("ascii")
    ext = os.path.splitext(rel)[1]
    ext = ext[1:] if ext.startswith(".") else ext
    h = _b3.blake3()
    h.update(b64.encode("utf-8"))
    h.update(ext.encode("utf-8"))
    return h.hexdigest()[:32]


def load_manifest(path):
    m = {}
    if os.path.exists(path):
        with gzip.open(path, "rt", encoding="utf-8") as f:
            for line in f:
                line = line.rstrip("\n")
                if not line:
                    continue
                p, h = line.split("\t")
                m[p] = h
    return m


def save_manifest(path, m):
    tmp = path + ".tmp"
    with gzip.open(tmp, "wt", encoding="utf-8", compresslevel=9) as f:
        for k in sorted(m):
            f.write(f"{k}\t{m[k]}\n")
    os.replace(tmp, path)


class CF:
    def __init__(self, account=None, token=None):
        a, t = env_cf()
        self.account = account or a
        self.token = token or t
        self._sess = requests.Session()

    def _api(self, method, path, token=None, **kw):
        headers = kw.pop("headers", {})
        headers["Authorization"] = "Bearer " + (token or self.token)
        timeout = kw.pop("timeout", 180)
        for attempt in range(5):
            try:
                r = self._sess.request(method, API + path, headers=headers, timeout=timeout, **kw)
                if r.status_code >= 400:
                    if r.status_code in (429, 500, 502, 503, 504) and attempt < 4:
                        time.sleep(2 ** attempt * 2)
                        continue
                    raise RuntimeError(f"[api] {method} {path} -> {r.status_code} {r.text[:400]}")
                j = r.json()
                if not j.get("success", True):
                    raise RuntimeError(f"api error {path}: {str(j)[:400]}")
                return j.get("result", j)
            except requests.RequestException:
                if attempt < 4:
                    time.sleep(2 ** attempt * 2)
                    continue
                raise

    def upload_token(self, project):
        return self._api("GET", f"/accounts/{self.account}/pages/projects/{project}/upload-token")["jwt"]

    def check_missing(self, jwt, hashes):
        out = []
        for i in range(0, len(hashes), 20000):
            res = self._api("POST", "/pages/assets/check-missing", token=jwt, json={"hashes": hashes[i:i + 20000]})
            part = res if isinstance(res, list) else res.get("missing", res)
            out.extend(part)
        return out

    def upsert_hashes(self, jwt, hashes):
        for i in range(0, len(hashes), 20000):
            self._api("POST", "/pages/assets/upsert-hashes", token=jwt, json={"hashes": hashes[i:i + 20000]})

    def upload(self, jwt, rel, h, data):
        b64 = base64.b64encode(data).decode("ascii")
        payload = [{"key": h, "value": b64, "metadata": {"contentType": content_type(rel)}, "base64": True}]
        body = json.dumps(payload).encode("utf-8")
        last = None
        for attempt in range(4):
            try:
                r = _UPLOAD_SESS.post(API + "/pages/assets/upload",
                                      headers={"Authorization": "Bearer " + jwt, "Content-Type": "application/json"},
                                      data=body, timeout=120)
                if r.status_code == 200:
                    return
                if r.status_code in (429, 500, 502, 503, 504) and attempt < 3:
                    last = f"HTTP {r.status_code}"
                else:
                    raise RuntimeError(f"upload {rel} -> {r.status_code} {r.text[:300]}")
            except requests.RequestException as e:
                last = str(e)
                if attempt >= 3:
                    raise
            if attempt < 3:
                time.sleep(2 ** attempt * 2)
        raise RuntimeError(f"upload {rel} failed after retries: {last}")

    def deploy(self, project, manifest, special_files=None, message=""):
        """special_files: {name: bytes}，如 _headers / _redirects（作为部署请求的独立文件字段）"""
        data = {
            "manifest": json.dumps({"/" + p: h for p, h in manifest.items()}, separators=(",", ":")),
            "branch": BRANCH,
            "commit_message": message or f"A号 {project} 自动更新",
            "commit_dirty": "true",
            "commit_hash": uuid.uuid4().hex + uuid.uuid4().hex[:8],
        }
        files = {k: (None, v) for k, v in data.items()}
        for name, content in (special_files or {}).items():
            files[name] = (name, content, "text/plain")
        r = requests.post(f"{API}/accounts/{self.account}/pages/projects/{project}/deployments",
                          headers={"Authorization": "Bearer " + self.token}, files=files, timeout=600)
        if r.status_code >= 400:
            raise RuntimeError(f"deploy {project} -> {r.status_code} {r.text[:500]}")
        j = r.json()
        res = j.get("result") or {}
        return res.get("url"), res.get("id")


def deploy_incremental(cf, project, manifest_path, changed, special_files=None, message="", upload_workers=1):
    """changed: {rel_path: bytes}（改动或新增文件的完整内容）。

    返回 (deployed: bool, new_manifest, url)
    """
    manifest = load_manifest(manifest_path)
    fresh = {}
    for rel, data in changed.items():
        h = file_hash(rel, data)
        if manifest.get(rel) != h:
            fresh[rel] = (h, data)
    if not fresh:
        log(f"{project}: no changes")
        return False, manifest, None
    log(f"{project}: changed={len(fresh)} files, {sum(len(d) for _, d in fresh.values()) / 2**20:.1f}MB")
    jwt = cf.upload_token(project)
    missing = set(cf.check_missing(jwt, [h for h, _ in fresh.values()]))
    to_up = [(rel, h, data) for rel, (h, data) in fresh.items() if h in missing]
    log(f"{project}: missing={len(missing)} upload={len(to_up)}")

    def _up(item):
        rel, h, data = item
        for attempt in range(4):
            try:
                cf.upload(jwt, rel, h, data)
                return
            except Exception as e:  # noqa: BLE001
                if attempt == 3:
                    raise
                log(f"retry upload {rel}: {e}")
                time.sleep(1 + attempt * 2)

    if upload_workers > 1 and len(to_up) > 1:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=upload_workers) as ex:
            for _ in ex.map(_up, to_up):
                pass
    else:
        for item in to_up:
            _up(item)
    if to_up:
        cf.upsert_hashes(jwt, sorted({h for _, h, _ in to_up}))
    for rel, (h, _) in fresh.items():
        manifest[rel] = h
    url, dep_id = cf.deploy(project, manifest, special_files=special_files, message=message)
    save_manifest(manifest_path, manifest)
    log(f"{project}: deployed -> {url} ({dep_id})")
    return True, manifest, url
