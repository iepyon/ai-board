# リファレンス

ボードの仕組みを、使いながら引くための説明。
準備と最初のチケットの流れは [`README.md`](../README.md)、なぜそう作ったかは [`adr/`](adr/)、満たす仕様は [`specs/`](specs/)、実装の細部は各モジュールの docstring にある。

## コマンド

Node 24 以上が要る（CI は一旦外している）。

```bash
npm install
npm run build
```

サブコマンドは `card`（カードの読み書き）・`status`・`store`（置き場所を始める・seed を入れる・カードのブランチを検査する）・`pr`（`gh api` の REST での PR の読み書き）・`decide`（人の判断）・`loop`（ループの 1 手の記録）・`dist-check`（`dist/` が HEAD より古ければ 1）。
細部は `ai-board --help` と `ai-board <command> --help` で見る。常駐するサーバは無い（[ADR 0017](adr/0017-remove-web-and-server.md)）。
`--root` で別のプロジェクトを指せるのは CLI だけで、チャットのスキル（`board-loop` / `board-decide` / `board-view`）は ai-board のリポジトリのメインのチェックアウトの `dist/cli.js` を動かす。

## ボードの見方

`ai-board status` は人向けの数行を、`status --json [--active] [--only <項目,...>]` はループや手順書が読む JSON を出す。
人向けの形は「GitHub:」「ループ:」の行・判断待ち・AI 作業中・次の一手を出し、JSON はそれに全カード（`cards`）とアイデアの表（`ideas`）を足す。
`--active` を付けると、`cards` からマージ済みと中止のカードを外す。
チャットで「ボードを見せて」と頼むと、`board-view` のスキルが判断待ち・AI 作業中・アイデアを 1 枚のページにして `.ai-board/local/board.html` に書き出す（中身は `status --json --active`。頼んだ時点の写し）。ブラウザで開いて見る。

- **判断待ち（`waiting`）:** 計画レビュー / PR中 と、止まっているカード。待ち始めの古い順で、止まった理由と出せる判断（`decisions`）が付く
- **AI 作業中（`working`）:** 計画提案中 / 実装中（止まっているものを除く）と、人の指摘に AI が応える番の PR中（先頭）。`rank` の順。
  計画ファイル（計画が無ければ着手）から 3 日動きが無いと「動きなし」になる
- 「ループ:」の行は「<カード> を <手> 中（12 分）」「最後の手から 40 分」「記録なし」のどれか

## ステージの決まり方

上から評価し、最初に真になったもの（＝最も進んだステージ）を採る。手動で上書きする仕組みは無い（`src/board/services/stage-resolver.ts`）。

| #   | stage         | 条件                                                                       |
| --- | ------------- | -------------------------------------------------------------------------- |
| 1   | `merged`      | main に `.ai-board/cards/<id>/plan.md` がある、**または** PR が merged     |
| 2   | `pr`          | PR が存在し opened、かつ Draft でない                                      |
| 3   | `impling`     | plan ゲート通過済み                                                        |
| 4   | `plan-review` | Draft の PR（未設定のボードではブランチの計画）があり、plan ゲートが未判断 |
| 5   | `planning`    | `startedAt` が非 null                                                      |
| 6   | `idea`        | 既定                                                                       |

計画と実装は 1 本の PR に載る。AI は計画をコミットした時点で Draft の PR を出し、人はそれを読んで承認か差し戻しをする。
実装を終えた AI は、動かした手順と結果を PR の本文の `## 動作確認の結果` に書き、計画の末尾に `## 締め` の節を足して Ready にする。
実装中の PR も Draft だが、plan が承認済みなので 3 で決まり、計画レビューへは巻き戻らない。
**差し戻しに専用のルールは無い。** ゲートが差し戻し中ならレビュー行と承認行が両方外れ、手前の列へ自然に落ちる。

### レビューログ

人の判断はカード本文の `## レビュー` に追記される。ゲートは `plan` の 1 つで、種別は 提出 / 再提出 / 保留（AI が書く）と 承認 / 差し戻し / 中止（人が書く）。

```markdown
## レビュー

### 2026-09-11T04:00:00.000Z plan 提出

### 2026-09-11T05:12:00.000Z plan 差し戻し

既存の stage-resolver を見ていない。導出ルールとの整合を調べ直して。

### 2026-09-11T09:30:00.000Z plan 再提出
```

