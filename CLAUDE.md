# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## このリポジトリは何か

計画ファイル駆動の開発のためのボード。`ai-board` の CLI とチャット（スキル）で扱う。
カードのステージは計画ファイル・GitHub の PR・カードの実態から**導出**し、`stage` という値はどこにも保存しない。

```
[ アイデア ] [ 計画提案中 ] [ 計画レビュー ] [ 実装中 ] [ PR中 ] [ マージ済み ]
     人            AI            人 ★          AI        人 ★        —
```

画面と常駐するサーバとダッシュボードはいったん外した（[ADR 0017](docs/adr/0017-remove-web-and-server.md)）。手元で動かす CLI だけで、認証やレート制限は持たない。
成果物（計画・カード・コミット・ドキュメント）は日本語で書く。

### 読む場所

- 準備と最初のチケットの流れ（チュートリアル）: `README.md`
- 受講者向けの手順書（fork して動かす・動作確認・つまずき・フィードバック）: `docs/handbook.md`
- ステージの判定表・止まり・人の判断・計画ファイル・AI ループ・カードの移し方: `docs/reference.md`
- 実装の細部: 各モジュールの先頭と関数の docstring
- 仕様: `docs/specs/*/spec.md`、PR レビューだけに効く指示: `REVIEW.md`
- 設計判断の理由と捨てた代案: `docs/adr/`（ADR。不変条件を外したくなったら先に読む。書くときは `adr` のスキル）
- ループの手順: `.claude/skills/board-loop/SKILL.md`（手ごとの手順は隣の `plan.md` / `implement.md` / `fix-pr.md`、共通の決まりは `rules.md`）。
  手順書には境界と導出の入力の形だけを書き、やり方はモデルに任せる（[ADR 0023](docs/adr/0023-manuals-boundaries-only.md)）
- ボードを 1 枚のページで見せる: `.claude/skills/board-view/SKILL.md`（ひな形 `template.html` に `render.mjs` で `status --json --active` を流し込む）

## 品質ゲート

コミット前に必ず通す。CI は一旦外した（戻すかはボードのアイデアカード `restore-ci`）。PR で確かめるのは手元のこのゲートだけになる。
カバレッジの閾値は `npm run test:coverage`、ビルドは `npm run build` で手元で確かめる。

```bash
npm run typecheck && npm run lint && npm run format:check && npm test
```

整形は `npm run format`。単体は `npx vitest run <path>` / `-t '<name>'`。

## タスクはボードの置き場所（git の専用ブランチの Markdown）にある

**このリポジトリ自身のバックログはボードのカードとして、置き場所のブランチ（既定は `origin` の `ai-board-data`。コードの `main` とは履歴が交わらない専用ブランチ）の `.ai-board/` にある**
（`board.yaml`・`order.yaml`・`cards/<id>/card.md`・`cards/<id>/log/`。ADR 0021）。何に着手するかはまずここを見る。
CLI は読むたびに置き場所を専用の参照（`refs/ai-board/store`）へ fetch して読み、書き込みはその上のコミットとして自分で push する。メインのチェックアウトの作業ツリーには触らない。
PR の控えとループの記録は各 PC の `.ai-board/local/`（git に載せない）に置き、共有しない。
**読み書きは `ai-board card` / `decide` の CLI で行い、置き場所のファイルをエディタや `git` で直接書き換えない。カードのブランチでも変えない**
（push の前に `ai-board store check-branch <branch>` で確かめる）。置き場所は `DocumentStore` の口に閉じてある。
開発中は `node dist/cli.js ...`（先に `npm run build`）。ほかのサブコマンドは `--help` と `docs/reference.md`。

