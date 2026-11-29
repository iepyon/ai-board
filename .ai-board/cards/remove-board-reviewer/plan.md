# ループの AI レビュー（board-reviewer）を外し、タスクを倒しきったらそのまま締めへ進む

## 提案

### Why

ユーザが、ループの実装の段にある AI レビュー（`board-reviewer` のサブエージェント）を外したいと頼んだ（2026-11-29）。
新しいレビューの仕組みは別のカード `new-review` で入れ直す。このカードでは今の AI レビューを外し、実装の段を「タスクを倒す → 締め」の 2 つにする。

### What Changes

- `.claude/agents/board-reviewer.md` を削除する
- 実装の段（`ImplStep`）から `review` を外す。タスクを全部倒したら、`## AI レビュー` 節があるかを見ずに `close`（締めの段）になる
- ループの 1 手の記録の段から `review` を外す。`ai-board loop start --step review` は拒むが、手元に残る過去の `review` の記録は読める（廃止した手 `revise-impl` / `ready` と同じ扱い）
- `implement` の手は、タスクを倒しきったら同じ手のまま締めの段へ進む。PR の本文から「見送った AI レビューの指摘」の節を外す
- `board-loop` のスキル・手順書、`board-decide` のスキル、CLAUDE.md、ADR、`docs/reference.md`、仕様から `board-reviewer` と AI レビューの段の記述を外す

### Impact

- コード: `src/board/services/impl-step.ts`・`src/board/models/loop-step.ts`・`src/board/repositories/loop-history.repository.ts`・`src/board/services/next-action.ts`（docstring）・`src/board/cli/loop-cli.ts`（使い方の文言は `LOOP_IMPL_STEPS` から作られるので値だけで変わる）と、そのテスト
- 手順書: `.claude/agents/board-reviewer.md`（削除）、`.claude/skills/board-loop/`（`SKILL.md`・`rules.md`・`implement.md`・`plan.md`・`fix-pr.md`）、`.claude/skills/board-decide/SKILL.md`
- ドキュメント: `CLAUDE.md`、`docs/reference.md`、`docs/adr/`（0005・0007・0011・0014・README）、`docs/specs/`（`board-stages`・`card-review-authority`・`loop-activity`）
- `ai-board status --json` の `next.step` が `review` を返さなくなる。ステージの導出は変わらない（段はステージではない）

## 仕様の差分

### board-stages（`docs/specs/board-stages/spec.md`）

#### MODIFIED Requirements

##### Requirement: 実装中はタスクの進捗で分かれない

システムは plan ゲートが通過済みのとき `impling` を返さなければならない (MUST)。

タスクの進捗を独立したステージとして扱っては SHALL NOT。人が次に見るのは PR であってタスクの消化状況ではないためである。
進捗はカード上の表示としてのみ示す。計画のどの節にあるチェックボックスも、タスクとして進捗に数える。

###### Scenario: タスクに未完がある

- **WHEN** 計画が承認済みで、タスクが 10 件中 3 件完了である
- **THEN** ステージは `impling` になる

###### Scenario: タスクを全部倒した

- **WHEN** 計画が承認済みで、タスクが 10 件中 10 件完了し、PR はまだ無い
- **THEN** ステージは `impling` のままである

###### Scenario: タスクがまだ無い

- **WHEN** 計画が承認済みで、タスクが 0 件である
- **THEN** ステージは `impling` になる

##### Requirement: PR 中とマージ済みは PR と main の計画で決まる

（見出しの名前は今の仕様のまま。本文の最後の 1 文だけを次に変え、Scenario は変えない）

AI は実装を終えたら、動かした証拠を PR の本文に書き、計画の末尾に `## 締め` の節を足して PR を Ready にする。

### card-review-authority（`docs/specs/card-review-authority/spec.md`）

#### MODIFIED Requirements

##### Requirement: 書ける主体の分離

