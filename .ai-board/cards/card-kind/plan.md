# アイデアカードに種類（ボード改修・ハーネス整備・リファクタリング）を付け、ボードで見分けられるようにする

## 提案

### Why

ユーザが、アイデアがどんな変更かを一目で分けたいと頼んだ（2026-11-29）。今のカードには分類の項目が無く、タイトルの頭に「リファクタリング:」と書いたカードが 1 枚あるだけである。
アイデアの多くが `board-view-*` のようにボードの見た目の話で、ループやレビューの手順を変えるカード（`new-review`・`restore-ci`）やリファクタリングが並びの中に埋もれる。
種類は人と話して、「誰のための変更か」で分ける 3 つに決めた（ボードのページ / 機能 / 通知 のように直す場所で分けると、人から見て区別できないため）。

### What Changes

- カードの frontmatter に種類 `category` を 1 つ足す。値は `board`（ボード改修）/ `harness`（ハーネス整備）/ `refactor`（リファクタリング）のどれかか、未設定（null）
- 書く口は AI に許す `ai-board card` に足す。`card create --category <値>`、起票の後に変える `card category <id> <値>`（`--clear` で外す）。`card seed` は seed のファイルの `category` を読み、`card export` は書き出す
- `ai-board card list` / `show` と `ai-board status --json`（`cards[]` と `ideas[]`）が `category` を出す
- ボードのページ（`board-view`）のアイデアに、種類のラベル（「ボード改修」など）を出す。並び順は変えない
- 種類の名前（日本語のラベル）は本体の関数 1 か所で持ち、ボードのページはそれを使う
- `.ai-board/seed/` を今のアイデアカード（2026-11-29 の置き場所のアイデアの列）に入れ直し、各ファイルに種類を書く。`order.txt` も今のアイデアの並びにする。マージの後に、人が seed から入れ直す

### Impact

- コード: `src/cards/models/schemas/card.schema.ts`・`src/cards/models/card.ts`・`src/cards/repositories/card-files.ts`・`src/cards/repositories/card-markdown.ts`・`src/cards/usecases/commands/`（起票と種類の書き込み）・`src/cards/cli/card-cli.ts`・`src/cards/cli/seed-cards.ts`・`src/board/models/status-report.ts`・`src/board/usecases/queries/get-status.query.ts`、そのテスト
- ボードのページ: `.claude/skills/board-view/render.mjs`・`template.html` と、そのテスト
- seed: `.ai-board/seed/*.md`・`order.txt`（今のアイデア 13 枚に入れ直す）。枚数と先頭の並びを書いている `README.md`・`docs/handbook.md`
- ドキュメント: `CLAUDE.md` のコマンド一覧、`docs/reference.md`、`docs/specs/card-category/spec.md`（新しい仕様）
- 置き場所の形の版（`STORE_VERSION`）は上げない（`### 仮定`）。ステージの導出・次の一手は変えない（種類は表示と並べ方のためだけの項目）

## 仕様の差分

### card-category（`docs/specs/card-category/spec.md`）（新しい仕様）

カードに付ける種類（ボード改修 / ハーネス整備 / リファクタリング）を、誰が書き、どこに出すかを定める。種類はステージの導出に使わない。

#### ADDED Requirements

##### Requirement: カードは種類を 1 つまで持つ

システムはカードの種類として `board` / `harness` / `refactor` のどれか 1 つか、未設定（null）だけを受け付けなければならない (MUST)。
決めた一覧の外の値を書いては SHALL NOT。種類の無いカードは今までどおり読めなければならない (MUST)。

###### Scenario: 種類を付けて起票する

- **WHEN** `ai-board card create --title <t> --category harness` で起票する
- **THEN** カードの種類は `harness` になり、`card show` の frontmatter に `category: harness` が出る

###### Scenario: 一覧に無い種類を渡す

- **WHEN** `ai-board card create --title <t> --category docs` で起票しようとする
- **THEN** 起票は拒まれ、受け付ける値の一覧が出て、カードは増えない

###### Scenario: 種類の無いカード

- **WHEN** 種類を付ける前に作ったカードを読む
- **THEN** カードは読め、種類は null になる

