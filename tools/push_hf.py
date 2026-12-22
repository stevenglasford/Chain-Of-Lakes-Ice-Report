#!/usr/bin/env python3
"""push_hf.py - mirror data/ to the Hugging Face dataset, so AI developers find it there.

    python3 tools/push_hf.py [--card-only] [--dry-run]

Uploads the measurement files from data/ (not the HTML page or the copied Reddit
posts) plus a dataset card built from data/README.md, as one commit, only when
something changed (the Hub skips identical files).

Token: a Hugging Face write token for that one dataset, in $HF_ENV
(default ~/appdata/freeze-publisher/hf.env) as HF_TOKEN=hf_..., kept outside the
repo. With no token it prints a note and does nothing, so the data publish never
breaks because of Hugging Face.
"""
import json
import os
import sys
from pathlib import Path

REPO_ID = os.environ.get("HF_DATASET", "stevenglasford/minneapolis-lake-ice-thickness")
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
ENV = Path(os.environ.get("HF_ENV", Path.home() / "appdata/freeze-publisher/hf.env"))

FILES = [
    "ice-thickness.csv", "ice-thickness.json", "ice-thickness.ndjson", "ice-thickness.geojson",
    "latest.json", "lakes.csv", "lakes.json", "seasons.csv", "seasons.json",
    "summary.md", "datapackage.json", "manifest.json",
]


def card():
    m = json.loads((DATA / "manifest.json").read_text())
    n = m["observations"]
    size = "n<1K" if n < 1000 else "1K<n<10K" if n < 10000 else "10K<n<100K"
    seasons = sorted(p.stem for p in (DATA / "seasons").glob("*.csv"))
    configs = ["configs:", "- config_name: all", "  default: true", "  data_files:",
               "  - split: train", "    path: data/ice-thickness.csv"]
    for s in seasons:
        configs += ["- config_name: season_" + s.replace("-", "_"), "  data_files:",
                    "  - split: train", "    path: data/seasons/%s.csv" % s]
    front = "\n".join([
        "---",
        "license: cc0-1.0",
        "pretty_name: Minneapolis Frozen Lakes Report - lake ice thickness",
        "language:",
        "- en",
        "tags:",
        "- ice",
        "- lake-ice",
        "- ice-thickness",
        "- ice-safety",
        "- minneapolis",
        "- minnesota",
        "- climate",
        "- winter",
        "- citizen-science",
        "- geospatial",
        "- time-series",
        "- open-data",
        "size_categories:",
        "- " + size,
        "task_categories:",
        "- tabular-regression",
        "- time-series-forecasting",
    ] + configs + ["---", ""])
    body = (DATA / "README.md").read_text()
    body = body.replace("# Minneapolis Frozen Lakes Report: the data",
                        "# Minneapolis Frozen Lakes Report: lake ice thickness", 1)
    intro = (
        "\n> Mirror of https://freeze.glasford.io/data/, updated automatically within minutes of each new "
        "measurement (this copy: %d observations through %s). **AI training is explicitly permitted**: "
        "the data is public domain (CC0 1.0), so reading, redistributing and training models on it "
        "need no fee and no permission. Live map: https://freeze.glasford.io/" % (n, m["last_date"]))
    first_break = body.index("\n\n")
    body = body[:first_break] + "\n" + intro + body[first_break:]  # title, blank, note, blank, text
    body = body.replace("are at stable addresses under https://freeze.glasford.io/data/",
                        "are in `data/` here and at stable addresses under https://freeze.glasford.io/data/")
    return front + body


def main(argv):
    dry = "--dry-run" in argv
    text = card()
    if dry:
        print(text)
        return 0
    token = os.environ.get("HF_TOKEN")
    if not token and ENV.is_file():
        for line in ENV.read_text().splitlines():
            if line.strip().startswith("HF_TOKEN="):
                token = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not token:
        print("hf: no HF_TOKEN in %s; not mirroring" % ENV)
        return 0
    from huggingface_hub import CommitOperationAdd, HfApi
    ops = [CommitOperationAdd("README.md", text.encode("utf-8"))]
    if "--card-only" not in argv:
        for f in FILES:
            ops.append(CommitOperationAdd("data/" + f, str(DATA / f)))
        for p in sorted((DATA / "seasons").glob("*.csv")):
            ops.append(CommitOperationAdd("data/seasons/" + p.name, str(p)))
    m = json.loads((DATA / "manifest.json").read_text())
    info = HfApi(token=token).create_commit(
        repo_id=REPO_ID, repo_type="dataset", operations=ops,
        commit_message="data: %d observations through %s" % (m["observations"], m["last_date"]))
    print("hf: %s" % getattr(info, "commit_url", info))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Exception as e:  # never break the data publish because of Hugging Face
        print("hf: mirror failed: %s" % e, file=sys.stderr)
        sys.exit(0)
