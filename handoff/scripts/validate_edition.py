#!/usr/bin/env python3
"""Validate an edition JSON against schema/edition.schema.json (dependency-free subset of JSON Schema 2020-12),
plus referential checks: source IDs exist, image files exist, URLs look like URLs."""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def resolve(ref, root):
    node = root
    for part in ref.lstrip("#/").split("/"):
        node = node[part]
    return node

def check(inst, sch, root, path, errs):
    if "$ref" in sch:
        sch = resolve(sch["$ref"], root)
    if "allOf" in sch:
        for s in sch["allOf"]:
            check(inst, s, root, path, errs)
    t = sch.get("type")
    if t:
        ts = t if isinstance(t, list) else [t]
        ok = any(
            (x == "object" and isinstance(inst, dict)) or (x == "array" and isinstance(inst, list)) or
            (x == "string" and isinstance(inst, str)) or (x == "integer" and isinstance(inst, int) and not isinstance(inst, bool)) or
            (x == "number" and isinstance(inst, (int, float)) and not isinstance(inst, bool)) or
            (x == "boolean" and isinstance(inst, bool)) or (x == "null" and inst is None)
            for x in ts)
        if not ok:
            errs.append(f"{path}: expected {t}, got {type(inst).__name__}"); return
    if "enum" in sch and inst not in sch["enum"]:
        errs.append(f"{path}: {inst!r} not in {sch['enum']}")
    if "pattern" in sch and isinstance(inst, str) and not re.search(sch["pattern"], inst):
        errs.append(f"{path}: {inst!r} does not match {sch['pattern']}")
    if isinstance(inst, dict):
        for r in sch.get("required", []):
            if r not in inst:
                errs.append(f"{path}: missing required '{r}'")
        for k, v in inst.items():
            if k in sch.get("properties", {}):
                check(v, sch["properties"][k], root, f"{path}.{k}", errs)
    if isinstance(inst, list) and "items" in sch:
        for i, v in enumerate(inst):
            check(v, sch["items"], root, f"{path}[{i}]", errs)

def main():
    ed_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "editions" / "2026-12-21.json"
    schema = json.loads((ROOT / "schema" / "edition.schema.json").read_text())
    ed = json.loads(ed_path.read_text())
    errs = []
    check(ed, schema, schema, "$", errs)
    ids = {s["id"] for s in ed["source_citations"]}
    def walk(o, p="$"):
        if isinstance(o, dict):
            for k, v in o.items():
                if k == "sources" and isinstance(v, list):
                    for s in v:
                        if s not in ids: errs.append(f"{p}.sources: unknown source id {s}")
                if k in ("source_id",) and isinstance(v, str) and v not in ids:
                    errs.append(f"{p}.{k}: unknown source id {v}")
                if k == "url" and isinstance(v, str) and not v.startswith(("http://", "https://")):
                    errs.append(f"{p}.url: not a URL: {v}")
                walk(v, f"{p}.{k}")
        elif isinstance(o, list):
            for i, v in enumerate(o):
                walk(v, f"{p}[{i}]")
    walk(ed)
    for img in ed["human_achievement_and_nature"]["images"]:
        if not (ROOT / img["file"]).is_file():
            errs.append(f"image missing: {img['file']}")
    if errs:
        print("\n".join(errs)); print(f"FAILED: {len(errs)} problems"); return 1
    print(f"OK: {ed_path} validates against schema; {len(ids)} sources; referential checks passed")
    return 0

if __name__ == "__main__":
    sys.exit(main())