##### Requirement: 種類は AI のカードの口から書ける

システムは種類の書き込みを `ai-board card` の口（起票と `card category`）で受け付けなければならない (MUST)。
種類は人の判断ではないので、`## レビュー` には何も書いては SHALL NOT。ステージの導出と次の一手に種類を使っては SHALL NOT。

###### Scenario: 起票の後で種類を変える

- **WHEN** `ai-board card category <id> refactor` を実行する
- **THEN** カードの種類は `refactor` になり、`## レビュー` とステージは変わらない

###### Scenario: 種類を外す

- **WHEN** `ai-board card category <id> --clear` を実行する
- **THEN** カードの種類は null になる

###### Scenario: seed から起票する

- **WHEN** seed のファイルの frontmatter に `category: board` があり、`ai-board card seed --from <dir>` で起票する
- **THEN** 起票したカードの種類は `board` になる

##### Requirement: 種類をボードに出す

システムは `ai-board status --json` の `cards[]` と `ideas[]` のカードの行に `category` を出さなければならない (MUST)。
ボードのページはアイデアに種類のラベル（ボード改修 / ハーネス整備 / リファクタリング）を出し、アイデアの並び順は変えては SHALL NOT。

###### Scenario: 種類の付いたアイデア

- **WHEN** 種類が `harness` のアイデアカードがあり、`status --json` を読む
- **THEN** `ideas[]` のそのカードの行に `"category": "harness"` が出る

###### Scenario: 種類の無いアイデア

- **WHEN** 種類の無いアイデアカードがある
- **THEN** `ideas[]` のそのカードの行は `"category": null` になり、ボードのページではラベルを出さない

## 設計

### Decisions

- **項目の名前は `kind` ではなく `category` にする。** コードの中で `kind` は、アイデアの行の区別（`IdeaRow.kind` の `card` / `divider`）や判断の種別（`entry.name.kind`）に使っていて、同じ名前で別の意味を持たせると読み違える
- **値は英字の 3 つ（`board` / `harness` / `refactor`）を `src/cards/models/category.ts` の定数（`CARD_CATEGORIES`）に持ち、Zod の `z.enum` で検証する。** 日本語のラベル（ボード改修 / ハーネス整備 / リファクタリング）は同じファイルの関数 `categoryLabel` で作り、ボードのページは `render.mjs` からこの関数を使う（ステージの名前と同じ扱い）
- **`card.md` の frontmatter に `category` を書く。** `parseCardFile` / `serializeCardFile`（置き場所の形）と `parseCard` / `serializeCard`（`card show` の形）の両方に足す。null のときも `category: null` を書き、ほかの項目（`branch`・`pr`）と揃える
- **書く口は usecase を 1 つ足す（`setCategory`）。** `CardCliDependencies.writes` に足し、`transact-card-write` の中で検査から書き込みまでを行う。起票（`create`）は入力に `category` を足す。人の判断の口（`appendReviewCommand` / `updateCardMetaCommand`）は CLI に渡さないまま保つ
- **`card category <id> <値>` / `card category <id> --clear`。** `card branch` と同じ形にする。値の誤りは「--category には board / harness / refactor のどれかを指定してください」で拒む（起票も同じ文言）
- **seed は `category` を読み、export は書く。** seed のファイルに `category` が無ければ null。一覧の外の値なら、ほかの読めない seed と同じく 1 枚も作らない
- **`status --json` の `ideas[]` のカードの行を `{ id, title, category }` にする。** `cards[]` は `Card` から作るので、`Card` に足せば出る
- **ボードのページは、アイデアのタイトルの上に小さなラベルを出す。** 色は種類ごとに 3 色を `:root` の色の印で決め、暗い画面の色も足す。ラベルの無いカードは今の見た目のまま
- **seed は、この変更を入れた `card export` で今の置き場所から書き出して作り直す。** 節 1 を入れた CLI で `card export --to <スクラッチパッド>` を走らせ（読むだけで置き場所には書かない）、出たファイルで `.ai-board/seed/*.md` を置き換える。今のアイデアに無いファイル（マージ済みの `board-view-idea-cards`）は消す。各ファイルの frontmatter に種類を書き、`order.txt` は今のアイデアの列の順に並べ直す
- **seed に書く種類は、会話で出した分け方のとおりにする。** ボード改修 = `board-view-idea-link`・`board-view-wait-accent`・`board-view-loop-refresh`・`board-view-title-link`・`board-view-relative-time`・`board-events`・`decision-notify`・`retro-decisions`・`status-stage-counts`・`web-readonly-viewer`、ハーネス整備 = `restore-ci`・`new-review`、リファクタリング = `refactor-cli-usecase-entry`

