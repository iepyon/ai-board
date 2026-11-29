# seed の order.txt に区切り線を書き、store seed がその位置にアイデアの区切り線を置く

## 提案

### Why

ユーザが、初めのセットアップ（`store init` → `store seed`）から「次にやる」と「あとで考える」を分けて始めたいと頼んだ（2026-11-29）。
今は `store init` が区切り線を書かず、`order.txt` は ID の並びしか書けないので、入れ直すたびに人が `decide move-divider` で置き直している。
研修で fork したときも、最初のボードではすべてのアイデアが「次にやる」に並ぶ。

### What Changes

- seed の `order.txt` に、区切り線の印の行 `---` を 1 つまで書けるようにする。印の行は ID として読まない
- `ai-board store seed` は、起票を終えた後、置き場所の区切り線がまだ一度も置かれていなければ（`order.yaml` の `divider` が null）、印の直前と直後のカードの間へ区切り線を置く
- 区切り線が既に置かれている置き場所では動かさない（人が置き直した位置を上書きしない）。印が無い `order.txt` では今までどおり区切り線を置かない
- 印が 2 つ以上ある `order.txt` は、ほかの読めない seed と同じく 1 枚も起票しない
- AI も使う `ai-board card seed --from` は印の行を読み飛ばすだけで、区切り線を動かさない（区切り線は人の判断で、AI のカードの口からは書かない）
- 同梱の `.ai-board/seed/order.txt` に、今の位置（`board-events` と `decision-notify` の間）の印を書く

### Impact

- コード: `src/cards/cli/seed-cards.ts`（`order.txt` の読み方）・`src/cards/cli/store-cli.ts`（`seed` の後に区切り線を置く）・`src/cards/composition.ts`（`store` の口に区切り線を置く口を足す）・`src/cli-main.ts`（組み立て）と、そのテスト
- seed: `.ai-board/seed/order.txt`
- ドキュメント: `README.md`・`docs/handbook.md`（初めのボードの見え方）、`docs/reference.md`（`order.txt` の書き方）、`docs/specs/board-store/spec.md`
- 置き場所の形（版 4）は変えない。区切り線は今までどおり `order.yaml` の `divider` に入る。ステージの導出と次の一手は変えない

## 仕様の差分

### board-store（`docs/specs/board-store/spec.md`）

#### MODIFIED Requirements

##### Requirement: 固定の seed ファイルから起票する

システムは `main` の `.ai-board/seed/*.md`（`card seed --from` が読む形）を、`ai-board store seed` で起票の書き込みとして置き場所のブランチへ push しなければならない (MUST)。
既にある ID は飛ばし、`rank`・着手・`## レビュー` は書いては SHALL NOT。
起票は `.ai-board/seed/order.txt`（1 行 1 ID）に書いた順に、書いていない題材はその後にファイル名の順に行い、起票の時刻を前のカードより必ず後にしなければならない (MUST)（アイデアは `rank` が無ければ起票の時刻の順に並ぶので、`rank` を書かずにこの順で並べる）。
`order.txt` に題材の無い ID や同じ ID が 2 度あれば、1 枚も起票してはならない (SHALL NOT)。

`order.txt` には区切り線の印の行 `---` を 1 つまで書ける。`ai-board store seed` は起票を終えた後、置き場所の区切り線がまだ一度も置かれていなければ、印の直前と直後の題材の間へ区切り線を置かなければならない (MUST)。
区切り線が既に置かれている置き場所では動かしては SHALL NOT。印が 2 つ以上あれば、1 枚も起票してはならない (SHALL NOT)。
`ai-board card seed --from` は印の行を読み飛ばし、区切り線を動かしては SHALL NOT（区切り線は人の判断で、AI も使うカードの口からは書かない）。

###### Scenario: 空の置き場所に seed を入れる

- **WHEN** `ai-board store init` の後に `ai-board store seed` を走らせる
- **THEN** 置き場所のブランチに seed のカードの `card.md` を足すコミットが push され、`order.txt` の順にアイデアの列に並ぶ

###### Scenario: order.txt に区切り線の印がある

- **WHEN** `order.txt` が `a` / `---` / `b` の順で、空の置き場所に `ai-board store seed` を走らせる
- **THEN** アイデアの列は `a`・区切り線・`b` の順になる

###### Scenario: 区切り線が既に置かれている