（本文の 4 行目の括弧書きだけを次に変え、ほかの本文と Scenario は変えない。Scenario「AI は締めの段で動かした結果を承認として書かない」の WHEN は「AI エージェントが実装を終え、動かした結果を PR の本文に書いて PR を Ready にする」に変える）

人の判断の CLI は誰が呼んでも書けるので、この区別は手順書の決まり（`board-decide` だけが、人が頼んだときに使う。ループの周は使わない）で守る。

### loop-activity（`docs/specs/loop-activity/spec.md`）

#### MODIFIED Requirements

##### Requirement: ループの 1 手ごとの記録を残す

（本文の 1 行目の作業者の括弧書きを次に変え、ほかの本文と Scenario は変えない）

どの作業者（手をサブエージェントに切り分けたときの、その名前。本筋のセッションが自分で進めた手は無し）で進め、

#### ADDED Requirements

##### Requirement: 廃止した段の記録も読める

システムは 廃止した段（`review`。AI レビューの段）の記録を、開始では拒み、手元に残る過去の記録としては読まなければならない (MUST)。

###### Scenario: 廃止した段で始めようとする

- **WHEN** ループが `ai-board loop start --action implement --step review` で 1 手を始めようとする
- **THEN** 開始は拒まれ、記録は増えない

###### Scenario: 過去のレビューの段の記録を読む

- **WHEN** 手元の記録に、段が `review` の終わった記録が残っている
- **THEN** その記録は読み飛ばされずに、カードの「ループの手」の一覧に出る

## 設計

### Decisions

- **段は `task` / `close` の 2 つにする。** `resolveImplStep` は、締め済み（`## 締め` の節がある）なら `close`、未チェックのタスクがあれば `task`、それ以外（全部倒れている、タスクが 0 件）なら `close` を返す。`AI_REVIEW_HEADING` と `hasAiReviewSection` を消す
- **ループの記録の段は `LOOP_IMPL_STEPS = ['task', 'close']` と `LOOP_PAST_IMPL_STEPS = ['review']` に分ける。** 手の `LOOP_CURRENT_ACTIONS` / `LOOP_PAST_ACTIONS` と同じ形にし、読むときの Zod は両方を、`loop start` の検査（`isLoopImplStep`）と次の一手との突き合わせ（`Same<LoopImplStep, ImplStep>`）は今の段だけを使う
- **`ai-board loop` の `--agent` と結果の `failed` / `unknown` は残す。** 記録の形を変えずに済み、`new-review` でサブエージェントを立てるときにそのまま使える。docstring と使い方の文言から `board-reviewer` の名前だけを外し、「手をサブエージェントに切り分けたとき」と書く
- **`implement.md` の段の表は 3 行にする。** 締め済み（`ai-board pr ready` だけをやり直す）/ タスクを倒す段（倒しきったら同じ手のまま締めへ）/ 締めの段。`## AI レビュー` 節を見る行と「レビューの段なら止まる」の行を消す
- **締めの段の PR の本文は「動作確認の結果 → 判断してほしいこと」の 2 節にする。** 判断してほしいことは、実装の中で人に決めてほしくなったこと（計画の `## 人に判断してほしいこと` で回答の行がまだ無い項目を含む）を書き、無ければ節を書かない。GitHub が未設定のボードの `## 締め` の下の `### 見送った AI レビューの指摘` も外す
- **ADR 0011 を今の形に書き直す。** 題を「ループは本筋のセッションが次の一手を自分で進める」にし、AI レビューを切り分けていた決定を消して、外した理由（ユーザの依頼、新しいレビューは `new-review` で入れ直す）と、捨てた代案に「`board-reviewer` に切り分けて AI レビューを 1 回する（前の形）」を足す。README の表の題も直す
- **ほかの ADR（0005・0007・0014）と仕様・参照・手順書は、`board-reviewer` と AI レビューの段に触れたところだけを今の形に直す。** 判断そのものは変えない
- **`rules.md` の節「タスクの数え方と `## AI レビュー` 節」は「タスクの数え方と節」に改め、見出しを指す側（`implement.md`・`plan.md`）も直す。** 「指摘の分け方」の節は `fix-pr.md` が「直す / 見送る」を使うので残し、`board-reviewer` の記述だけを外す

