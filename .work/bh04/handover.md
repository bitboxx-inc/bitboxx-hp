# BH04 申し送り: 技術で奥行きと質感を作り直す

- 依頼: DSP-20261213-BH04
- ブランチ: `design/bh04-tech-depth` (BH03 `design/white-ink-sakura` 5d783ad から)
- **ローカルコミットのみ。push・デプロイはしていない** (main への push は本番デプロイになるため)

## やったこと

BH03 の白基調はそのまま。インク #111014 を主役にし、sakura #FF2630 は焦点のレティクル (照準ブラケット) の一点だけに使う。

| 項目 | 内容 |
| --- | --- |
| モデル | 「!?」立方体と 5 つのプラトン立体を事前に作った GLB (`static/models/orrery-{high,low}.glb`)。Web 側は読み込んで描くだけで、実行時に重い形状生成はしない |
| 材質 | 立方体: 研磨アルミ (ヘアラインの法線、ORM、インクの印刷は金属度 0 で焼き込み)。惑星: 光学ガラス (transmission / ior 1.5 / volume) + 黒い陽極酸化金属の枠 (稜線の管 + 頂点の球を 1 形状に結合)。枠がそのまま物理的なインクの輪郭になる |
| 光 | RoomEnvironment を PMREM に焼いた環境反射 (HDRI の取得は不要) + NeutralToneMapping (白とインクの色味を保つ)。発光やぼかしでのごまかしはしない (BH03 の sakura の光暈と芯の光は削除) |
| 奥行き | 真の透視投影 (fov 32°/44°、焦点距離に換算して 41.8 mm)。白い霧で空気遠近を出す (霧の範囲はカメラ距離に追従)。黄道面に極座標のグリッド (1 u ごと、30° ごと) |
| 軌道 | `src/lib/orrery/kepler.ts`: 楕円、ケプラー方程式をニュートン法で解く。近点で速く、遠点で遅い。T = 10.8·a^1.5 s。検算は `kepler-check.txt` (残差 8.9e-16、q/Q と速さの比は理論値と一致、vis-viva の誤差は 0.001% 以内) |
| カメラ | 焦点の惑星の方位を追う (+0.3 rad ずらして寸法線を斜めに入れる)。縦長画面では軌道面を倒さず、カメラを光軸まわりにロールする |
| 図面 UI | 寸法線 `r` (平行にずらし、引出線と 45° の端末記号を付ける。立方体に隠れる区間は破線のかくれ線)、近点 q / 遠点 Q の十字マーカー、長軸の中心線 (破線)。読み出しは a e i / T q Q / r θ v / x y z とカメラ az el f d t、縮尺 1 u。すべてインクの細線と JetBrains Mono。文字は重なる位置に来たら線に沿ってずらし、置き場所がなければ出さない |
| 読み込み | 初回は稜線だけの「設計図」を描く。アイドル時に GLTFLoader と meshopt を動的 import し、GLB を読む。届いたら設計図を 0.7 秒でフェードさせて実物に置き換える (`shots/after/*-blueprint.png`) |
| 止める | タブ非表示 (visibilitychange)、画面外 (IntersectionObserver)、コンテンツのウィンドウ表示中 (着陸アニメが終わってから) は rAF を止める。止まっている間にモデルが届いたら 1 枚だけ描き直す |
| 品質の段 | `high`: DPR は最大 2、テクスチャ 1024、ガラスは透過あり。`low` (短辺 < 720 / pointer: coarse / コア数 ≤ 4 / メモリ ≤ 4GB): DPR は最大 1.5、テクスチャ 512、透過なし (薄い反射膜 + クリアコートに差し替え) |
| ラベル | 候補位置 (外向き・上下・左右・内向き) を試し、HUD の帯、他のラベル、立体、立方体、レティクルに重ならず画面に収まる位置を選ぶ |

`OrreryItem` から `r` と `phase` を外した (軌道は並び順で `ORBITS` が決める)。`+page.svelte` は `paused={!!view}` を渡すだけ。

## モデル生成 (再現手順)

Blender は環境にないため、three.js の手続き生成を headless Chrome で実行して GLB を書き出す。外部素材も有料サービスも使わない。乱数は seed 固定 (20240425) なので、同じ入力からは同じ結果になる。

```sh
export PATH=/opt/homebrew/bin:$PATH
node scripts/models/build-orrery.mjs        # → .work/bh04/3d/orrery-raw-{1024,512}.glb (PNG、可逆)
scripts/models/optimize-orrery.sh           # → static/models/orrery-{high,low}.glb
node .work/bh04/model-shot.mjs high         # 品質ループ用のスタジオ撮影 → .work/bh04/shots/model-high.png
```

- `scripts/models/orrery-model.js`: 形状と材質の定義。寸法は `PARAMS` にまとめた (立方体 1.32 u、角丸 0.07、枠の管 0.0105、頂点球 0.019)。ロゴのパスは `static/black.svg` と同じ。
- `scripts/models/build-orrery.mjs`: 小さな http サーバー + import map で `node_modules/three` をブラウザに渡し、`GLTFExporter` で GLB を書き出す。
- `scripts/models/optimize-orrery.sh`: `@gltf-transform/cli@4` (pnpm dlx) で dedup → weld → webp (q88) → meshopt。KTX2 は `toktx` がないので見送った (下の「未決事項」参照)。
- 品質ループで直したもの: ロゴが上下反転していた (`flipY=false` を指定すると GLTFExporter の反転が働かない。既定に戻した)、ロゴのパスの写し間違い 2 か所。
- 検査: `realistic-3d/scripts/inspect_gltf.py` は 0 errors (`inspect-gltf.txt`)。警告はガラスと枠にマップがないことだけ。画面上で 0.3〜0.4 u の大きさなら一様な材質で足り、マップを足すと重くなるだけなので意図した設計。

