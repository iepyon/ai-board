# ボードのループの共通の決まり

`board-loop` の手（`plan.md` / `implement.md` / `fix-pr.md`）を進める前に読む。手順書はこのファイルの節を見出しの名前で指すので、見出しを変えたら参照する側も直す。
プロジェクト全体のハードルールは `CLAUDE.md` にあり、ここには loop に固有のものだけを書く。

- **本筋のセッション:** `/board-loop` を動かしたセッション。次の手を選び、手を自分で進め、1 手の記録を書く
- **手:** 1 周で進める仕事。`status --json` の `next.action`
- **段:** `implement` の中の区切り（`next.step` の `task` / `close`）
- **周:** ボードを 1 回読んで、手を高々 1 つ進めるまで

## カードの読み書き

カードは `node "$MAIN/dist/cli.js" card ... --root "$MAIN"`、PR は同じく `pr ...` で読み書きする（手順書では `ai-board card` / `ai-board pr` と書く）。
置き場所のファイルを直接書き換えない。`gh pr` は使わない（クラウドのセッションでは GraphQL が通らない）。

## ワークツリーに入る

作業はカードのブランチのワークツリー（`WT="$MAIN/.claude/worktrees/<id>"`、`git worktree list` で見つけたものならそのパス）で行い、`$MAIN` では作業しない。
`ai-board card show <id>` で本文と `branch` / `pr` を読んでから入る。

- `plan` の手で `branch` が null: カード ID と同じ名前のブランチを `origin/main` から `git worktree add -b <id> "$WT" origin/main` で切る（先に fetch）。同じ名前のブランチが既にあれば止まる
- それ以外: `branch` のワークツリーを使い（無ければ `git worktree add`）、`git pull --ff-only`。`branch` が null なら止まる
- `node_modules` が無ければ `npm ci`。未コミットの変更が残っていたら、前の手が途中で止まっているので、手を付けずに止まる

Bash の作業ディレクトリは呼び出しをまたいで保たれるとは限らない。`git -C "$WT"`・`cd "$WT" && ...`・`$WT` からの絶対パスを使う（相対のままだと main に書いてしまう）。
push は必ず `git -C "$WT" push origin <branch>` の明示の形にし、その前に `ai-board store check-branch <branch>` でブランチが置き場所のファイルを変えていないことを確かめる。

## GitHub が未設定のボード

`status --json --only forge` が `{"status":"disabled","kind":null}` のボード（`config.yaml` に `github:` が無い）。`kind` が `github` で繋がらないのは未設定ではなく、ループは止まる。
このボードでは `git fetch` / `pull` / `push` と `ai-board pr` をすべて飛ばし、ブランチは手元の `main` から切って手元にだけ置く。

| 手                 | GitHub があるときに書く先                                       | 未設定のボードで代わりに書く先                                  |
| ------------------ | --------------------------------------------------------------- | --------------------------------------------------------------- |
| `plan`             | Draft の PR                                                     | コミットだけ（ボードはブランチの計画で計画レビューを立てる）    |
| `implement` の締め | PR の本文の `## 動作確認の結果`・`## 判断してほしいこと`、Ready | 計画の末尾の `## 締め` の下に同じ 2 節を `###` で書いてコミット |

締めた後のカードはブランチのマージ待ちの止まりとして `waiting` に出る。マージするのは人（`main` で `git merge --no-ff <branch>`）。

## タスクの数え方と節

数え方はボードの導出と同じで、`src/board/models/plan-task.ts`（`TASK_PATTERN`・`linesOutsideCodeBlocks`）が正本。
コードブロックの外の、`-` / `*` に続く `[ ]` / `[x]` の行をタスクと数える。どの節のものも数える。

**節**は品質ゲートとコミットの単位で、止まってよい区切り。上から最初の未チェックのタスクを含む見出しから、次の見出しの手前まで。
節の中の未チェックのタスクをすべて倒し、ゲートを通して 1 つのコミットにする。止まっても次の周が `[x]` とコミットから続ける。

## 指摘の分け方

`fix-pr` で使う。挙動についての指摘は、ソースを読んで本当に起きると確かめてから採る。

- **直す:** 誤った振る舞い、`REVIEW.md` の Important、データの破損、計画の Decisions や `CLAUDE.md` のハードルールとの食い違い、テストの無い振る舞い
- **見送る:** 好み、振る舞いを変えない整理、PR の目的の外の改善
- **人に聞く:** 直すと Non-Goals に踏み込む、直し方が複数あって振る舞いが変わる

## 直しきれないとき — 保留を書いて止まる

`revise-plan` で、差し戻された計画を自分では直しきれない（理由が読み取れない、直し方に人の判断が要る）ときだけ、計画に触らずに書いて止まる。

```bash
ai-board card hold <id> --gate plan --reason "<なぜ止まったか、人に何を決めてほしいか>"
```

品質ゲートが通らない・未コミットの変更が残る・カードやブランチが見つからない、では書かない（人がワークツリーを直す話で、判断では解けない）。

## 動かして確かめるとき

CLI を動かすときは、共有のカードを汚さないよう `AI_BOARD_STORE` で試しの置き場所を指す。指さなければ本物の置き場所へ push される。

```bash
S=<スクラッチパッドの下の作業用ディレクトリ>
git init --quiet --bare --initial-branch=main "$S/store.git"
export AI_BOARD_STORE="$S/store.git"
node "$WT/dist/cli.js" store init --root "$WT"
node "$WT/dist/cli.js" store seed --root "$WT"
```

一時ファイルは `$WT` の外に置く。自分で起動したプロセスは止めてから終える。

## ハードルール

`CLAUDE.md` のハードルールに加えて、どの手でも守る。

- `next` のカードの、その手だけを行う。ほかのカードに触らない
- 手の中で `board-decide` と `ai-board decide` を使わない（構造では止めていない。この決まりが人の判断の守り。`AI_BOARD_STORE` で試すのは構わない）
- 1 手の記録（`ai-board loop`）は `SKILL.md` の手順でだけ書く
- 品質ゲート `cd "$WT" && npm run typecheck && npm run lint && npm run format:check && npm test` を、計画だけの変更でも、コミットの前に通す
- カード ID・ブランチ名・PR 番号を推測で作らない
