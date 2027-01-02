#!/usr/bin/env python3
"""片库/精灵图容量切仓状态（仓库内 manifests/project_split.json）。

老项目到 19,900 个文件就冻结不动：之后的新数据走预建新项目，前端按状态 JSON
（主站 data/split_state.json）做双仓读取 / 按 sheet 号路由。
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE_PATH = os.environ.get("PROJECT_SPLIT_STATE") or os.path.join(
    ROOT, "manifests", "project_split.json"
)


def load():
    with open(STATE_PATH, encoding="utf-8") as f:
        return json.load(f)


def save(st):
    os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=2, sort_keys=True)
        f.write("\n")
    os.replace(tmp, STATE_PATH)


def manifest_path(project):
    return os.path.join(ROOT, "manifests", project + ".tsv.gz")


def origin(project):
    return "https://" + project + ".pages.dev"


def public_state(st):
    cv = st.get("covers") or {}
    ls = st.get("list") or {}
    vp = st.get("vip") or {}
    def _origin_or(v, key):
        return (v.get(key) or origin(v.get(("old" if key == "old_origin" else "new")) or "")).rstrip("/")
    return {
        "v": 1,
        "list": {
            "split": bool(ls.get("split")),
            "old": origin(ls.get("old") or ""),
            "new": origin(ls.get("new") or ""),
        },
        "covers": {
            "split": bool(cv.get("split")),
            "from_sheet": cv.get("split_sheet"),
            "from_sheet_vip": cv.get("split_sheet_vip"),
            "new": origin(cv.get("new") or "") + "/",
        },
        "vip": {
            "split": bool(vp.get("split")),
            "old": _origin_or(vp, "old_origin"),
            "new": _origin_or(vp, "new_origin"),
        },
    }


def public_bytes(st):
    return json.dumps(public_state(st), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