### 仮定

- 進行中で `## AI レビュー` 節を待っているカードは無い（2026-11-29 の `status` で、着手済みはこのカードだけ）。そのため移行の手当ては作らない
- 既にある計画の `## AI レビュー` 節の `- [ ]` は、外した後も普通のタスクとして数える（`TASK_PATTERN` はどの節のチェックボックスも数える。`rules.md` の数え方のまま）
- マージ済みのカードの計画（`.ai-board/cards/*/plan.md`・`.ai-board/plans/archive/`）にある `board-reviewer` や `## AI レビュー` の記述は、当時の記録なので直さない
- `/code-review` を締めの段で代わりにかけることはしない。新しいレビューは `new-review` で決める（カード `new-review` の論点）

### 退けた代案

- **`review` の段を残し、`board-reviewer` だけを消す** — 段だけ残るとループが立てるものの無い段で止まる。新しいレビューの形は `new-review` で決めるので、そこで段を足し直す
- **`## AI レビュー` 節を見る判定を残し、節が無ければ締めの段で自分でレビューする** — このカードの目的（AI レビューを外す）から外れ、新しいレビューの形を先取りする（人に判断してほしいこと）
- **`ai-board loop` の `--agent` と `failed` も消す** — 記録の形が変わり、`new-review` で戻すことになりうる。残しても害が無い（人に判断してほしいこと）
- **過去の `review` の記録を読み飛ばす** — 手の `revise-impl` / `ready` を読めるようにしている扱いと食い違い、カードの「ループの手」の一覧から過去の手が消える

### Risks / Trade-offs

- `new-review` が入るまでは、PR中 での人のレビューだけが差分を見る。AI が書いた差分を別の文脈で確かめる段が無くなる
- 書き直す手順書と ADR が多い。参照の取りこぼし（`board-reviewer` や `レビューの段` の残り）は、締めの段で `git grep` で確かめる

### Non-Goals

- 新しいレビューの仕組みを入れること（`new-review` で行う）（人に判断してほしいこと）
- マージ済みのカードの計画の書き直し
- ステージの導出・止まり・次の一手の選び方の変更（段の値が減るだけ）

## 動作確認の手順

1. `npm run build` の後、試しの置き場所（`AI_BOARD_STORE`）で実装中のカードを作り、計画のタスクを全部 `[x]` にして（`## AI レビュー` 節なし）`node dist/cli.js status --json --only next` を実行し、`next.step` が `close` であることを見る
2. 同じ試しの置き場所で `node dist/cli.js loop start --loop t --card <id> --action implement --step review` を実行し、`--step には task / close のどれかを指定してください` で拒まれることを見る
3. 試しの置き場所の `.local/` の記録に段が `review` の終わった記録を置き、`node dist/cli.js card show <id>` か `status --json` でその記録が読まれることを見る（読み飛ばされない）
4. `git grep -n -e board-reviewer -e "レビューの段" -- ':!.ai-board' ':!docs/adr/0011*'` を実行し、残りが無い（ADR 0011 の捨てた代案の記述だけ）ことを見る
5. （人が見る）次に着手したカードで、ループがタスクを倒しきった手のまま締めの段へ進み、PR を Ready にすることを見る

## タスク

### 1. 段から `review` を外す（コード）

