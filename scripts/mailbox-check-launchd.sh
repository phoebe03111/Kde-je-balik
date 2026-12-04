#!/bin/zsh
# Personal mode: the daily mailbox check (ticket 13) as a macOS launchd job.
#
#   scripts/mailbox-check-launchd.sh install [hour] [minute]   daily at 07:30 unless told otherwise
#   scripts/mailbox-check-launchd.sh status                    is it loaded, and the last log lines
#   scripts/mailbox-check-launchd.sh run                       run it once now (reads mail: costs money)
#   scripts/mailbox-check-launchd.sh uninstall
#
# The job runs `pnpm personal:check` as you, from this repo, with the settings
# in .env.local. If the Mac is asleep at that time, launchd runs it on wake; if
# it is off, the next day's check covers the missed days. It reads at most
# MAILBOX_CHECK_LIMIT new emails (50 by default, about $0.70) per run.
set -euo pipefail

LABEL="com.kde-je-balik.mailbox-check"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs/kde-je-balik"
LOG="$LOG_DIR/mailbox-check.log"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
DOMAIN="gui/$(id -u)"

case "${1:-}" in
  install)
    hour="${2:-7}"
    minute="${3:-30}"
    if [[ ! "$hour" =~ '^[0-9]+$' || "$hour" -gt 23 || ! "$minute" =~ '^[0-9]+$' || "$minute" -gt 59 ]]; then
      echo "Hour must be 0-23 and minute 0-59." >&2
      exit 1
    fi
    pnpm_bin="$(command -v pnpm || true)"
    node_bin="$(command -v node || true)"
    if [[ -z "$pnpm_bin" || -z "$node_bin" ]]; then
      echo "pnpm and node must be on your PATH when you install." >&2
      exit 1
    fi
    case "$REPO" in
      "$HOME/Desktop"/* | "$HOME/Documents"/* | "$HOME/Downloads"/*)
        echo "Note: this repo is in a folder macOS protects ($REPO)."
        echo "A launchd job may be refused access to it. If 'status' shows 'Operation not permitted',"
        echo "see docs/personal-mode.md, section 'Daily mailbox check'. The job's node binary: $node_bin"
        ;;
    esac
    mkdir -p "$HOME/Library/LaunchAgents" "$LOG_DIR"
    cat >"$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$pnpm_bin</string>
    <string>-s</string>
    <string>personal:check</string>
  </array>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(dirname "$node_bin"):$(dirname "$pnpm_bin"):/usr/bin:/bin</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>$hour</integer>
    <key>Minute</key><integer>$minute</integer>
  </dict>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST
    launchctl bootout "$DOMAIN" "$PLIST" 2>/dev/null || true
    launchctl bootstrap "$DOMAIN" "$PLIST"
    printf 'Installed: the mailbox is checked daily at %02d:%02d. Log: %s\n' "$hour" "$minute" "$LOG"
    ;;
  status)
    if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
      echo "Loaded."
      launchctl print "$DOMAIN/$LABEL" | grep -E 'last exit code|runs =' || true
    else
      echo "Not installed."
    fi
    if [[ -f "$LOG" ]]; then
      echo "Last log lines ($LOG):"
      tail -n 5 "$LOG"
    fi
    ;;
  run)
    launchctl kickstart "$DOMAIN/$LABEL"
    echo "Started. Check the result with: $0 status"
    ;;
  uninstall)
    launchctl bootout "$DOMAIN" "$PLIST" 2>/dev/null || true
    if [[ -f "$PLIST" ]]; then
      rm "$PLIST"
    fi
    echo "Uninstalled. The log stays at $LOG."
    ;;
  *)
    echo "Usage: $0 install [hour] [minute] | status | run | uninstall" >&2
    exit 1
    ;;
esac
