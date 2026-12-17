#!/bin/bash
# Keep a recorder alive: restart it 5 s after any exit. Usage: supervise.sh <script> <outfile>
cd "$(dirname "$0")"
while true; do
  caffeinate -i node "$1" "$2" 48
  echo "$(date -u +%FT%TZ) exited $?, restarting" >> "$2.supervise.log"
  sleep 5
done
