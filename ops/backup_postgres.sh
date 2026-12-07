#!/bin/sh
set -eu

backup_dir=/var/backups/rasad/postgres-daily
stamp=$(date -u +%Y%m%dT%H%M%SZ)
target="$backup_dir/rasad-$stamp.dump"
temporary="$target.tmp"

install -d -o www-data -g www-data -m 0700 "$backup_dir"
runuser -u www-data -- pg_dump -Fc -d rasad -f "$temporary"
mv "$temporary" "$target"
chmod 0600 "$target"
ln -sfn "$(basename "$target")" "$backup_dir/latest.dump"
sha256sum "$target" > "$target.sha256"
find "$backup_dir" -type f \( -name '*.dump' -o -name '*.dump.sha256' \) -mtime +7 -delete
