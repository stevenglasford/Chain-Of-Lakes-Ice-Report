#!/usr/bin/env python3
"""push_kaggle.py - mirror data/ to a Kaggle dataset, so data scientists find it there.

    python3 tools/push_kaggle.py [--dry-run]

Stages the measurement files (flat, as Kaggle likes them) with a
dataset-metadata.json built from data/README.md, then creates the public dataset
the first time and adds a new version after that.

Needs the Kaggle CLI (KAGGLE_CLI, default ~/appdata/freeze-publisher/kaggle-venv/bin/kaggle)
and KAGGLE_API_TOKEN in $KAGGLE_ENV (default ~/appdata/freeze-publisher/kaggle.env),
both outside the repo. Without them it prints a note and does nothing.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

OWNER = os.environ.get("KAGGLE_OWNER", "stevenglasford")
SLUG = os.environ.get("KAGGLE_SLUG", "minneapolis-lake-ice-thickness")
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
HOME = Path.home() / "appdata/freeze-publisher"
CLI = Path(os.environ.get("KAGGLE_CLI", HOME / "kaggle-venv/bin/kaggle"))
ENV = Path(os.environ.get("KAGGLE_ENV", HOME / "kaggle.env"))

FILES = ["ice-thickness.csv", "ice-thickness.geojson", "ice-thickness.ndjson",
         "latest.json", "lakes.csv", "seasons.csv", "summary.md", "manifest.json"]


def metadata():
    m = json.loads((DATA / "manifest.json").read_text())
    readme = (DATA / "README.md").read_text().split("\n", 1)[1].strip()
    readme = readme.replace("`seasons/<season>.csv`", "`season-<season>.csv`")
    intro = ("Mirror of https://freeze.glasford.io/data/, updated automatically after each new "
             "measurement (this version: %d observations through %s). **AI training is explicitly "
             "permitted**: the data is public domain (CC0 1.0). Also on Hugging Face: "
             "https://huggingface.co/datasets/stevenglasford/minneapolis-lake-ice-thickness\n\n"
             "This Kaggle copy holds the CSV, GeoJSON, JSON Lines and summary files below; the JSON array, "
             "lakes.json, seasons.json and datapackage.json are at https://freeze.glasford.io/data/ and on Hugging Face.\n\n"
             % (m["observations"], m["last_date"]))
    return {
        "title": "Minneapolis Lake Ice Thickness",
        "id": "%s/%s" % (OWNER, SLUG),
        "subtitle": "Hand-measured ice thickness on Minneapolis lakes, every winter since 2024",
        "description": intro + readme,
        "licenses": [{"name": "CC0-1.0"}],
        "keywords": ["earth and nature", "weather and climate", "geospatial analysis", "time series analysis"],
    }, m


def run(cmd, env):
    p = subprocess.run(cmd, env=env, capture_output=True, text=True)
    return p.returncode, (p.stdout + p.stderr).strip()


def main(argv):
    meta, m = metadata()
    if "--dry-run" in argv:
        print(json.dumps(meta, indent=1)[:3000])
        return 0
    token = os.environ.get("KAGGLE_API_TOKEN")
    if not token and ENV.is_file():
        for line in ENV.read_text().splitlines():
            if line.strip().startswith("KAGGLE_API_TOKEN="):
                token = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not token or not CLI.exists():
        print("kaggle: no token in %s or no CLI at %s; not mirroring" % (ENV, CLI))
        return 0
    env = dict(os.environ, KAGGLE_API_TOKEN=token)
    with tempfile.TemporaryDirectory(prefix="kaggle-stage-") as tmp:
        stage = Path(tmp)
        for f in FILES:
            shutil.copy2(DATA / f, stage / f)
        for p in sorted((DATA / "seasons").glob("*.csv")):
            shutil.copy2(p, stage / ("season-" + p.name))
        (stage / "dataset-metadata.json").write_text(json.dumps(meta, indent=1))
        code, out = run([str(CLI), "datasets", "status", meta["id"]], env)
        exists = code == 0 and "ready" in out.lower()
        if exists:
            cmd = [str(CLI), "datasets", "version", "-p", str(stage), "-q",
                   "-m", "data: %d observations through %s" % (m["observations"], m["last_date"])]
        else:
            cmd = [str(CLI), "datasets", "create", "-p", str(stage), "--public", "-q"]
        code, out = run(cmd, env)
        if code != 0 and "keyword" in out.lower():
            meta.pop("keywords", None)  # an unknown tag must not stop the upload
            (stage / "dataset-metadata.json").write_text(json.dumps(meta, indent=1))
            code, out = run(cmd, env)
        print("kaggle: %s (%s)" % ("updated" if exists else "created", out.splitlines()[-1] if out else code))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Exception as e:  # never break the data publish because of Kaggle
        print("kaggle: mirror failed: %s" % e, file=sys.stderr)
        sys.exit(0)