ゲートの状態はそのゲートの最新エントリ 1 件で決まる。中止はゲートの判定から除く（通過済みのゲートを巻き戻さない）。
PR の承認とマージは GitHub の実態そのものなので、PR のゲートはログを持たない。

### 止まり

AI の列にいても人の判断を待っているカードを**止まり**と呼ぶ。ステージとは別の軸の派生値で、判断待ちに出て、ループは選ばない。

| 止まり                                                      | 列                               | 人がすること                                                        |
| ----------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------- |
| 人の判断の後に、PR が Draft に戻された                      | 実装中                           | GitHub で Ready に戻す / 計画から立て直させる / 中止                |
| GitHub が未設定のボードで、締めの段が終わった（マージ待ち） | 実装中                           | メインで `git merge --no-ff <branch>` / 計画から立て直させる / 中止 |
| AI が `plan 保留` を書いた                                  | 計画提案中                       | 計画を直させる / 中止                                               |
| 計画を提出したのに計画ファイルも Draft の PR も見えない     | 計画提案中                       | 中止                                                                |
| そのカードの PR の状態だけを GitHub から引けない            | アイデア・マージ済み以外のどれも | 時間を置く。続くなら GitHub で PR を確かめる                        |

人が承認 / 差し戻し / 中止を書けばそれが最新になって外れる（引けない止まりは、引ければ外れる）。解く専用の操作は無い。

### 出せる判断

| カード                                       | 出せる判断                  |
| -------------------------------------------- | --------------------------- |
| アイデア                                     | 中止                        |
| 計画レビュー                                 | 承認 / 差し戻す / 中止      |
| 実装中で止まっている（Draft へ戻された）     | 計画から立て直させる / 中止 |
| 計画提案中で止まっている（plan 保留）        | 計画を直させる / 中止       |
| 計画提案中で止まっている（成果物が見えない） | 中止                        |
| PR の状態を引けない                          | 出さない                    |

「差し戻す」「計画から立て直させる」「計画を直させる」はどれも理由の要る plan の差し戻し。
PR中 は GitHub でマージして判断する。小さな指摘は PR にコメントを書けば、ループが `fix-pr` の手で Ready のまま修正を push するか、
直すものが無い理由を 1 件返信して人の番に戻す（[ADR 0016](adr/0016-pr-feedback-ai-turn.md)）。計画から作り直させるなら、PR を Draft に戻して「計画から立て直させる」。

### スキップ

frontmatter の `skipGates` に `plan` を入れると、AI の 提出 / 再提出 を人の承認と同じに読む。小さいカードを人のいない間に流すときに使う。
差し戻し / 保留 / 承認 はふつうに効き、着手するまではアイデアに留まる。入れるのは人だけ（`ai-board decide skip`）。

## カード

カードの正本は、置き場所のブランチ（既定は `origin` の `ai-board-data`。`.ai-board/config.yaml` の `store.remote` / `store.branch`。マージ済みの計画だけはコードの `store.planBranch`（既定 `main`）から読む）の `.ai-board/` のファイルにある（[ADR 0021](adr/0021-cards-as-markdown-on-main.md)）。

```
.ai-board/board.yaml                              形の版（今は 4。版 3 の置き場所は `ai-board store upgrade` で上げる）
.ai-board/order.yaml                              並び順とアイデアの区切り線
.ai-board/cards/<id>/card.md                      カード（frontmatter と本文。`## レビュー` は持たない）
.ai-board/cards/<id>/log/<時刻>.<gate>.<種別>.md  判断・着手 1 件（中身は理由）
.ai-board/cards/<id>/plan.md                      計画（カードのブランチ → PR でマージ）
.ai-board/local/                                  git に載せない。マージ済みの PR の控え・ループの記録・ロック・ボードの HTML
```

CLI は読むたびに置き場所を専用の参照（`refs/ai-board/store`）へ fetch し、`board.yaml`・`order.yaml`・`cards/` を読む。
書き込みは「ロック → 検査する → 一時の index でその参照の上にコミットを作る → push する」を 1 操作で行い、メインのチェックアウトの作業ツリー・index・今のブランチには触らない。
2 つの PC が続けて書いて push が先を越されたら、取り直した置き場所の上で検査からやり直す（3 回まで）。先を越されたのでない失敗（権限が無い・保護されている）は、やり直さずに push の失敗として止まる。判断は 1 件 1 ファイルなので、同じカードへの判断が重なっても両方残る。
置き場所のファイルを変えない書き込み（ループの記録・マージ済みの PR の控えだけ）は push しない。それらは各 PC の手元に置き、共有しない（控えが無ければ GitHub から引き直す）。
リンクされたワークツリーから動かしても、手元のファイルはメインのチェックアウトのものを共有する。`ai-board card show <id>` は次の形で出す。

```markdown
---
id: refresh-token # 不変
title: リフレッシュトークン対応
created: 2026-09-01T09:00:00.000Z
startedAt: '2026-09-01T10:00:00.000Z' # 人が着手を指示した時刻
skipGates: [] # 人が事前に見ないと宣言したゲート（plan）
branch: feat/refresh-token
pr: 42 # GitHub の PR 番号（branch から解決して書き戻す）
category: board # 種類（board = ボード改修 / harness = ハーネス整備 / refactor = リファクタリング）。無ければ null
rank: 1500 # 並び順。小さいほど上。並べ替えたときだけ書かれる
---

