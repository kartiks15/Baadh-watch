"""Build the story page's static assets from a finished run: before/after crops and a numbers snapshot.

    python -m eval.story_assets --run 3014ddb4f134        (from backend/; writes frontend/public/story/)

Lives in eval/ because it reads the EMSR927 comparison written by evaluate_emsr (never a pipeline input).
"""
from __future__ import annotations

import argparse
import json

import numpy as np
import rasterio
from PIL import Image, ImageFilter

from pipeline.config import MODELS, ROOT, RUNS

OUT = ROOT / "frontend" / "public" / "story"
WIN_H, WIN_W = 270, 480  # 5.4 x 9.6 km at 20 m
CROPS = ["s2_before", "s2_after", "s1_before", "s1_after", "s1_change", "emsr927_agreement"]


def best_window(score: np.ndarray, h: int, w: int) -> tuple[int, int]:
    c = np.pad(score.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    s = c[h:, w:] - c[:-h, w:] - c[h:, :-w] + c[:-h, :-w]
    y, x = np.unravel_index(np.argmax(s), s.shape)
    return int(y), int(x)


def crops(run):
    with rasterio.open(run / "affected.tif") as r:
        cls = r.read(1)
    H, W = cls.shape
    hit = (cls > 0).astype(np.int64)
    invalid = np.zeros_like(hit)  # prefer a window where both optical images are cloud-free
    for name in ("s2_before", "s2_after"):
        a = Image.open(run / f"{name}.png").getchannel("A").resize((W, H), Image.NEAREST)
        invalid |= (np.asarray(a) == 0).astype(np.int64)
    y, x = best_window(hit - invalid, WIN_H, WIN_W)

    def crop(name, width=1200):
        im = Image.open(run / f"{name}.png").convert("RGBA")
        sx, sy = im.width / W, im.height / H
        c = im.crop((round(x * sx), round(y * sy), round((x + WIN_W) * sx), round((y + WIN_H) * sy)))
        flat = Image.new("RGBA", c.size, (20, 20, 20, 255))
        flat.alpha_composite(c)
        flat = flat.convert("RGB").resize((width, round(width * WIN_H / WIN_W)), Image.LANCZOS)
        return flat.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))

    for name in CROPS:
        if (run / f"{name}.png").exists():
            crop(name).save(OUT / f"{name}.jpg", quality=84, optimize=True, progressive=True)
    # our result over the optical after-image: blue water, yellow debris
    base = crop("s2_after").convert("RGBA")
    k = cls[y:y + WIN_H, x:x + WIN_W]
    lab = np.zeros(k.shape + (4,), np.uint8)
    lab[k == 1] = (30, 75, 215, 200)
    lab[k == 2] = (255, 214, 10, 185)
    base.alpha_composite(Image.fromarray(lab, "RGBA").resize(base.size, Image.NEAREST))
    base.convert("RGB").save(OUT / "result.jpg", quality=84, optimize=True, progressive=True)


def snapshot(run):
    s = json.loads((run / "summary.json").read_text(encoding="utf-8"))
    ev = json.loads((run / "emsr927_eval.json").read_text(encoding="utf-8"))["summary"]
    mm = json.loads((MODELS / "metrics.json").read_text(encoding="utf-8"))
    rows = [r for r in s["network"]["settlements"] if r["status"] in ("cut_off", "detour")]
    rows.sort(key=lambda r: (r["status"] != "cut_off", -r["est_people"]))
    keep = ("name", "name_en", "place", "est_people", "status", "pre_km", "post_km", "nearest", "hospital_pre_km",
            "hospital_lost", "lon", "lat")
    board = []
    for r in rows[:12]:
        row = {k: r.get(k) for k in keep}
        c = r.get("cause") or {}
        row["cause"] = {k: c.get(k) for k in ("road", "km_along_route", "bridge")} if c else None
        board.append(row)
    snap = {
        "run_id": s["id"], "bbox": s["bbox"], "event_date": s["event_date"],
        "passes": sum(1 + len(p["pres"]) for p in s["pairs"]),
        "radar": [p["post"]["label"] for p in s["pairs"]],
        "s2_note": s["s2_note"], "osm_snapshot": s["osm_snapshot"],
        "counts": s["network"]["counts"],
        "detect": {k: s["detect"][k] for k in ("affected_ha", "water_ha", "debris_ha", "high_conf_ha")},
        "buildings": s["buildings"], "bridges": s["bridges"],
        "roads_km": round(sum(s["roads"]["km_by_class"].values()), 1),
        "eval": ev, "model": {k: mm[k] for k in ("test", "bolivia")},
        "board": board,
    }
    (OUT / "case.json").write_text(json.dumps(snap, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--run", required=True)
    run = RUNS / ap.parse_args().run
    OUT.mkdir(parents=True, exist_ok=True)
    crops(run)
    snapshot(run)
    print(f"story assets written to {OUT}")
