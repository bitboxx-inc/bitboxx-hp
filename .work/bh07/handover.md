# BH07 申し送り（DSP-20261213-BH07）

**結論: BH06 は本番に出た。**

- https://www.bitboxx.co.jp は 2026-12-13 08:08（UTC）の配信に更新された。
- 内容は、工程グラデーション＋正面完成＋グリッチで、読み出しに `STAGE 05 FINAL` の行がある版。
- 両経路のデプロイとも成功した。戻しは行っていない。

## 1. マージしたもの

- PR: bitboxx-inc/bitboxx-hp#8（`design/bh06-front-finish` → main）
- **マージコミット `d1547fb`**（親: `de0c449`, `6812694`）
- 中身:

  | コミット | 内容 |
  |---|---|
  | `5d783ad` | BH03（白基調ブランド） |
  | `e2f3bf2` | BH04 |
  | `d2f0383` | BH05 |
  | `55818e8` | BH06 |
  | **`6812694`** | BH07 の修正。下記 ⚠ を参照 |

  BH06 は BH03 からの積み重ねなので、BH03〜BH05 も同時に本番に出た。本番はそれまで BH01（夜の星空）だった。
- 競合はなかった（main `de0c449` はブランチの祖先）。
- 未コミットの `.idea/misc.xml` は混ぜていない。
- 手順は AP06 と同じ:
  1. 配信前の本番を保存した（`before/`、`shots/before-*`）。
  2. digiot-abc で PR を作り、Cloudflare のプレビュー CI が成功したことを確かめた（run 49084394066、修正後は 49085303616）。
  3. プレビュー https://design-bh06-front-finish.bitboxx-hp.pages.dev を実地で確認した。
  4. マージした。
  5. gh は Xenuzever に戻した。

### ⚠ 依頼の範囲外で 1 件だけ直したこと（`6812694`）

プレビューの確認中に、BH06 の不具合を見つけた。

- **症状**: ホームの既定の焦点 01（正四面体）が完成しない。読み出しは `STAGE 04 FINISHING` で止まっていた。
- **原因**:
  - 公転中、カメラは焦点の惑星を ω/2.6 だけ遅れて追う。そのため方位の差が 0.06 rad 残り、到着の閾値 0.04 を超えたままになる。
  - BH06 の検証は公転を止めた状態だけで行っていたので、見落としていた。
- **修正**: 正面の方位を、焦点の惑星の角速度で補う（Orrery.svelte の `focusOmega`）。見た目の設計は変えていない。
- **修正後の確認**: 焦点の惑星は方位の差 0.000 で完成し、焦点を送るとグリッチで完成する。幅スキャンは t0=12 / 47 とも重なり 0、はみ出し 0。svelte-check 0/0、eslint clean。

この不具合のまま出すと「正面完成」が既定の画面で起きないため、マージ前に直した。

## 2. デプロイ

| 先 | 経路 | 結果 |
|---|---|---|
| **www.bitboxx.co.jp**（GitHub Pages） | `deploy-pages.yml` | 成功（run 49085410970） |
| bitboxx-hp.pages.dev（Cloudflare Pages） | `deploy-cloudflare-pages.yml` → `release.sh` | 成功（run 49085410994、デプロイ `https://7d4ab088.bitboxx-hp.pages.dev`） |

## 3. 本番の確認

`www.bitboxx.co.jp` と `bitboxx-hp.pages.dev` の両方で確認した。

| パス | 配信前 | 配信後 |
|---|---|---|
| `/` `/privacy_policy` `/terms_of_service` | 200 | 200 |
| `/no-such-page` | 404 | 404 |
| `/meet-background` | 404 | 404（配信前から 404。今回の変更とは無関係） |

- 新しい版であること: `last-modified` が `Fri, 11 Dec 2026 06:02:12 GMT` から `Sun, 13 Dec 2026 08:08:21 GMT` に変わった。
- ホーム:
  - デスクトップ・モバイルとも、モデルが読み込まれ、読み出しは `STAGE 05 FINAL`。
  - JS エラー 0、横はみ出し 0。
  - 公転させたまま 12 秒観察した（`motion-check.mjs`）。焦点 01・02 とも完成した。
- グリッチ: 本番で到着の 3 時点を撮った（`shots/prod/{desktop,mobile}-{1-before,2-glitch,3-after}.png`）。
  - 到着直前は p 0.47（03 CLAY）、グリッチの中盤は g ≈ 0.31、完成直後は p 1.00（05 FINAL）。
  - デスクトップでは帯のずれ・インクの走査線・sakura の線が出る。モバイルは帯ごとの完成だけ（BH06 の設計どおり）。
- **本文の差分なし**:
  - プライバシーポリシーと利用規約は、本文のテキストを配信前と比べて完全に一致した（938 / 909 文字）。
  - マージ差分の中の route ファイルは `+layout.svelte` と `+page.svelte` だけ。日本語の差分は CSS のコメントだけで、表示される文言は変わっていない。
- スクリーンショット（`.work/bh07/shots/`）:

  | 接頭辞 | 内容 |
  |---|---|
  | `before-*` | 配信前の本番 |
  | `preview-*` | プレビュー |
  | `after-*` | 本番 www |
  | `cf-*` | 本番 pages.dev |
  | `prod/` | 本番でのグリッチの 3 時点 |

## 4. 戻し方（今回は使っていない）

戻し先は **`de0c449`**（BH01 の夜のヒーロー。2026-12-11 の配信）。

- **www.bitboxx.co.jp（GitHub Pages）と Cloudflare の両方**:
  - main で `git revert -m 1 d1547fb` を push すれば、両経路が de0c449 相当で再デプロイされる。
  - GitHub 側の手順:
    ```
    git switch -c revert/bh07 origin/main
    git revert -m 1 d1547fb
    # PR を作って main へマージする (または main へ直接 push)
    ```
  - デプロイの段だけ落ちたら、同じ run を再実行せず、`gh workflow run deploy-pages.yml -R bitboxx-inc/bitboxx-hp --ref main` で新しく起こす。
- **Cloudflare Pages だけを即座に戻す場合**:
  - 前の production デプロイ `dff860b2`（https://dff860b2.bitboxx-hp.pages.dev、de0c449、run 48725094303）へ rollback する。
  - ダッシュボードの Deployments から行うか、API で `POST /accounts/<bitboxx>/pages/projects/bitboxx-hp/deployments/<id>/rollback` を呼ぶ。
  - このマシンには Cloudflare のトークンがないので、デプロイ ID の完全な値は確認していない。ダッシュボードで `dff860b2` から始まるものを選ぶ。
- 修正 `6812694` だけを戻したい場合は不要。戻すなら BH06 全体（上記）。

## 5. 残件・注意

1. **ローカルの `main` は更新していない**: `/private/tmp/bh01-merge` の worktree（自分の作業ではないので触っていない）が main を checkout しているため。`origin/main` は `d1547fb`。
2. BH06 の「決めてほしいこと」は未決のまま（`.work/bh06/handover.md` §5）:
   - 焦点の惑星は常に完成でよいか
   - グリッチの長さ・強さ
   - 戻りの速さ
   - STAGE の切り替わりの時点
   - モバイルのずれ
3. この申し送りとスクリーンショットの一覧は、ブランチ `design/bh06-front-finish` にローカルコミットのみ（main へ push すると再デプロイになるため、push していない）。