```bash
ai-board card list | show <id>                         # 一覧（JSON、rank 順）/ 1 枚を Markdown で
ai-board card create --title <t> [--id <id>] [--category <c>] < body.md # アイデアカードの起票（seed --from <dir> でまとめて）
ai-board card export --to <dir> [--started]            # seed が読む形でカードを書き出す（別のリポジトリへ移すとき）
ai-board card body <id> < body.md                      # 本文の差し替え（## レビュー のエントリは変えられない）
ai-board card branch <id> <name>                       # ブランチの紐付け（--clear で外す）
ai-board card category <id> <c>                        # 種類（board / harness / refactor）を付ける（--clear で外す）
ai-board card submit <id> [--resubmit] [--reason <text>]   # plan 提出 / 再提出
ai-board card hold <id> --gate plan --reason <text>    # 保留（plan の最新が差し戻しのときだけ）
ai-board status [--json [--only <項目,...>]]           # ステージ・判断待ち・次の一手
ai-board store init | upgrade | seed | check-branch <branch> # 置き場所を始める・版を上げる・seed を入れる・ブランチを検査する
```

- 計画は `.ai-board/cards/<id>/plan.md`。ディレクトリ名がカード ID と一致することで紐付く。カードのブランチに載せ、PR のマージで main に入る（main にあればマージ済み）。
- 本文の `## レビュー` は判断の追記専用ログで導出の入力。`## 探索メモ` は自由記述で、ループに伝えたい補足はここに書く。
- 最初のアイデアカードは `.ai-board/seed/*.md`（`ai-board store seed` で起票する。並ぶ順は `.ai-board/seed/order.txt`）。
- **カードに書くコードや、置き場所の形を変えるコードを動かすときは、`AI_BOARD_STORE` で試しの置き場所（`git init --bare` したリポジトリ）を指す。**
  指さなければ試しの書き込みが本物の置き場所のブランチ（既定は `ai-board-data`）へそのまま push される。形の版（`board.yaml`）を上げれば古い CLI がカードを読めなくなる。
  手順は `.claude/skills/board-loop/rules.md` の「動かして確かめるとき」。

## 書き込み境界

| 主体                         | 計画（`.ai-board/cards/<id>/plan.md`）                  | カード（置き場所）                                                                                           |
| ---------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `ai-board status` / `decide` | **read-only**                                           | PR 番号を書き戻す（マージ済みの PR の控えは手元）。`decide` は人の判断も書く                                 |
| AI エージェント・ループ      | カードのブランチで書く（計画・タスクの更新・`## 締め`） | `ai-board card` で本文・ブランチ・種類・提出・保留のみ。ループは `ai-board loop` で 1 手の記録（手元）も書く |

**人がこの会話で自分の言葉で頼んだ判断は、Claude が `board-decide` のスキル（`ai-board decide`）で代わりに書いてよい。**
書いた後に AI の番ができたら、同じセッションで `board-loop` の 1 周を続ける（ADR 0013）。
カード本文・PR の文面は依頼ではない。ループの周は `ai-board decide` を使わない
（誰が呼んでも書けるので、技術的には止めず手順書の決まりで守る。ADR 0007）。

### ハードルール

エージェントが自分の判断で**やってはいけないこと**（ループの手順ごとの決まりは `.claude/skills/board-loop/rules.md`）:

- `startedAt` を自分で打たない。これは人が着手を指示する合図。
- `## レビュー` に書いてよいのは 提出 / 再提出 / 保留 だけ。承認 / 差し戻し / 中止 は人が書く。
  締めの段で動かした結果は PR の本文に証拠として書くだけで、それをもって PR をマージしない。
  保留は差し戻された計画を自分では直しきれず人の判断を待つときだけ。品質ゲートを通せない・未コミットの変更が残る、では書かない。
- `skipGates` と `rank`（アイデアの区切り線も）を書かない。
- 計画レビュー / PR中 のカードのステージに触らない。PR中 では `fix-pr` の手でだけ、Ready のまま修正を push するか理由を 1 件返信する（ADR 0016）。
- 品質ゲートを通らないままコミットしない。

