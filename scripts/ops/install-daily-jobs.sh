#!/bin/zsh
# Install (or remove) the sandbox daily-jobs schedule on this Mac.
#   zsh scripts/ops/install-daily-jobs.sh            # install / update: runs at 00:20 and 17:40 daily
#   zsh scripts/ops/install-daily-jobs.sh --remove   # stop and remove it
# The dev server (npm run dev) must be running at those times for the jobs to run; otherwise the run is
# logged as failed and the next day's run catches up (each job is safe to re-run for a business date).
set -euo pipefail
LABEL=com.bankscart.daily-jobs
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/bankscart-daily-jobs.log"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"

if [[ "${1:-}" == "--remove" ]]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  [[ -f "$DEST" ]] && mv "$DEST" "$DEST.removed"
  echo "Removed $LABEL (plist kept as $DEST.removed)."
  exit 0
fi

NPM_DIR="$(dirname "$(command -v npm)")"
[[ -n "$NPM_DIR" ]] || { echo "npm not found on PATH"; exit 1; }
grep -q '^CRON_SECRET=' "$REPO/.env.local" 2>/dev/null || { echo "CRON_SECRET is not set in .env.local"; exit 1; }

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
sed -e "s#__REPO__#$REPO#g" -e "s#__PATH__#$NPM_DIR:/usr/bin:/bin:/usr/sbin:/sbin#g" -e "s#__LOG__#$LOG#g" \
  "$REPO/scripts/ops/launchd/$LABEL.plist.template" > "$DEST"
plutil -lint "$DEST" >/dev/null
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DEST"
echo "Installed $LABEL: runs at 00:20 and 17:40 daily (a missed time runs at the next wake). Log: $LOG"
echo "Run it now with: launchctl kickstart gui/$(id -u)/$LABEL"
