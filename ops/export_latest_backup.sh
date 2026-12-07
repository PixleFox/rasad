#!/bin/sh
set -eu
exec cat /var/backups/rasad/postgres-daily/latest.dump