## アイデア

## レビュー
```

エージェントは `ai-board card`（本文・ブランチ・種類・提出・保留だけ。コマンドは `CLAUDE.md`）で、人は `ai-board decide` で書く。置き場所のファイルを直接書き換えない。
種類（`category`）は「誰のための変更か」で分ける表示のための項目で、人の判断ではないので AI も書ける（`card create --category`・`card category <id> <値>`、`--clear` で外す）。ステージの導出と次の一手には使わない。
`status --json` の `cards[]` と `ideas[]` に出て、ボードのページ（`board-view`）はアイデアにラベルを出す（仕様は `docs/specs/card-category/spec.md`）。
カードのブランチは置き場所のファイルを変えない。ループは push の前に `ai-board store check-branch <branch>` で確かめる（分岐点からの差分で見る）。

### 人の判断

チャットで「〜の計画を承認して」「差し戻して、理由は〜」「〜を一番上へ」「判断待ちを見せて」と頼むと、`board-decide` のスキルが `ai-board decide` で代わりに書く。

```bash
ai-board decide approve <id> [--reason <text>]     # plan を承認する
ai-board decide reject <id> --reason <text>        # plan を差し戻す
ai-board decide abort <id> [--reason <text>]       # 中止する
ai-board decide start <id> / unstart <id>          # 着手する / 着手を戻す（計画レビュー以降は戻せない）
ai-board decide skip <id> --gate plan [--remove]   # 計画レビューを飛ばす宣言を入れる / 外す
ai-board decide move <id> --after <ref> --before <ref>      # アイデアの並べ替え（<ref> はカード ID・:divider・none）
ai-board decide move-divider --after <ref> --before <ref>   # 区切り線を動かす
```

書く前にボードを導出し、出せない判断は拒む。GitHub に繋がらないときは判断と着手を拒む（宣言と並べ替えは書く）。`config.yaml` に `github:` が無い（未設定）ボードは PR が無いので拒まない（PR 番号の残ったカードだけは止まりになる）。
誰が呼んでも書けるので、守りは「人がこの会話で頼んだときだけ使う」という手順書の決まりにある（[ADR 0007](adr/0007-board-decide.md)）。
書いた判断で AI の番ができたら、同じセッションで `board-loop` の 1 周が続く（[ADR 0013](adr/0013-continue-loop-after-decide.md)）。

アイデアの表は上ほど優先度が高く、区切り線より上が「次にやる」、下が「あとで考える」。新しいカードは末尾に付く。
初めの区切り線は `ai-board store seed` が seed の `order.txt` の `---` の行（1 つまで）の位置に置く。区切り線が既に置かれている置き場所では動かさず、AI も使う `card seed --from` は印を読み飛ばす（区切り線は人の判断で、AI のカードの口からは書かない）。

## 計画ファイル

`.ai-board/cards/<card-id>/plan.md` がそのカードの計画で、**ディレクトリ名がカード ID と一致することで紐付く。** 書くのは AI で、CLI は read-only に扱う。
計画はカードのブランチに載り、PR のマージでだけ main に入る。**main（置き場所の参照）に計画があればマージ済み**で、CLI は作業ツリーではなくその参照から読む。

```markdown
# リフレッシュトークン対応

## 方針

## 動作確認の手順

1. `npm run build` の後、トークンの期限を切らした状態で API を呼ぶ
2. 応答が 200 になり、保存したトークンが入れ替わっていることを見る

## タスク

