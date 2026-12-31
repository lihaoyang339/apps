#!/usr/bin/env python3
"""Download the curated CC0 asset set into public/assets.

Sources:
  - Poly Haven (https://polyhaven.com) via the public API (https://api.polyhaven.com).
    Assets are CC0. The API is only used at development time to fetch files;
    the game itself never calls the live API.
  - ambientCG (https://ambientcg.com), CC0.

Usage:  python3 tools/fetch_assets.py
Re-running skips files that already exist.
"""
import io
import json
import os
import subprocess
import sys
import time
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "assets")
UA = "FPV-Drone-Sim-AssetFetch/1.0 (local development)"

TEXTURES = {
    # id: resolutions to download
    "concrete_wall_006": ["1k", "2k", "4k"],
    "concrete_wall_004": ["1k", "2k"],
    "concrete_floor_worn_001": ["1k", "2k", "4k"],
    "hangar_concrete_floor": ["1k", "2k"],
    "asphalt_02": ["1k", "2k"],
    "worn_corrugated_iron": ["1k", "2k"],
    "rusty_corrugated_iron": ["1k", "2k"],
    "rust_coarse_01": ["1k", "2k"],
    "rusty_metal_02": ["1k", "2k"],
    "green_metal_rust": ["1k", "2k"],
    "painted_metal_shutter": ["1k", "2k"],
    "metal_plate": ["1k", "2k"],
    "container_side": ["1k", "2k"],
    "rusty_painted_metal": ["1k", "2k"],
    "red_brick_03": ["1k", "2k"],
    "gravel_floor": ["1k", "2k"],
    "concrete_debris": ["1k", "2k"],
    "forrest_ground_01": ["1k", "2k"],
    "rock_face_03": ["1k", "2k"],
    "rocky_terrain_02": ["1k", "2k"],
    "pine_bark": ["1k", "2k"],
    "weathered_brown_planks": ["1k", "2k"],
}
TEXTURE_MAPS = {"Diffuse": "diff", "nor_gl": "nor_gl", "arm": "arm"}

HDRIS = {
    "rustig_koppie_puresky": ["1k", "4k"],
    "kloppenheim_06_puresky": ["1k", "4k"],
    "industrial_sunset_02_puresky": ["1k", "4k"],
    "kloofendal_48d_partly_cloudy_puresky": ["1k", "4k"],
}

MODELS = [
    "Barrel_01", "Barrel_02", "wooden_crate_01", "old_tyre", "rollershutter_door",
    "exterior_aircon_unit", "utility_box_02", "hanging_industrial_lamp",
    "steel_frame_shelves_01", "overhead_crane", "portable_generator",
    "modular_fire_escape", "modular_industrial_pipes_01", "modular_airduct_circular_01",
    "rock_07", "rock_09", "rock_face_01", "rock_face_02", "rock_moss_set_01",
    "fern_02", "weed_plant_02", "tree_stump_01", "dry_branches_medium_01",
]
# Extra texture variants for models (downloaded next to the model's own textures)
MODEL_EXTRA_MAPS = {
    "Barrel_01": ["oxide_green_diff", "oxide_green_arm", "oxide_green_nor_gl",
                  "oxide_grey_diff", "oxide_grey_arm", "oxide_grey_nor_gl"],
}

AMBIENTCG = {"Grass004": "1K-JPG"}


def get(url, binary=True, retries=3):
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
            return data if binary else data.decode("utf-8")
        except Exception as e:  # network hiccup or old system SSL
            print(f"  retry {url}: {e}")
            time.sleep(1)
    # The system Python's SSL stack fails on some CDNs; curl uses the OS TLS stack.
    data = subprocess.run(["curl", "-sSfL", "-A", UA, url], check=True, capture_output=True).stdout
    return data if binary else data.decode("utf-8")


def get_json(url):
    return json.loads(get(url, binary=False))