### 仮定

- **置き場所の形の版（`STORE_VERSION = 3`）は上げない。** 上げると、まだ更新していない端末の CLI がカードを 1 枚も読めなくなる。上げなければ古い CLI も読める（`category` を知らないので無視する）。ただし古い CLI がカードを書き直す（本文の差し替え・ブランチの紐付け）と、`serializeCardFile` が知っている項目だけを書くので `category` が消える。消えても `card category` で付け直せ、判断の記録は失われない。このリポジトリのボードを書くのは手元の CLI がほとんどなので、消える見込みは小さいとみる（人に判断してほしいこと）
- 種類はアイデアだけでなく、着手済みのカードにも付けられる（項目はカードのもので、列で分けると書く口が増える）。ボードのページでラベルを出すのはアイデアだけにする（判断待ち・AI 作業中の箱は理由と列で埋まっていて、見分ける要りようが薄い）
- 一覧は 3 つに固定する。`config.yaml` で増やせるようにはしない（人と決めた 3 つを揃えるのが目的で、ボードごとに一覧が違うと seed や export でカードを移したときに読めなくなる）
- 既にあるカードの種類は、置き場所には書かず seed に書く。実装の手の中で本物の置き場所に書かない（`rules.md` の「動かして確かめるとき」）。人がマージの後に seed から入れ直す（plan 差し戻し、2026-11-29）
- `store seed` は既にある ID を飛ばすので、入れ直すには置き場所のアイデアカードを先に外す必要がある。外し方（置き場所を始め直す・中止する など）は人が決めて行い、この計画では手順も道具も作らない
- seed の `order.txt` はアイデアの区切り線を書けない（ID の並びだけ）。区切り線は入れ直した後に人が `ai-board decide move-divider` で置き直す。今の位置は `board-events` と `decision-notify` の間である
- seed のタイトルと本文は、今の置き場所のものをそのまま書き出す。タイトルの頭の「リファクタリング:」（`refactor-cli-usecase-entry`）も変えない（種類を付けたので外してよいが、本文を書き換えるのは範囲の外）
- seed に入れるのは着手していないアイデアだけにする（`card export` の既定）。着手済み・マージ済み・中止のカードは入れない

### 退けた代案

- **タイトルの頭に種類を書く（「ハーネス: …」）** — コードは要らないが、表記が揃わず、ページで色を分けられない。タイトルの「ユーザは、…」の形も崩れる
- **複数の種類を付けられる `tags`** — 1 枚が 2 つにまたがると、人と決めた「誰のための変更か」の 1 本の軸が崩れる。表記も揺れやすい
- **種類の一覧を `config.yaml` に持つ** — `### 仮定` のとおり、ボードごとに一覧が違うと移したカードが読めなくなる
- **種類ごとにアイデアをまとめて並べる / 絞り込む** — 並び順は人が決める rank で、種類で並べ替えると人の並びが見えなくなる。絞り込みはページに状態を持たせることになり、ページは何も読み書きしない決まり（ADR 0019）から外れる（人に判断してほしいこと）
- **形の版を上げて、古い CLI に `category` を消させない** — 古い CLI がカードを読めなくなる方が、種類が消えるより困る（人に判断してほしいこと）

### Risks / Trade-offs

- 古い CLI がカードを書き直すと `category` が消える（`### 仮定`）。消えたことに気付く手立ては、ボードのページでラベルが消えることだけである
- `card.md` に項目が 1 つ増えるので、既にあるカードは次に書き直したときに `category: null` の行が足される（差分が出るだけで中身は変わらない）

### Non-Goals