- [x] トークンの保存先を決める
- [ ] 更新エンドポイントを足す
```

チェックボックスはタスクの進み（`plan.tasks`）になるが、**ステージは立てない。** コードブロックの中のチェックボックスは数えない。
**計画の成果物（Draft の PR、未設定のボードではカードのブランチの計画）が存在するだけで計画レビューの列が立つ**（人待ちを取りこぼさないための保険）。
`config.yaml` に `github:` が無い（未設定）ボードでは、Draft の PR の代わりにカードのブランチの計画を読んで計画レビューを立てる。ループの計画の手は push と PR を飛ばすので、人は `git show <branch>:.ai-board/cards/<id>/plan.md` で計画を読む。
承認の後も、実装の手は push と PR を飛ばしてブランチにコミットするだけで進む。締めの段は、動作確認の結果などを PR の本文の代わりに計画の末尾の `## 締め` の節の下に書く。
締めの後のカードは 実装中 のままマージ待ちの止まりとして判断待ちに出る。人が `main` で次を打つとマージ済みになる（AI はマージしない）。

```bash
git show <branch>:.ai-board/cards/<id>/plan.md   # 動作確認の結果を読む
git diff main...<branch>                         # 差分を読む
git merge --no-ff <branch> && git push           # マージして置き場所のブランチに入れる
```

締めの段の AI は `## 動作確認の手順` をもとに動かし、「確かめたこと / コマンド / 結果」の表を PR の本文に書く。
手元の品質ゲートの行も表に入れ（CI は一旦外しているので CI の行は書かない）、同じ PR の中で計画に `## 締め` の節を足して Ready にする。マージで計画が main に入り、マージ済みになる。

## AI ループ

`board-loop` のスキル（`.claude/skills/board-loop/SKILL.md`）は、`ai-board status --json` の `next` が示すカードの次の 1 手を、動かしたセッションが自分で進める。
優先は PR中（指摘に応える番のもの）→ 実装中 → 計画提案中、同じ列は `rank` の順。`/loop 5m /board-loop` で間隔運転する。

| 手            | 選ばれるとき                     | すること                                                                          |
| ------------- | -------------------------------- | --------------------------------------------------------------------------------- |
| `plan`        | 計画提案中で、計画がまだ無い     | 計画を書いて Draft の PR を出し、`plan 提出` を書く                               |
| `revise-plan` | 計画提案中で、計画が差し戻された | 計画を直して `plan 再提出`。直しきれなければ `plan 保留`                          |
| `implement`   | 実装中で、止まっていない         | `next.step` の段を進める（下の表）                                                |
| `fix-pr`      | PR中 で、人の指摘に応える番      | Ready のまま修正を push するか、直すものが無い理由を `ai-board pr comment` で返信 |

| 計画の状態                        | `next.step` | すること                                                                          |
| --------------------------------- | ----------- | --------------------------------------------------------------------------------- |
| 未チェックのタスクがある          | `task`      | 残りの節を上から倒し、節ごとにコミットする。倒しきったら同じ手のまま締めへ進む    |
| 全部倒れている / `## 締め` がある | `close`     | 動かして確かめ、PR の本文に結果を書き、計画に `## 締め` の節を足して Ready にする |
| 読めなかった                      | `null`      | ワークツリーで計画を読んで、上の表で段を決める                                    |

- どの手も本筋のセッションが自分で進め、サブエージェントは立てない。差分を見るのは PR中 の人である（[ADR 0011](adr/0011-loop-single-session.md)）
- 手順書（`.claude/skills/board-loop/`）には境界と導出の入力の形だけを書き、やり方はモデルに任せる（[ADR 0023](adr/0023-manuals-boundaries-only.md)）
- 止まっているカード・計画レビューのカードには触らない。GitHub に接続できないときは何もせずに止まる（`github:` が無い未設定のボードは止まらず、push と PR を飛ばし、締めの後のマージ待ちまで進む）
- 手を終えたら同じ手番で次の手へ進み、`止まった`・失敗・`next` が null で終える。同じ手で止まり続けるカードには `止まった ×N` の印が付く
- 1 手ごとに `ai-board loop start` / `finish` で手元の `.ai-board/local/` に記録を残す。記録は表示にだけ使い、ほかの PC とは共有しない（[ADR 0014](adr/0014-loop-step-record.md)）

### ループの許可ルール

ループは auto モードで回す前提で、`.claude/settings.json` には分類器に任せると困るものだけを書く（[ADR 0012](adr/0012-loop-permissions.md)）。