def save(path, url):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return os.path.getsize(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = get(url)
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


def authors_of(asset_id):
    info = get_json(f"https://api.polyhaven.com/info/{asset_id}")
    return list((info.get("authors") or {}).keys()), info.get("name", asset_id)


def main():
    manifest = {"textures": {}, "hdris": {}, "models": {}, "ambientcg": {}}
    total = 0

    for tid, resolutions in TEXTURES.items():
        files = get_json(f"https://api.polyhaven.com/files/{tid}")
        authors, name = authors_of(tid)
        entry = {"name": name, "authors": authors, "license": "CC0-1.0",
                 "source": f"https://polyhaven.com/a/{tid}", "resolutions": resolutions}
        for res in resolutions:
            for key, short in TEXTURE_MAPS.items():
                url = files[key][res]["jpg"]["url"]
                path = os.path.join(OUT, "textures", tid, f"{short}_{res}.jpg")
                total += save(path, url)
        manifest["textures"][tid] = entry
        print(f"texture {tid} ok")

    for hid, resolutions in HDRIS.items():
        files = get_json(f"https://api.polyhaven.com/files/{hid}")
        authors, name = authors_of(hid)
        for res in resolutions:
            url = files["hdri"][res]["hdr"]["url"]
            total += save(os.path.join(OUT, "hdri", f"{hid}_{res}.hdr"), url)
        manifest["hdris"][hid] = {"name": name, "authors": authors, "license": "CC0-1.0",
                                  "source": f"https://polyhaven.com/a/{hid}", "resolutions": resolutions}
        print(f"hdri {hid} ok")

    for mid in MODELS:
        files = get_json(f"https://api.polyhaven.com/files/{mid}")
        authors, name = authors_of(mid)
        g = files["gltf"]["1k"]["gltf"]
        mdir = os.path.join(OUT, "models", mid)
        total += save(os.path.join(mdir, f"{mid}.gltf"), g["url"])
        for rel, inc in g["include"].items():
            if ".." in rel or rel.startswith("/"):
                raise RuntimeError(f"unsafe include path {rel}")
            total += save(os.path.join(mdir, rel), inc["url"])
        for extra in MODEL_EXTRA_MAPS.get(mid, []):
            url = files[extra]["1k"]["jpg"]["url"]
            total += save(os.path.join(mdir, "textures", f"{mid}_{extra}_1k.jpg"), url)
        manifest["models"][mid] = {"name": name, "authors": authors, "license": "CC0-1.0",
                                   "source": f"https://polyhaven.com/a/{mid}"}
        print(f"model {mid} ok")

    for aid, attr in AMBIENTCG.items():
        tdir = os.path.join(OUT, "textures", aid)
        want = {"Color": "diff_1k.jpg", "NormalGL": "nor_gl_1k.jpg",
                "Roughness": "rough_1k.jpg", "AmbientOcclusion": "ao_1k.jpg"}
        if not os.path.exists(os.path.join(tdir, "arm_1k.jpg")):
            data = get(f"https://ambientcg.com/get?file={aid}_{attr}.zip")
            total += len(data)
            os.makedirs(tdir, exist_ok=True)
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                for member in z.namelist():
                    base = os.path.basename(member)
                    for key, out_name in want.items():
                        if base.endswith(f"_{key}.jpg"):
                            with open(os.path.join(tdir, out_name), "wb") as f:
                                f.write(z.read(member))
            pack_arm(tdir)
        manifest["ambientcg"][aid] = {"license": "CC0-1.0", "source": f"https://ambientcg.com/a/{aid}",
                                      "credit": f"Created using {aid} from ambientCG.com, licensed under CC0 1.0"}
        print(f"ambientcg {aid} ok")

    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    print(f"done, downloaded {total / 1048576:.1f} MB this run")


def pack_arm(tdir):
    """Pack AO (R), Roughness (G), Metalness=0 (B) into one texture, matching three.js conventions."""
    from PIL import Image
    rough = Image.open(os.path.join(tdir, "rough_1k.jpg")).convert("L")
    ao_path = os.path.join(tdir, "ao_1k.jpg")
    ao = Image.open(ao_path).convert("L") if os.path.exists(ao_path) else Image.new("L", rough.size, 255)
    ao = ao.resize(rough.size)
    metal = Image.new("L", rough.size, 0)
    Image.merge("RGB", (ao, rough, metal)).save(os.path.join(tdir, "arm_1k.jpg"), quality=92)
    for leftover in ("rough_1k.jpg", "ao_1k.jpg"):
        p = os.path.join(tdir, leftover)
        if os.path.exists(p):
            os.remove(p)


if __name__ == "__main__":
    sys.exit(main())