- **WHEN** 人が `decide move-divider` で区切り線を置いた置き場所に、印のある `order.txt` で `ai-board store seed` を走らせる
- **THEN** 区切り線は人が置いた位置から動かない

###### Scenario: 印が 2 つある

- **WHEN** `order.txt` に `---` の行が 2 つある
- **THEN** 1 枚も起票せず、`order.txt` の問題として伝えて 0 以外で終わる

###### Scenario: AI のカードの口で入れる

- **WHEN** 印のある `order.txt` で `ai-board card seed --from <dir>` を走らせる
- **THEN** 題材は起票されるが、区切り線は動かない

## 設計

### Decisions

- **印は `---` の 1 行にする。** 前後の空白は今の読み方と同じく落とす。`#` で始まるコメントの行・空行の扱いは変えない
- **`parseSeedOrder` は、ID の並びに加えて区切り線の位置（印の直前の ID と直後の ID。端なら null）を返す。** 印が 2 つ以上なら `SEED_ORDER_FILE` の問題として返し、`readSeedCards` が今の問題と同じく 1 枚も起票させない
- **区切り線を置くのは `ai-board store seed` だけにする。** 今の `store seed` は `card seed --from` に起票を任せている（`cli-main.ts` の `runSeed`）。起票が 0 で終わった後に、`store` の口に足す `placeSeedDivider(dir)` を呼ぶ
- **`placeSeedDivider` は `composition.ts` で組み、人の判断と同じ並べ替えの usecase（`moveIdeaDividerCommand`）を書き込みの 1 操作の中で呼ぶ。** 置き場所の区切り線（`ideaDividerRepository.get()`）が null のときだけ動かし、そうでなければ何もしない。`CardCliParts.writes`（AI の口）には足さない
- **印の前後の ID は、起票の後の置き場所のアイデアの並びで決め直さない。** `order.txt` に書いた直前と直後の ID をそのまま `after` / `before` に渡す（印が先頭なら `after` が null、末尾なら `before` が null）。そのカードがアイデアでない（着手済みなど）ときは、`moveIdeaDividerCommand` の拒み方のまま、置かずに理由を 1 行出す。起票は済んでいるので終了コードは 0 のままにする
- **出力。** 置いたら「区切り線を <after> と <before> の間に置きました」、既に置かれていれば「区切り線は既に置かれているので動かしませんでした」を出す。印が無ければ何も出さない

### 仮定

- 区切り線は人の判断（CLAUDE.md の「`rank`（アイデアの区切り線も）を書かない」）だが、`store seed` は人が打つか、人がチャットで「最初のアイデアカードを入れて」と頼んで Claude が打つ、セットアップの操作である。印は `main` の `order.txt` にあり、人がレビューして入れたものなので、`store seed` が置くのは人の判断を写すことと読む。ループの手順（`board-loop`）は `store seed` を使わない
- 既に区切り線が置かれていれば動かさないので、一部だけ起票したとき（既にある ID を飛ばしたとき）も人の位置は残る。区切り線が null の置き場所は、`store init` の直後か、一度も置いていない置き場所だけである
- `card export` は区切り線の位置を書き出さない（今の `order.txt` も書き出さない。カードを移す道具なので、並びは移した先で人が決める）

### 退けた代案

- **`store init` で区切り線を置く** — `init` の時点ではカードが無いので、どの間に置くかを決められない
- **`card seed --from` でも区切り線を置く** — AI も使うカードの口で区切り線を書けるようになり、`CardCliDependencies.writes` に人の判断の口を渡さない境界が崩れる（人に判断してほしいこと）
- **区切り線が置かれていても印の位置へ動かす** — 入れ直すたびに人が置き直した位置を上書きする（人に判断してほしいこと）
- **印を `:divider`（`decide move` の書き方）にする** — `order.txt` は人が目で並びを読むファイルで、`---` の方が線として読める。`:` で始まる行は ID の誤記と紛れる
- **`card export` で `order.txt` も書き出す** — 移す道具の範囲が広がる。要るなら別のカードで（人に判断してほしいこと）

### Risks / Trade-offs

- `store seed` は `card seed` の口に起票を任せたまま、区切り線だけを別の書き込みの 1 操作で置く。起票の途中で失敗したら区切り線は置かない（起票が 0 で終わったときだけ置く）。次に `store seed` を走らせれば、続きの起票の後に置かれる
- 印の前後のカードが着手済みだと置けない（seed の直後には起きない。既にある置き場所に入れ直したときだけ）

