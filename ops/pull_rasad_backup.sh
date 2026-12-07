#!/bin/sh
set -eu

destination='/Users/alireza/.local/share/rasad-backups'
key='/Users/alireza/.ssh/rasad_backup_ed25519'
stamp=$(date +%Y-%m-%d)
temporary="$destination/.rasad-$stamp.dump.tmp"
target="$destination/rasad-$stamp.dump"

mkdir -p "$destination"
/usr/bin/ssh -i "$key" -p 9011 -o BatchMode=yes -o StrictHostKeyChecking=yes root@87.107.165.210 > "$temporary"
[ "$(/usr/bin/head -c 5 "$temporary")" = 'PGDMP' ]
mv "$temporary" "$target"
chmod 0600 "$target"
find "$destination" -type f -name 'rasad-*.dump' -mtime +14 -delete
