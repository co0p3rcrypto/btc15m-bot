#!/usr/bin/env bash
# End-to-end: data -> self-tests -> screening (IS+VAL only) -> engine check -> one-time holdout -> report.
set -euo pipefail
cd "$(dirname "$0")"
python3 -I -B fetch_data.py
python3 -I -B selftest.py
python3 -I -B screen.py
python3 -I -B verify_engine.py
python3 -I -B holdout.py   # replay-only if HOLDOUT_TOUCHED exists for the same selection
python3 -I -B report.py