- **`allow`:** `main` 以外への `git push --force-with-lease origin <branch>`、カードのワークツリーの中の取り消し（`checkout -- .` / `clean -fd`）
- **`ask`:** `git reset --hard`、`git branch -D` / `-d`、`git worktree remove`
- **`deny`:** 置き場所のファイル（`.ai-board/cards/*/card.md`・`log/`・`order.yaml`・`board.yaml`）の編集、データ用ブランチ（消すまで）の編集と push、
  Bash からの `main` への push（main へのコミットは `ai-board` の CLI の書き込みだけが作る）、`--force` / `-f` / `+` の force push、`--mirror` の push、
  メインのチェックアウトの `.claude/settings*.json` の編集

許可ルールは前方一致で迂回できる**事故よけの保険で、境界そのものではない。** 境界は `ai-board card` の構造と手順書の決まりに置く。
`main` と `ai-board-data` には force push の禁止を入れることを勧める。カードの書き込みは CLI が `ai-board-data` へ直接 push するので、`ai-board-data` には PR 必須の保護を入れない（ADR 0021・0022）。

### クラウドのセッション・Windows

- クラウド: clone すればカードが見える（CLI が置き場所を fetch する）。カードの書き込みには、そのセッションから `ai-board-data` へ push できる必要がある。まず `npm ci && npm run build` で `dist/` を作り、会話で `/loop 5m /board-loop` を回し、判断は会話で頼む。
  GraphQL が 403 になる（`gh pr` が動かない）ので、手順書は `ai-board pr ...` を使う。ブランチを消せないので「Automatically delete head branches」を有効にしておく
- Windows: Git Bash で回せる（PowerShell / cmd は想定しない）。`jq` の代わりに `status --json --only` を使い、改行は `.gitattributes` で LF に揃える。テストは Windows を対象にしていない

## GitHub との接続

設定は `.ai-board/config.yaml`（`github.repository` と `store`）から読む。このファイルは git に載せず、各自が git に載せたひな形 `config.yaml.sample` から写して `github.repository` を自分の fork に書き換える（上流のコードを取り込んでもぶつからず、`main` へのコミットも要らない）。リンクされたワークツリーでも、メインのチェックアウトのものを読む。無いのに sample があれば、写すコマンドを添えて警告し、連携しないで動く。カードの置き場所は既定で `origin` の `ai-board-data`（専用の孤立ブランチ）なので、fork の中に作られ、コードの `main` とは履歴が交わらない。
アクセストークンは受け取らず、問い合わせは `gh api` で行う（認証は `gh auth login` に委ねる）。
使えないときは連携が無効になり、理由が `status` の「GitHub:」の行に出る。使えないあいだも、マージ済みの PR は手元の控えで出る（リンクと Ready・マージの時刻、区間の時間）。マージ前の PR は出さず、次の一手と判断も止まる。問い合わせるのは `branch` か `pr` のあるカードだけで、中止のカードの PR は一度控えを取った後は引き直さない。

## 別のリポジトリへカードを移す

カードは専用ブランチ `ai-board-data` の `.ai-board/` にあり、fork（「Copy the `main` branch only」を外したとき）に付いてくることがあるが、`pr` が元のリポジトリを指し、判断の履歴も元のリポジトリのものである。
新しく始めるときは、元のカードを `card export` でファイルにして、移す先で `store init` の後に `card seed` で起票し直す。

```bash
# 元のリポジトリの clone で
node dist/cli.js card export --to ~/backlog            # 着手していない・中止していないカード（ブランチか PR があれば着手済みとみなす）
node dist/cli.js card export --to ~/backlog --started  # 着手済みのカードも足す

# 移す先のリポジトリの clone で
node dist/cli.js store init
node dist/cli.js card seed --from ~/backlog
```

- 書き出すファイルは `<id>.md` で、frontmatter の `id` と `title`（種類があれば `category`）と本文だけを持つ。本文の `## レビュー` は除く
- 着手・ブランチ・PR 番号・判断・並び順（`rank`）は移らない。移した先ではどれもアイデアの末尾に、`order.txt`（1 行 1 ID。書き出しには含まれないので、要れば手で書く）の順、無い分はファイル名の順で付く。並び順は `order.txt` か `decide move` で付け直す
- 書き出す先に同じ名前のファイルが 1 つでもあれば 1 枚も書かない
- `seed` は既にある ID を飛ばすので、何度走らせても重複しない
- 移す先の `main` に同じ ID の計画（`.ai-board/cards/<id>/plan.md`）があると、そのカードは起票した時点でマージ済みに見える（規則 1）
