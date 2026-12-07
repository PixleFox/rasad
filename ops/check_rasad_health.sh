#!/bin/sh
set -eu

state_dir='/Users/alireza/Library/Application Support/RasadHealth'
state_file="$state_dir/state"
mkdir -p "$state_dir"
payload=$(/usr/bin/curl -fsS --max-time 15 https://ra100.ir/api/data-health 2>/dev/null || true)
if printf '%s' "$payload" | /usr/bin/grep -q '"status":"healthy"'; then
  next=healthy
else
  next=degraded
fi
previous=$(/bin/cat "$state_file" 2>/dev/null || true)
printf '%s' "$next" > "$state_file"
if [ "$next" = degraded ] && [ "$previous" != degraded ]; then
  /usr/bin/osascript -e 'display notification "سرویس یا داده‌های رصد نیاز به بررسی دارد" with title "هشدار سلامت رصد"' >/dev/null
elif [ "$next" = healthy ] && [ "$previous" = degraded ]; then
  /usr/bin/osascript -e 'display notification "وضعیت سرویس و داده‌ها دوباره سالم است" with title "رصد بازیابی شد"' >/dev/null
fi