- 置き場所にある今のカードへの種類の書き込み（seed に書き、人がマージの後に入れ直す）
- 置き場所のアイデアカードを外して入れ直す手順と道具（人が行う）
- 種類で並べ替える・絞り込む・数える（人に判断してほしいこと）
- `ai-board status` の人向けの出力（端末の数行）に種類を出すこと（行が長くなる。要るなら別のカードで）
- 人の判断の口（`ai-board decide`）から種類を書くこと

## 動作確認の手順

1. `npm run build` の後、試しの置き場所（`AI_BOARD_STORE`）で `node dist/cli.js store init` → `node dist/cli.js card create --title 試し --id t1 --category harness < /dev/null` を実行し、`node dist/cli.js card show t1` の frontmatter に `category: harness` が出ることを見る
2. 同じ試しの置き場所で `node dist/cli.js card create --title 試し2 --id t2 --category docs < /dev/null` を実行し、`--category には board / harness / refactor のどれかを指定してください` で拒まれ、`card list` に `t2` が無いことを見る
3. 同じ試しの置き場所で `node dist/cli.js card category t1 refactor` の後に `node dist/cli.js status --json --only ideas` を実行し、`t1` の行が `"category": "refactor"` であることを見る。`card category t1 --clear` の後は `"category": null` になることを見る
4. 同じ試しの置き場所で `status --json --active` を `.claude/skills/board-view/render.mjs` に流し、出た HTML に「リファクタリング」のラベルがあることを見る（種類を付けた状態で）
5. `node dist/cli.js card seed --from .ai-board/seed` を試しの置き場所（空から始めたもの）で実行し、13 枚が `order.txt` の順に起票され、`status --json --only ideas` の各行に seed に書いた種類が出ることを見る
6. 種類の無い既存のカードの `card.md`（`category` の行が無いもの）を試しの置き場所に置き、`card show` で読めて `category` が null になることを見る（単体テストでも確かめる）
7. （人が見る）ボードのページをブラウザで開き、ラベルの色と、明るい / 暗い画面での読みやすさを見る

## タスク

### 1. カードに種類を持たせ、`ai-board card` から書けるようにする

- [x] `src/cards/models/category.ts` に `CARD_CATEGORIES`・`CardCategory`・`isCardCategory`・`categoryLabel` を作り、`card.schema.ts` の frontmatter に `category`（null を許す）を足す。`Card` の型に `category` を足す
- [x] `card-files.ts` の `parseCardFile` / `serializeCardFile` と、`card-markdown.ts` の `parseCard` / `serializeCard` に `category` を足す。`category` の行が無い `card.md` を null として読むテストを足す
- [x] 起票の usecase に `category` を足し、種類を書く usecase（`setCategory`）を足して `CardCliDependencies.writes` に渡す（`composition.ts` で組む）。人の判断の口は渡さないまま保つ
- [x] `card-cli.ts` に `create --category` と `category <id> <値> | --clear` を足し、使い方の文言を直す。`seed-cards.ts` が `category` を読み、`export` が書くようにする
- [x] テストを足す: 起票で種類を付ける、一覧の外の値を拒む（何も書かない）、`card category` で変える / 外す（`## レビュー` が変わらない）、seed / export の往復、エラーの presenters の網羅
- [x] 仕様の差分を `docs/specs/card-category/spec.md` に写す（`# card-category Specification` / `## Purpose` / `## Requirements` の形で作る）

### 2. ボードに種類を出す

- [x] `status-report.ts` の `IdeaListRow` のカードの行に `category` を足し、`get-status.query.ts` で埋める。`status-cli.test.ts` に `ideas[]` と `cards[]` の `category` のテストを足す
- [x] `render.mjs` の `buildPageData` がアイデアの行に種類のラベル（`categoryLabel`）を持たせ、`template.html` がタイトルの上にラベルを出す。色の印を `:root` と暗い画面に足す。`render.mjs` のテストを足す（ラベルの有る行・無い行）
- [x] `CLAUDE.md` のコマンド一覧（`card create --category`・`card category`）と `docs/reference.md` のカードの項目の説明に種類を足す

### 3. seed を今のアイデアに入れ直し、種類を書く

