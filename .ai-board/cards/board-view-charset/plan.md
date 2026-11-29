# ボードのページを手元で開いても日本語が化けないよう、ひな形に文書の外枠を足す

## 提案

### Why

「ボードを見せて」で書き出す `.ai-board/local/board.html` をブラウザで開くと、日本語が化ける（2026-11-29 に確かめた）。
ファイルの中身は UTF-8 で正しいが、ひな形 `.claude/skills/board-view/template.html` が `<title>` から始まり、`<!doctype html>` も `<meta charset>` も無い。
`file://` で開くとブラウザは文字コードを推測し、外す。
ひな形は Artifact で公開していたころの書き方（公開するときに外枠が足される前提）のままで、2026-11-22 に HTML のファイルへ書き出すよう改めた（ADR 0019）ときに外枠を足し忘れている。

### What Changes

- **ひな形の先頭に文書の外枠を足す。** `<!doctype html>`・`<html lang="ja">`・`<head>` を置き、`<head>` の最初に `<meta charset="utf-8">` を、続けて `<meta name="viewport" content="width=device-width, initial-scale=1">` を置く。
  今の `<title>`・`<style>` は `<head>` に、描画の要素と `<script>` は `<body>` に入れ、閉じタグを足す
- **Artifact の名残の `<meta name="claude:viewport-fit-sides" content="cover">` を消す。** ファイルとして開くページでは何も効かない
- **テストで外枠を確かめる。** `render.mjs` の出力が `<!doctype html>` で始まり、先頭の 1024 バイトの中に `<meta charset="utf-8">` があることを、`src/__tests__/board-view-render.test.ts` で確かめる

### Impact

- 変わるファイル: `.claude/skills/board-view/template.html`、`src/__tests__/board-view-render.test.ts`
- `render.mjs` が流し込むデータの形、`status --json --active`、スキルの手順は変えない

## 仕様の差分

- 仕様の変更なし（ボードのページは `board-view` のスキルの側にあり、`docs/specs/` に要件が無い。CLI の出力とデータの形も変わらない。ADR 0019）

## 設計

### Decisions

- `<meta charset="utf-8">` を `<head>` の最初の子に置く。ブラウザは文字コードの宣言を先頭の 1024 バイトの中でしか探さないため、`<style>` の後ろに置くと効かないことがある
- `<html lang="ja">` を付ける。日本語のフォントの選び方（漢字の字形）が安定する
- データの印（`/*__BOARD__*/null`）と描画の JS には触らない。外枠のタグを足し、要素を `<head>` / `<body>` に振り分けるだけにする
- テストは出力（`renderHtml` の結果）に対して書く。ひな形の文字列ではなく、人が開くものを確かめるため

### 仮定

- `claude:viewport-fit-sides` の meta は消してよい。ページは Artifact で公開しなくなり（ADR 0019 の 2026-11-22 の改訂）、ほかに読む者がいない（リポジトリの中で参照が無い）
- viewport の meta を足す。狭い画面では 1 列に落とすレイアウトがひな形の CSS に既にあり、スマホのブラウザで開いたときに効かせるため

### 退けた代案

- `render.mjs` で出力の先頭に外枠を足す — ひな形を見ただけでページの全体が読めなくなる。HTML はひな形に置くという ADR 0019 の分け方にも合わない
- ファイルの先頭に BOM を付ける — 宣言が無いことは変わらず、ほかの道具（`grep` など）で扱いにくくなる
- `<meta charset>` だけを足し、`<!doctype html>` は足さない — doctype が無いと quirks モードで描かれ、CSS の解釈がブラウザごとにずれる

### Risks / Trade-offs

- 要素を `<head>` / `<body>` に振り分け直すので、描画の JS が `document.body` などに頼っていれば挙動が変わりうる。今のスクリプトは `<body>` の終わりで走る形に置くので、DOM の組み立ては変わらない見込み。動作確認で目で見て確かめる

### Non-Goals

- ページの見た目・項目を変えること（別のアイデアカードがある）
- `claude:viewport-fit-sides` を残して Artifact でも公開できる形を保つこと（人に判断してほしいこと）

## 動作確認の手順

1. `npm run build` の後に、試しの置き場所（`AI_BOARD_STORE`）で `node dist/cli.js status --json --active | node .claude/skills/board-view/render.mjs > <スクラッチパッド>/board.html` を実行し、`head -c 200` で先頭が `<!doctype html>` と `<meta charset="utf-8">` で始まることを見る
2. `file <スクラッチパッド>/board.html` で UTF-8 のテキストと出ることを見る
3. 書き出したファイルをブラウザ（`file://`）で開き、日本語が化けずに判断待ち・AI 作業中・アイデアが描かれることを目で見る（AI は動かせない。人が PR中 で確かめる）

## タスク

### 1. ひな形に外枠を足し、テストで確かめる

- [x] `src/__tests__/board-view-render.test.ts` に、出力が `<!doctype html>` で始まり、先頭の 1024 バイトの中に `<meta charset="utf-8">` があり、`<html lang="ja">` を含むことを確かめるテストを足す（先に落ちることを見る）
- [x] `.claude/skills/board-view/template.html` に `<!doctype html>`・`<html lang="ja">`・`<head>`（`<meta charset="utf-8">`・viewport の meta・`<title>`・`<style>`）・`<body>` を足し、`claude:viewport-fit-sides` の meta を消す
- [x] 品質ゲートを通す

## 探索メモとの対応

- 探索メモなし
- 人と決めた（2026-11-29）: チャットで文字化けを見つけ、アイデアカードにして着手すると決めた

## 人に判断してほしいこと

- Artifact の名残の `<meta name="claude:viewport-fit-sides">` を消すか。既定: 消す（ページは HTML のファイルとして開くだけになり、効かないため）
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）

## AI レビュー

指摘なし

## 締め

2026-11-29。動作確認の結果と判断してほしいことは PR #121 の本文にある。
