---
id: board-view-idea-link
title: ユーザは、ボードのページで、アイデアカードのタイトルをクリックすると GitHub のカードファイルを開き、詳細を読みたい
category: board
---

## アイデア

「ボードを見せて」で出すページ（`board-view`）で、アイデアカードのタイトルを押すと、GitHub 上のそのカード（置き場所のブランチの `cards/<id>/card.md`）が開き、本文を読めるようにする。

- **タイトルをリンクにする。** アイデアの区画のカードは、タイトルを GitHub のカードのファイルへのリンクにする（例: `https://github.com/<owner>/<repo>/blob/ai-board-data/.ai-board/cards/<id>/card.md`）。新しいタブで開き、`rel="noopener noreferrer"` を付ける
- **URL の組み立てに要るもの。** リポジトリ（`origin`）と置き場所のブランチ名（既定は `ai-board-data`）。`status --json --active` に載っていなければ、どこで組むか（`status` の出力に足す / `render.mjs` で組む）を決める
- **GitHub が未設定のボード。** URL を組めないときは、タイトルは今までどおりの文字にする

## 背景

2026-11-29、ボードのページでアイデアを眺めていて、タイトルだけでは中身がわからず、詳しく読みたくなった。
今は `ai-board card show <id>` を手で打つしかない。ページから 1 回押すだけでカードの本文を読めるほうが、並べ替えや着手の判断がしやすい。

## 論点

- **ほかの区画のカード。** `board-view-title-link`（PR のあるカードはタイトルで PR を開く）との関係。PR の無い判断待ち・AI 作業中のカードも、同じくカードのファイルへ飛ばすか
- **リンクの見た目。** `board-view-title-link` とそろえる