- [x] `src/board/services/impl-step.ts` の `ImplStep` を `'task' | 'close'` にし、`resolveImplStep` から `## AI レビュー` 節の判定を外す（docstring の表も直す）
- [x] `src/board/models/loop-step.ts` に `LOOP_PAST_IMPL_STEPS = ['review']` を足し、`LOOP_IMPL_STEPS` を `['task', 'close']` にする。`LoopStep.step` の型は過去の段も含め、`isLoopImplStep` は今の段だけを通す。`agent` / `failed` / `unknown` の docstring から `board-reviewer` を外す
- [x] `src/board/repositories/loop-history.repository.ts` の Zod を今と過去の段の両方にし、`Same<LoopImplStep, ImplStep>` の突き合わせを今の段で保つ
- [x] `src/board/services/next-action.ts`・`src/board/cli/decide-cli.ts`・`src/board/usecases/commands/decide.command.ts`・`src/board/services/stage-resolver.ts`・`src/board/models/plan-task.ts` の docstring とコメントから AI レビューの段と `board-reviewer` を外す
- [x] テストを直す・足す: `impl-step.test.ts`（全部倒れたら `## AI レビュー` 節の有無によらず `close`）、ループの記録のテスト（`--step review` を拒む、過去の `review` の記録を読む）、`status-cli.test.ts`・`plan-task.test.ts`・`stage-resolver.test.ts` の該当箇所
- [x] 仕様の差分を `docs/specs/board-stages/spec.md`・`docs/specs/card-review-authority/spec.md`・`docs/specs/loop-activity/spec.md` に写す

### 2. 手順書とドキュメントから AI レビューの段を外す

- [x] `.claude/agents/board-reviewer.md` を削除する
- [x] `.claude/skills/board-loop/SKILL.md` から レビューの段（表の行・3.3・ハードルール・`--agent` の説明）を外す
- [x] `.claude/skills/board-loop/rules.md` の呼び名・段・「書いた者が審査しない」・節の見出し・「指摘の分け方」・ハードルールから `board-reviewer` を外す
- [x] `.claude/skills/board-loop/implement.md` の段の表を 3 行にし、倒しきったら締めへ進む形に直す。締めの段の PR の本文と未設定のボードの `## 締め` から見送った AI レビューの指摘を外し、手の終わりの AI レビューの書き方とハードルールを直す
- [x] `.claude/skills/board-loop/plan.md`・`fix-pr.md`・`.claude/skills/board-decide/SKILL.md` から `board-reviewer` と `## AI レビュー` 節の記述を外す
- [x] `CLAUDE.md` の「読む場所」と書き込み境界の `board-reviewer` の記述を直す
- [x] `docs/reference.md` の段の表と AI レビューの記述を直す
- [x] ADR 0011 を今の形に書き直し（`adr` のスキルに従う）、0005・0007・0014 の該当箇所と `docs/adr/README.md` の表を直す

## 探索メモとの対応

- 探索メモなし
- 人と決めた（2026-11-29）: 新しいレビューは別のカード `new-review` で入れる。このカードは外すだけにする → `## 提案` の Why、`### Non-Goals`

## 人に判断してほしいこと

- **外した後のレビュー。** `new-review` が入るまで、AI による差分のレビューは無く、PR中 の人のレビューだけになる。既定: このカードでは代わりのレビュー（締めの段の `/code-review` など）を入れない
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）
- **`ai-board loop` の `--agent` と結果の `failed`。** 既定: 記録の形を変えないよう残し、`board-reviewer` の名前だけを docstring と文言から外す（`new-review` でそのまま使える）
  - → 回答（2026-11-29、plan 承認）: 理由なしで承認（既定のまま進む）

既定と違う答えは plan 差し戻しの理由で返してください（plan 承認は、回答の無い項目をすべて既定のまま進めると読みます）。

## AI レビュー

### 見送った指摘

- 計画の `## 動作確認の手順` の 4（`git grep -n -e board-reviewer -e "レビューの段" -- ':!.ai-board' ':!docs/adr/0011*'` の残りが無いこと）は、意図して残した経緯の記述にも当たる（`.claude/skills/board-loop/SKILL.md:10`・`.claude/skills/board-loop/implement.md:7`・`docs/adr/0014-loop-step-record.md:17`・`src/board/models/loop-step.ts:40`・`docs/specs/loop-activity/spec.md:76`）。どれも「外した」ことと過去の記録を読む理由を説明するもので、振る舞いの残りではないので見送る。締めの段の表では、これらの行が残るのを期待どおりとして読む

## 締め

2026-11-29。動作確認の結果は PR #125 の本文にある。