- [x] 節 1 を入れた CLI で `card export --to <スクラッチパッド>` を走らせ、出たファイルで `.ai-board/seed/*.md` を置き換える。今のアイデアに無い `board-view-idea-cards.md` は消す
- [x] 各 seed のファイルの frontmatter に、`### Decisions` の分け方のとおり `category` を書く
- [x] `order.txt` を今のアイデアの列の順（区切り線を除く）に並べ直し、見出しのコメントを種類ごとではなく今の並びに合わせて直す
- [x] `README.md`・`docs/handbook.md` の seed の枚数（11 枚 → 13 枚）と先頭の並びの説明を直し、seed の frontmatter に `category` を書けることを足す
- [x] 試しの置き場所で `card seed --from .ai-board/seed` を走らせ、13 枚が読めて種類が付くことを確かめる（`store seed` の検査で 1 枚も読めないファイルが無いこと）

## 探索メモとの対応

- 探索メモなし
- 人と決めた（2026-11-29）: 種類は「誰のための変更か」で分ける 3 つ（ボード改修 / ハーネス整備 / リファクタリング）にする。ボードのページ / 機能 / 通知 には分けない。ループとハーネスも分けない → `## 提案` の Why、`### Decisions` の値の一覧
- カードの論点「古い CLI との互換」 → `### 仮定` の 1 つめ、`## 人に判断してほしいこと`
- カードの論点「既にあるカードへの付け方」 → `### Decisions` の seed の 2 項目、`### 仮定`、節 3
- plan 差し戻し（2026-11-29）: 「シードを現時点ので，分類できるように。マージ後にseedからもう一度入れ直します」 → `## 提案` の What Changes、`### Decisions` の seed の 2 項目、`### 仮定`、`### Non-Goals`、`## 動作確認の手順` の 5、節 3
- カードの論点「種類を変える口」 → `### Decisions` の `card category`
- カードの論点「タイトルの頭の『リファクタリング:』」 → `### 仮定` の最後
- カードの論点「ページでの見せ方」 → `### Decisions` の最後、`### 退けた代案`、`## 人に判断してほしいこと`
- カードのアイデア「frontmatter に `kind` を足す」 → `### Decisions` の 1 つめ（名前を `category` にした）

## 人に判断してほしいこと

- **置き場所の形の版を上げるか。** 上げないと、古い CLI がカードを書き直したときに種類が消えうる。上げると、古い CLI はカードを読めなくなる。既定: 上げない（消えても `card category` で付け直せる）
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）
  - → 回答（2026-11-29、チャット）: 2ははんをあげる（PR のレビューの後。版 3 の置き場所は `ai-board store upgrade` を足して上げる、もチャットで選んだ）
- **既にあるカードへの種類の付け方。** 既定: このカードでは付けない。マージの後に人が頼めば、AI が会話で出した案（ボード改修 = `board-view-*` 7 枚・`status-stage-counts`・`web-readonly-viewer`・`decision-notify`・`board-events`・`retro-decisions`、ハーネス整備 = `new-review`・`restore-ci`、リファクタリング = `refactor-cli-usecase-entry`）のとおりに `card category` で付ける
  - → 回答（2026-11-29、plan 差し戻し）: シードを現時点ので，分類できるように。マージ後にseedからもう一度入れ直します
- **seed の区切り線。** `order.txt` は区切り線を書けないので、入れ直した後の区切り線は今の位置（`board-events` と `decision-notify` の間）にならない。既定: 書けるようにはせず、入れ直した後に人が `decide move-divider` で `board-events` と `decision-notify` の間へ置き直す
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）
- **ページでの見せ方。** 既定: アイデアにラベルを出すだけにし、種類で並べ替え・絞り込み・数えることはしない
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）
- **項目の名前。** カードの本文では `kind` と書いたが、コードの中の `kind`（アイデアの行の区別・判断の種別）と紛れるので `category` にする。既定: `category`
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）

既定と違う答えは plan 差し戻しの理由で返してください（plan 承認は、回答の無い項目をすべて既定のまま進めると読みます）。

## 締め

2026-11-29。動作確認の結果と判断してほしいことは PR #126 の本文にある。