## アセットと計測

計測環境: Apple M5、Chrome、vite preview。描画コストは vsync とフレームレート上限を外して計測 (`cost.mjs`、結果は `cost-bh03.json` / `cost-bh04.json`)。

| | high | low |
| --- | --- | --- |
| GLB | 133 KB (転送 130 KB) | 112 KB (転送 109 KB) |
| テクスチャ | webp 1024² ×3 (合計 37 KB) | webp 512² ×3 |
| 描画 (draw calls / triangles) | 24 / 23.4k (透過パス込み) | 18 / 11.7k |
| 1 フレーム (中央値 / p95) 1440×900 DPR2 | 2.9 / 4.4 ms | 0.3 / 3.2 ms |
| モバイル 390×844 DPR3 → low | — | 1.3 / 3.3 ms |
| 画面外での描画 | 0 フレーム | 0 フレーム |

| JS (gzip) | BH03 | BH04 |
| --- | --- | --- |
| 初回 (three を含む) | 約 172 KB | 約 191 KB (+19 KB: Fog・PBR・図面 UI・Kepler) |
| 遅延 (モデル到着時) | — | GLTFLoader 13.6 KB + meshopt デコーダ 5.9 KB |

- モデルは load の後のアイドル時に取りに行く。ローカルでは 0.3〜0.4 秒で到着した。初回の印象は設計図が担う。
- BH03 側の「画面外での描画 0」は計測用フックがないため測れていない (表の値は BH04 のみ)。

## 後処理 (DOF など) を使わない理由

- **DOF は使わない。** 被写界深度はモバイルで切る前提になる。そうすると、デスクトップとモバイルで奥行きの作り方が別物になる。さらに、ぼけは精密な図面 UI (細線・寸法値) とぶつかる。焦点の手前の線までぼけると「測っている」感じが消える。
- 奥行きは後処理ではなく、**真の透視 + 空気遠近 (霧) + 環境反射 + 線の濃淡** で作った。これなら両方の段で同じ見え方になり、追加のパスもいらない。
- ブルーム・ACES (BH02 の方式) も使わない。発光でごまかさないという指示があり、白とインクの色を保つため Neutral を採用した。
- 結果として後処理のパスはゼロ。high の追加コストはガラスの透過パスだけ。

## 検証

- 撮影: `.work/bh04/shots/after/` (desktop / mobile × home・f1〜f4 (焦点の送り)・about・contact・blueprint (モデル到着前)・low・reduced)。before は BH03 の after を `shots/before/` に複製した。品質ループ: `shots/model-{high,low}.png`。
- 幅スキャン (`width-scan.mjs`): 15 幅 (320〜2560) × 焦点 5 つ = 75 状態を、t = 12 s と t = 47 s の 2 時点で確認。**重なり 0、はみ出し 0** (`width-scan.json` / `width-scan-t47.json`)。対象は HUD (ロゴ・お知らせ・EST・規約)、読み出し 2 つ、惑星ラベル 5 つ、図面の文字 (r・q・Q)。
- svelte-check は 0 errors / 0 warnings。ESLint は変更したファイルで 0。build は通る。
- prefers-reduced-motion: 時間を止め、状態が変わったときだけ 1 枚を描く。立方体はロゴが読める角度に固定。
- 既存の操作 (ホイール・ドラッグ・矢印キー・ラベルのクリック・惑星クリックでの着陸・ハッシュ遷移) はそのまま。ドラッグの送りは「投影した角度 ≥ 0.45 rad で ±1」に単純化した (惑星の間隔が等しくなくなったため)。

## 未決事項 (オーナー判断)

1. **軌道要素の値。** `ORBITS` は見え方で選んだ値で、実在の天体ではない (e は 0.05〜0.21)。もっと速さの差を見せたいなら e を上げる。
2. **時間の速さ。** 内側の周期は 48 s、外側は 110 s。ゆっくり動いて「止まっていない」程度にしてある。
3. **読み出しの量。** デスクトップは 4 行 (a e i / T q Q / r θ v / x y z) と CAM、モバイルは 2 行。情報が多すぎるなら xyz 行を削る。
4. **KTX2 (Basis) にするか。** 今は webp で、GPU 上では展開後のサイズ (1024² で 1 枚約 5.6 MB) を食う。`toktx` を入れれば VRAM を約 1/4 にできるが、デコーダが増える (約 +200 KB の wasm)。今の 3 枚なら webp で足りると判断した。
5. **low の判定条件。** 短辺 < 720 / coarse / コア数 ≤ 4 / メモリ ≤ 4GB。iPad Pro のような強いタブレットも coarse なので low になる。
6. **立方体の上面のロゴの向き。** 角丸の箱の UV の都合で、上面の「!?」は 180° 回った向きで見える。印刷物としては自然だと判断して残した。
7. **OG 画像。** まだ BH03 以前のまま (BH03 から持ち越し)。
8. 計測用フック `window.__orreryTune` (`tier` / `t0` / `freeze`) と `__orreryInfo` は、フックを定義したときだけ有効。本番に残すかどうか。

## ファイル

- `src/lib/components/Orrery.svelte`: 書き直し
- `src/lib/orrery/kepler.ts`: 新規
- `src/routes/+page.svelte`: items の整理、`paused`、prettier
- `static/models/orrery-{high,low}.glb`: 新規
- `scripts/models/`: 生成・圧縮
- `.work/bh04/`: 計測・撮影・幅スキャンのスクリプトと結果 (撮影画像と生 GLB は gitignore)