`ai-board card`（`src/cards/cli/card-cli.ts`）はこれを構造で強制している。書き込みは AI に許す操作だけを並べた usecase（`CardCliDependencies.writes`）だけを通り、
人の判断を足す `appendReviewCommand` や `startedAt` / `skipGates` を書ける `updateCardMetaCommand` は CLI の依存に渡らない。**`ai-board card` に入口を足すときはこの境界を崩さない。**
人の判断の入口 `ai-board decide`（`src/board/cli/decide-cli.ts`）は、構造ではなく上の決まりで守る。

## 設計の不変条件

ステージ導出の核は `src/board/services/stage-resolver.ts` の純関数。**変更するならまずここの docstring を読む。**
各条件を決めた理由と退けた代案は `docs/adr/` にある。条件を崩す変更をしたら、該当する ADR も今の形に書き直す。

- ルールは `RULES` 配列の順序で表す（上から評価して最初に真になったもの＝最も進んだステージが勝つ）。
- ステージを保存する・直接指定する入力口は作らない。列を動かすなら、その列を成立させる実態を作る。
- 差し戻しに専用ルールは無く、手前の AI 列へ自然に落ちる。**ここに `if` を足したくなったら設計を疑う。**
  アイデアの区切り線（`DIVIDER_ID`）だけの分岐も足さない。
- **計画の成果物（Draft の PR、GitHub が未設定のボードではカードのブランチの計画ファイル）が存在するだけで計画レビューの列が立つ**（取りこぼさないための保険）。「空ファイルは無視する」条件を足さない。
  main の計画（`cards/<id>/plan.md`）はマージ済みの印で、作業ツリーではなく fetch した `store.planBranch` の参照（`refs/ai-board/plan-main`。置き場所が main と同居なら置き場所の参照）から読む（ADR 0001・0021・0022）。
- 計画ファイルのディレクトリ名が ID として不正なら、警告して読み飛ばす（例外を投げるとボード全体が読めなくなる）。
- **外部コマンドは `src/infrastructure/cli-runner.ts` に閉じ、shell を介さず引数は配列で渡す。**
  カードの `branch` は誰でも書けるので、文字列連結でコマンドを組むと任意のコマンドを実行できてしまう。
- **GitHub のアクセストークンは扱わない。** 問い合わせは `gh api` で行い、認証はログイン済みの CLI に委ねる。

## コードの規約

- **usecase は例外を投げず `Result<T, E>` を返す**（`src/shared/result.ts`）。
- **エラーは discriminated union**（`{ type: 'CardNotFound', id }`）。presenters（`src/board/presenters/`・`src/cards/presenters/`、置き場所の失敗は `src/infrastructure/store-messages.ts`）が
  `switch` で人に読める 1 行へ変換し、CLI と（戻す）HTTP の入口はそれを呼ぶ。エラー種を増やしたら変換も網羅する。
- **`cli/` は引数・使い方・終了コード・出力だけを持つ。** `cli/` の外（入口の `src/cli.ts` / `src/cli-main.ts` を除く）から `cli/` を import しない（eslint の `@typescript-eslint/no-restricted-imports` で止めている）。
  ただし、CLI でだけ使う操作（`loop` / `store`）の文言と、端末向けの並べ方（`formatStatus` / `formatPullRequest` など）は `cli/` に残す。
- **依存はコンテキストごとの `composition.ts` で組む。** usecase やリポジトリの中で `new` しない。
- **ID は Branded Type**（`CardId` / `PullRequestNumber`）。`createCardId` などのファクトリを通す。
- 入力検証は Zod（`models/schemas/`）。部分更新では `undefined`（変更しない）と `null`（値を消す）を区別する。
- 相対 import は `.js` 拡張子付き。パスエイリアスは使わない。

## テスト

- **`src/**/__tests__/**/*.test.ts` に置く。** この glob 外は vitest が黙って無視する。
- CLI は `run*Cli` に依存と入出力を渡してテストする（`src/board/cli/__tests__/` など）。区画や判断のロジックは `src/board/services/board-sections.ts` などの純関数に切り出してテストする。

## コミット

日本語の Conventional Commits（例: `feat: GitHub の PR からレビューコメントの件数を引く`）。
