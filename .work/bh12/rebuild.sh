#!/bin/zsh
# ビルド → プレビュー再起動 (sirv はファイル一覧をキャッシュするので毎回立て直す)
export PATH=/opt/homebrew/bin:$PATH
cd ~/IdeaProjects/bitboxx-hp
lsof -t -iTCP:4173 -sTCP:LISTEN | xargs -r kill 2>/dev/null
pnpm build > /tmp/bh12-build.log 2>&1 || { tail -30 /tmp/bh12-build.log; exit 1; }
(pnpm preview --port 4173 --strictPort > /tmp/bh12-preview.log 2>&1 &)
sleep 3
