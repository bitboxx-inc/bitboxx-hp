#!/usr/bin/env bash
# BH04: 生の GLB を Web 向けに圧縮して static/models/ へ置く。
#   high: テクスチャ 1024 (デスクトップ) / low: 512 (モバイル)
# meshopt (EXT_meshopt_compression) + webp。KTX2 は toktx が要るため不採用 (handover 参照)。
set -euo pipefail
cd "$(dirname "$0")/../.."
RAW=.work/bh04/3d
OUT=static/models
mkdir -p "$OUT"
gt() { pnpm dlx @gltf-transform/cli@4 "$@"; }
for v in "1024:high" "512:low"; do
	size=${v%%:*}; name=${v##*:}
	tmp="$RAW/orrery-$name-tmp.glb"
	gt dedup "$RAW/orrery-raw-$size.glb" "$tmp"
	gt weld "$tmp" "$tmp"
	gt webp "$tmp" "$tmp" --quality 88
	gt meshopt "$tmp" "$OUT/orrery-$name.glb" --level medium
	rm -f "$tmp"
done
ls -l "$OUT"
