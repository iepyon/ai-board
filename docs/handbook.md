# 受講者向け手順書: fork して、自分のボードを動かす

この手順書は、受講するチームが ai-board を fork して、自分たちのボードを使い始めるまでの最短の流れです。
各手順の詳しい説明は [README](../README.md)、仕組みは [リファレンス](reference.md) にあります。

## 全体像: 2 種類のものが別々に動く

fork の中で、次の 2 つが **別のブランチ** にあります。履歴は交わりません。

|                    | 置き場所        | 中身                                                    | 変わるとき                                                            |
| ------------------ | --------------- | ------------------------------------------------------- | --------------------------------------------------------------------- |
| **コード**         | `main`          | ai-board の CLI のコード、計画ファイル（`plan.md`）、PR | 機能修正の PR をマージしたとき                                        |
| **ボードのデータ** | `ai-board-data` | カード、並び順、判断の記録                              | CLI（`ai-board card` / `decide`）が書き込むたび（自動で push される） |

- 上流（講師側）のコードを取り込んでも、チームのカードは混ざりません。
- カードのファイルは、エディタや `git` で直接書き換えません。`ai-board` の CLI か、Claude へのチャットで頼みます。
- マージ済みかどうかは、計画ファイルが `main` に入っているかで決まります（ステージは保存されません）。

## 始める前に: 要るもの

- Node 24 以上、git
- GitHub の CLI（`gh`）。`gh auth login` でログインしておく
- Claude Code（clone した根のディレクトリで開く）

## 手順

### 1. fork して clone する

1. このリポジトリを GitHub で fork する。**「Copy the `main` branch only」はチェックを入れたまま**にする。
2. 自分の fork を clone して、そのディレクトリに入る。

```bash
git clone https://github.com/<you>/ai-board.git
cd ai-board
```

### 2. 依存を入れてビルドする

```bash
npm ci
npm run build
```

### 3. 接続先を自分の fork にする

`.ai-board/config.yaml` の `github.repository` を `<you>/ai-board` に書き換えて、`main` にコミット・push する。
`store:` の部分（`branch: ai-board-data`）は書き換えない。

```bash
git add .ai-board/config.yaml
git commit -m 'chore: github.repository を自分の fork にする'
git push origin main
```

> Claude の許可ルールは、Bash からの `main` への push を止めています。この `git push` だけは自分の端末で打ってください。

### 4. ボードのデータ用ブランチを作る

```bash
node dist/cli.js store init
```

これで、自分の fork に専用ブランチ `ai-board-data` ができます（`board.yaml` と `order.yaml` が入ります）。

### 5. 最初のカードを入れる

```bash
node dist/cli.js store seed
```

`.ai-board/seed/` の題材が、アイデアのカードとして起票されます。入ったことは次で確かめます。

```bash
node dist/cli.js card list
```

### 6. つながったかを確かめる

```bash
node dist/cli.js status
```

`GitHub: 接続済み` と出れば準備は完了です。

### 7. 最初のカードを進める

README の「3. 最初のチケットを進める」に進みます。着手、計画のレビュー、実装、PR のマージまでを、チャットで頼むかコマンドで進めます。

## 毎日の流れ

| やること                     | 方法                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 上流のコードの更新を取り込む | 初回だけ `git remote add upstream https://github.com/iepyon/ai-board.git`。以降は `git fetch upstream && git merge upstream/main`（`src/` が変わったら `npm run build`） |
| ボードの状態を見る           | `node dist/cli.js status` / `card list`                                                                                                                                  |
| カードを起票する・判断を書く | チャットで頼む、または `ai-board card ...` / `decide ...`                                                                                                                |
| 機能修正を出す               | 普通の PR を `main` に出す                                                                                                                                               |

カードの書き込みは `ai-board-data` に自動で積まれるので、手元の `git status` には現れません。

## つまずいたとき

| 症状                                                  | 原因と対応                                                                                                                                                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `store init` が「置き場所は既に始まっています」と言う | fork のときに「Copy the `main` branch only」を外して、上流の `ai-board-data` も付いてきた。そのまま `store seed` に進んでよい。上流のカードが入っているので、不要なら `ai-board-data` を消して `store init` からやり直す |
| `status` が「置き場所が空です」と言う                 | 手順 4 の `store init` をまだ打っていない                                                                                                                                                                                |
| `GitHub: 接続済み` にならない                         | `gh auth login` 済みか、`config.yaml` の `github.repository` が自分の fork かを確かめる                                                                                                                                  |
| カードの書き込みが push で拒否される                  | `ai-board-data` に PR 必須のブランチ保護を入れていないか確かめる（CLI が直接 push するため、入れない）                                                                                                                   |
| `main` に計画をマージしたのにマージ済みにならない     | `node dist/cli.js status` をもう一度打つ（コードの `main` を fetch し直す）。`store.planBranch` を書き換えていないかも確かめる                                                                                           |

その他のつまずきは [`docs/verification.md`](verification.md#トラブルシュート) にあります。
