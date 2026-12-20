#!/usr/bin/env bash
set -euo pipefail

RUNS="${1:-3}"
mkdir -p .maestro-artifacts

for run in $(seq 1 "$RUNS"); do
  echo "=== Maestro Run $run of $RUNS ==="
  for flow in tests/maestro/*.yaml; do
    echo "Running $flow..."
    maestro test "$flow" --format junit --output ".maestro-artifacts/run-${run}-$(basename "$flow" .yaml).xml"
  done
done

echo "✅ All Maestro flows passed $RUNS run(s) in a row."
