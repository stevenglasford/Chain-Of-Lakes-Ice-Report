#!/usr/bin/env python3
"""fetch_reddit.py - copy u/stevenglasford's Reddit posts into data/reddit-posts.json.

Reddit stopped answering anonymous requests (every public .json/.rss route now
returns 403 or a redirect), so the site can no longer fetch the reports from a
visitor's browser. This script logs in to Reddit's API with an app-only token,
reads the user's submissions and writes them, in Reddit's own listing shape,
to data/reddit-posts.json, which app.js reads first.

Posts are only ever added or refreshed, never dropped: a post Reddit stops
listing (it only lists the newest ~1000) stays in the file.

Credentials (a Reddit "script" app, https://www.reddit.com/prefs/apps) live
OUTSIDE the repo, in $REDDIT_ENV (default ~/appdata/freeze-publisher/reddit.env):

    REDDIT_CLIENT_ID=...
    REDDIT_CLIENT_SECRET=...

With no credentials the script prints a note and leaves the file as it is.
"""
import base64
import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

USER = os.environ.get("REDDIT_USERNAME", "stevenglasford")
UA = f"linux:freeze.glasford.io-publisher:1.0 (by /u/{USER})"
ENV = Path(os.environ.get("REDDIT_ENV", Path.home() / "appdata/freeze-publisher/reddit.env"))
OUT = Path(__file__).resolve().parent.parent / "data" / "reddit-posts.json"

# Only the fields app.js uses; everything here is already public on Reddit.
KEEP = ("id", "name", "title", "permalink", "selftext", "created_utc", "url",
        "url_overridden_by_dest", "is_gallery", "gallery_data", "media_metadata",
        "media", "secure_media", "post_hint", "preview", "subreddit_name_prefixed")


def read_env(path):
    vals = {}
    if path.is_file():
        for line in path.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


def http(req):
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def token(cid, secret):
    auth = base64.b64encode(f"{cid}:{secret}".encode()).decode()
    req = urllib.request.Request(
        "https://www.reddit.com/api/v1/access_token",
        data=b"grant_type=client_credentials",
        headers={"Authorization": f"Basic {auth}", "User-Agent": UA},
    )
    tok = http(req).get("access_token")
    if not tok:
        raise SystemExit("reddit: no access token (check client id/secret)")
    return tok


def fetch_all(tok, pages=10):
    posts, after = [], None
    for _ in range(pages):
        q = {"limit": "100", "raw_json": "1", "sort": "new"}
        if after:
            q["after"] = after
        url = f"https://oauth.reddit.com/user/{urllib.parse.quote(USER)}/submitted?" + urllib.parse.urlencode(q)
        data = http(urllib.request.Request(url, headers={"Authorization": f"bearer {tok}", "User-Agent": UA}))["data"]
        posts += [c["data"] for c in data.get("children", []) if c.get("kind") == "t3"]
        after = data.get("after")
        if not after:
            break
    return posts


def main():
    env = {**read_env(ENV), **{k: v for k, v in os.environ.items() if k.startswith("REDDIT_")}}
    cid, secret = env.get("REDDIT_CLIENT_ID"), env.get("REDDIT_CLIENT_SECRET")
    if not cid or not secret:
        print(f"reddit: no credentials in {ENV}; leaving {OUT.name} unchanged")
        return 0

    fresh = fetch_all(token(cid, secret))

    old = {}
    if OUT.is_file():
        for c in json.loads(OUT.read_text()).get("data", {}).get("children", []):
            d = c.get("data") or {}
            if d.get("id"):
                old[d["id"]] = d
    for p in fresh:
        old[p["id"]] = {k: p[k] for k in KEEP if k in p}

    children = [{"kind": "t3", "data": d}
                for d in sorted(old.values(), key=lambda d: d.get("created_utc", 0), reverse=True)]
    doc = {"kind": "Listing", "source": f"https://www.reddit.com/user/{USER}/submitted/",
           "note": "Copy of public Reddit posts, refreshed by tools/fetch_reddit.py",
           "data": {"children": children}}
    text = json.dumps(doc, ensure_ascii=False, indent=1, sort_keys=True) + "\n"
    if not OUT.is_file() or OUT.read_text() != text:
        OUT.parent.mkdir(exist_ok=True)
        OUT.write_text(text)
        print(f"reddit: {len(children)} posts ({len(fresh)} fetched) -> {OUT.name}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # never break the data publish because of Reddit
        print(f"reddit: fetch failed: {e}", file=sys.stderr)
        sys.exit(0)
