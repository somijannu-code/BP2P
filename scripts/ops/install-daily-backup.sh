#!/bin/zsh
# Install (or remove) the daily encrypted database backup on this Mac. See docs/operations/DAILY_BACKUPS.md.
#   zsh scripts/ops/install-daily-backup.sh            # install or update: runs at 13:15 daily, and once now
#   zsh scripts/ops/install-daily-backup.sh --remove   # stop it (backups and the key are kept)
# The app does not need to be running. A time missed while the Mac is asleep runs when it wakes.
set -euo pipefail
LABEL=com.bankscart.daily-backup
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/bankscart-daily-backup.log"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"

if [[ "${1:-}" == "--remove" ]]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  [[ -f "$DEST" ]] && mv "$DEST" "$DEST.removed"
  echo "Removed $LABEL. Your backups and the key are still there."
  exit 0
fi

NPM="$(command -v npm || true)"
[[ -n "$NPM" ]] || { echo "npm not found on PATH"; exit 1; }

echo "Taking the first backup now (about two minutes)..."
(cd "$REPO" && npm run --silent backup:daily)

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
sed -e "s#__REPO__#$REPO#g" -e "s#__PATH__#$(dirname "$NPM"):/usr/bin:/bin:/usr/sbin:/sbin#g" -e "s#__LOG__#$LOG#g" \
  "$REPO/scripts/ops/launchd/$LABEL.plist.template" > "$DEST"
plutil -lint "$DEST" >/dev/null
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DEST"

# macOS may stop background jobs from reading a folder inside Downloads, although Terminal can. So prove the
# scheduled job itself works, instead of finding out weeks later.
echo "Checking that the scheduled job works on its own..."
STATUS="$HOME/.bankscart-backups/last-backup.json"
MARK="$(mktemp)"
launchctl kickstart "gui/$(id -u)/$LABEL"
for i in {1..60}; do
  sleep 5
  if [[ "$STATUS" -nt "$MARK" ]]; then break; fi
done
if [[ "$STATUS" -nt "$MARK" ]] && grep -q '"ok": true' "$STATUS"; then
  echo "Done: a backup runs at 13:15 every day. Log: $LOG"
else
  echo "The scheduled job did NOT work, although the backup above did. The last lines of its log:"
  tail -5 "$LOG" 2>/dev/null || true
  echo "If it says 'Operation not permitted', macOS is blocking the Downloads folder. Open System Settings > Privacy & Security >"
  echo "Full Disk Access, add /bin/zsh (press Cmd+Shift+G to type the path), and run this again. Or move the project out of Downloads."
  exit 1
fi