### Non-Goals

- `card seed --from`（AI の口）で区切り線を置くこと（人に判断してほしいこと）
- 既に置かれた区切り線を印の位置へ動かすこと（人に判断してほしいこと）
- `card export` で区切り線の位置を書き出すこと（人に判断してほしいこと）
- `store init` で区切り線を置くこと

## 動作確認の手順

1. `npm run build` の後、試しの置き場所（`AI_BOARD_STORE`）で `node dist/cli.js store init` → `node dist/cli.js store seed` を実行し、「区切り線を board-events と decision-notify の間に置きました」が出て、`node dist/cli.js status --json --only ideas` で区切り線が `board-events` と `decision-notify` の間にあることを見る
2. 同じ試しの置き場所で `node dist/cli.js decide move-divider --after board-view-idea-link --before board-view-wait-accent` の後に `node dist/cli.js store seed` をもう一度実行し、「区切り線は既に置かれているので動かしませんでした」が出て、区切り線が `board-view-idea-link` の下から動かないことを見る
3. 新しい試しの置き場所で `store init` の後に `node dist/cli.js card seed --from .ai-board/seed` を実行し、13 枚が起票され、区切り線が列の末尾のまま（置かれていない）ことを見る
4. `order.txt` に `---` を 2 行書いた一時の seed のディレクトリで `node dist/cli.js store seed --from <dir>` を実行し、order.txt の問題が出て 1 枚も起票されないことを見る

## タスク

### 1. order.txt の区切り線の印を読み、store seed が区切り線を置く

- [x] `seed-cards.ts` の `parseSeedOrder` が `---` の行を区切り線の印として読み、ID の並びと区切り線の位置（直前と直後の ID）を返す。印が 2 つ以上なら `readSeedCards` が `SEED_ORDER_FILE` の問題として返す。`card seed` は印を読み飛ばす
- [x] `composition.ts` の `store` の口に `placeSeedDivider(dir)` を足す（置き場所の区切り線が null のときだけ、`moveIdeaDividerCommand` で印の位置へ動かす）。`CardCliParts.writes` には足さない
- [x] `store-cli.ts` の `seed` が、起票が 0 で終わった後に `placeSeedDivider` を呼び、置いた / 動かさなかった / 置けなかった理由を 1 行出す。`cli-main.ts` で組む
- [x] テストを足す: 印の読み方（先頭・途中・末尾・無し・2 つ）、空の置き場所で印の位置に置く、既に置かれていれば動かさない、`card seed` は動かさない、印の前後が着手済みなら置かずに理由を出す
- [x] 仕様の差分を `docs/specs/board-store/spec.md` に写す

### 2. 同梱の seed とドキュメントを直す

- [x] `.ai-board/seed/order.txt` の `board-events` と `decision-notify` の間に `---` を書き、区切り線の置き直しを書いたコメントを直す
- [x] `README.md`・`docs/handbook.md` の初めのボードの見え方（区切り線の位置）と、`docs/reference.md` の `order.txt` の書き方を直す

## 探索メモとの対応

- 探索メモなし
- カードの論点「書き込み境界」 → `### Decisions` の「区切り線を置くのは `ai-board store seed` だけ」、`### 仮定` の 1 つめ、`## 人に判断してほしいこと`
- カードの論点「既にカードがある置き場所」 → `### Decisions`（区切り線が null のときだけ動かす）、`### 仮定` の 2 つめ
- カードの論点「`card export`」 → `### 仮定` の 3 つめ、`### Non-Goals`、`## 人に判断してほしいこと`
- カードの論点「印の書き方」 → `### Decisions` の 1 つめ、`### 退けた代案`

## 人に判断してほしいこと

- **区切り線を置く口。** 既定: 人の操作である `store seed` だけが置き、AI も使う `card seed --from` は印を読み飛ばすだけにする
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）
- **既に区切り線がある置き場所。** 既定: 動かさない（人が置き直した位置を残す）。入れ直すたびに印の位置へ戻したいなら、動かす方へ変える
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）
- **`card export` での書き出し。** 既定: 区切り線の位置（`order.txt`）は書き出さない
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）
- **印の書き方。** 既定: `---`
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）

既定と違う答えは plan 差し戻しの理由で返してください（plan 承認は、回答の無い項目をすべて既定のまま進めると読みます）。

## 締め

2026-11-29。動作確認の結果と判断してほしいことは PR #127 の本文にある。
