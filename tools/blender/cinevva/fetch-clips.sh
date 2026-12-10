#!/usr/bin/env bash
# Download Cinevva CDN clips into assets/work/cinevva/clips/ (not committed).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
MANIFEST="$(dirname "$0")/clips.manifest"
OUT="$ROOT/assets/work/cinevva/clips"
CDN="${CINEVVA_CDN:-https://cdn.cinevva.com/rt/clips/1}"

mkdir -p "$OUT"

fetched=0
skipped=0
failed=0

while IFS= read -r line || [[ -n "$line" ]]; do
	# strip comments / blank
	line="${line%%#*}"
	line="$(echo "$line" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
	[[ -z "$line" ]] && continue
	file="$line"
	dest="$OUT/$file"
	if [[ -f "$dest" && "${FORCE:-}" != "1" ]]; then
		echo "skip  $file (exists; FORCE=1 to re-download)"
		skipped=$((skipped + 1))
		continue
	fi
	url="$CDN/$file"
	echo "fetch $file"
	if curl -fsSL --retry 2 -o "$dest.partial" "$url"; then
		mv "$dest.partial" "$dest"
		fetched=$((fetched + 1))
	else
		rm -f "$dest.partial"
		echo "FAIL  $file ($url)" >&2
		failed=$((failed + 1))
	fi
done < "$MANIFEST"

echo "done: fetched=$fetched skipped=$skipped failed=$failed → $OUT"
[[ "$failed" -eq 0 ]]
