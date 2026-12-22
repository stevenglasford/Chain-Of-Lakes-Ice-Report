#!/usr/bin/env bash
# publish.sh - export the sheet and push data/ if it changed.
#
#   tools/publish.sh            run from a clone kept ONLY for this job
#
# Meant for cron on the home server. It resets its clone to origin/main before
# it starts, so it must never be pointed at a working copy somebody edits by
# hand: use a separate clone (FREEZE_CLONE, default ~/appdata/freeze-publisher/repo).
# It only ever adds a commit that touches data/, and it never force-pushes.
set -euo pipefail

CLONE="${FREEZE_CLONE:-$HOME/appdata/freeze-publisher/repo}"
REMOTE="${FREEZE_REMOTE:-git@github.com:stevenglasford/Chain-Of-Lakes-Ice-Report.git}"
LOCK="${CLONE%/repo}/publish.lock"

mkdir -p "$(dirname "$CLONE")"
exec 9>"$LOCK"
flock -n 9 || exit 0

if [ ! -d "$CLONE/.git" ]; then
  git clone -q "$REMOTE" "$CLONE"
fi
cd "$CLONE"
case "$(git rev-parse --show-toplevel)" in
  */freeze-publisher/repo) ;;
  *) echo "refusing to run outside a freeze-publisher clone: $(pwd)" >&2; exit 1 ;;
esac

git fetch -q origin main
git checkout -q -B main origin/main
git reset -q --hard origin/main

python3 tools/build_data.py
python3 tools/fetch_reddit.py || true

git add data sitemap.xml
if git diff --cached --quiet; then
  exit 0
fi
N=$(python3 -c "import json;print(json.load(open('data/manifest.json'))['observations'])")
LAST=$(python3 -c "import json;print(json.load(open('data/manifest.json'))['last_date'])")
git -c user.name="Minneapolis Frozen Lakes Report (data export)" \
    -c user.email="stevenglasford@users.noreply.github.com" \
    commit -q -m "data: $N observations through $LAST"
git push -q origin main
echo "$(date -Is) published: $N observations through $LAST"

# Mirror to the Hugging Face dataset (needs HF_TOKEN in ~/appdata/freeze-publisher/hf.env; skips without it).
python3 tools/push_hf.py || true
# Mirror to Kaggle too (needs kaggle.env + kaggle-venv; skips without them).
python3 tools/push_kaggle.py || true

# Tell search engines that use IndexNow (Bing, Yandex, Seznam, Naver...; Bing also feeds
# ChatGPT search and Copilot) which pages changed. Google reads sitemap.xml instead.
# The key is public by design: it only proves this site asked, and lives at /<key>.txt.
KEY=e5934da26b9a828e8ec85d2187a9c3e3
URLS='["https://freeze.glasford.io/","https://freeze.glasford.io/data/","https://freeze.glasford.io/data/latest.json","https://freeze.glasford.io/data/ice-thickness.csv","https://freeze.glasford.io/data/summary.md","https://freeze.glasford.io/sitemap.xml"]'
S=$(python3 -c "import json;print(json.load(open('data/manifest.json'))['seasons'][-1])")
URLS=${URLS%]},\"https://freeze.glasford.io/data/seasons/$S.csv\"]
curl -s -o /dev/null -w "$(date -Is) indexnow: HTTP %{http_code}\n" --max-time 30 \
  -H "Content-Type: application/json; charset=utf-8" \
  --data "{\"host\":\"freeze.glasford.io\",\"key\":\"$KEY\",\"keyLocation\":\"https://freeze.glasford.io/$KEY.txt\",\"urlList\":$URLS}" \
  https://api.indexnow.org/indexnow || echo "$(date -Is) indexnow: failed (harmless)"
