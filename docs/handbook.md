# 受講者向け手順書: fork して、自分のボードを動かす

この手順書は、受講するチームが ai-board を fork して、自分たちのボードを使い始め、動いていることを確かめるまでの流れです。
最初のチケットをマージするまでの通しは [README](../README.md)、仕組みは [リファレンス](reference.md) にあります。

この手順書だけで準備が終わるか、つまずきがないかも確かめてもらいます。足りない情報や分かりにくい言い回しは、動作の不具合と同じく歓迎します（「フィードバックの返し方」を参照）。
着手・計画・実装といった AI のループは、この手順書の範囲に含めません。

## 全体像: 2 種類のものが別々に動く

![ai-board の全体構成。GitHub の fork にコードの main とボードのデータの ai-board-data があり、手元の CLI が ai-board-data を読み書きし、board-view が静的な board.html を書き出してブラウザで見る](images/overview.svg)

上が GitHub の fork、下が手元の PC です。
人はチャットで Claude Code に頼むか、`ai-board` の CLI を直接打ちます。カードを読み書きするのは CLI だけで、書き込みは `ai-board-data` へ自動で push されます。
「ボードを見せて」で作られる `board.html` は、その時点の状態を埋め込んだ静的なページです。手元の `.ai-board/local/` に置かれ、git には載りません。ページからは何も書けません。

fork の中で、次の 2 つが **別のブランチ** にあります。履歴は交わりません。

|                    | 置き場所        | 中身                                                    | 変わるとき                                                            |
| ------------------ | --------------- | ------------------------------------------------------- | --------------------------------------------------------------------- |
| **コード**         | `main`          | ai-board の CLI のコード、計画ファイル（`plan.md`）、PR | 機能修正の PR をマージしたとき                                        |
| **ボードのデータ** | `ai-board-data` | カード、並び順、判断の記録                              | CLI（`ai-board card` / `decide`）が書き込むたび（自動で push される） |

- 上流（講師側）のコードを取り込んでも、チームのカードは混ざりません。
- カードのファイル（`board.yaml`・`order.yaml`・`cards/<id>/card.md`・`cards/<id>/log/`）は、エディタや `git` で直接書き換えません。`ai-board` の CLI か、Claude へのチャットで頼みます。
- マージ済みかどうかは、計画ファイルが `main` に入っているかで決まります（ステージは保存されません）。

## 始める前に: 要るもの

| 要るもの           | 条件                                                                                                 | 確かめるコマンド              |
| ------------------ | ---------------------------------------------------------------------------------------------------- | ----------------------------- |
| Node.js            | 24 以上                                                                                              | `node -v`                     |
| git                | 版の指定なし                                                                                         | `git --version`               |
| GitHub CLI（`gh`） | `gh auth login` でログイン済み。ai-board はトークンを受け取らず、PR の問い合わせを `gh api` に任せる | `gh auth status`              |
| Claude Code        | チャットで頼むときに使う。clone した根のディレクトリで開く                                           | `claude` を起動して `/status` |

ほかに、このリポジトリを fork できる GitHub のアカウントが要ります。
Windows は Git Bash で動かします（PowerShell / cmd は想定外です）。
確認した OS と、上の各コマンドの出力を、報告に添えてください。

## セットアップ

手順は「チャットで頼む」か「コマンドを打つ」のどちらでも進められます。チャットは clone の根で `claude` を起動し、「」の文を送ります。

### 1. fork して clone する

1. このリポジトリを GitHub で fork する。**「Copy the `main` branch only」はチェックを入れたまま**にする。
2. 自分の fork を clone して、そのディレクトリに入る。

```bash
git clone https://github.com/<you>/ai-board.git
cd ai-board
```

### 2. 依存を入れてビルドする（チャットなら「依存を入れて CLI をビルドして」）

```bash
npm ci
npm run build
```

### 3. 接続先を自分の fork にする（チャットなら「config.yaml を sample から写して、repository を `<you>/ai-board` にして」）

ai-board が PR を問い合わせる先を、自分の fork にします。
設定の `.ai-board/config.yaml` は各自のファイルで、git に載せません。git に載っているひな形の `config.yaml.sample` から写して使います。
コミットも push も要りません。

1. ひな形を写す。

   ```bash
   cp .ai-board/config.yaml.sample .ai-board/config.yaml
   ```

2. エディタで `.ai-board/config.yaml` を開き、`github:` の `repository` の `<you>` を自分の GitHub のアカウント名に書き換えて保存する。
   `store:` の節は、そのまま残す。アカウント名が `taro` なら、保存した後のファイルは次のようになります。

   ```yaml
   # ai-board の設定のひな形。git に載せるのはこの sample だけで、config.yaml は git に載せない。
   # cp .ai-board/config.yaml.sample .ai-board/config.yaml で写し、github.repository を自分の fork に書き換える。

   # レビュー要求（PR）の取得先。owner/repo の形式で書く。
   # 書かなければ連携は無効になり、PR 中 / マージ済みの列がレビュー要求由来の情報を持たないだけでボードは動く。
   # アクセストークンは要らない。認証はログイン済みの gh CLI に委ねる（gh auth login）。
   github:
     repository: 'taro/ai-board' # ← ここを書き換える（写した直後は '<you>/ai-board'）

   # カードの置き場所。git のリモートの 1 つのブランチの .ai-board/ に、カード・判断・並び順のファイルを置く。
   # 書かなければ origin の ai-board-data。CLI は fetch して読み、書き込みはコミットとして push する。
   # 始め方は ai-board store init → ai-board store seed。
   store:
     remote: origin
     branch: ai-board-data # ← ここは書き換えない
   ```

`config.yaml` は PC ごとに要ります。別の PC で clone したときも、上流のコードを取り込んで消えたときも、同じように写し直します。
写し忘れると、CLI が「`.ai-board/config.yaml` がありません」と写すコマンドを添えて警告し、GitHub と連携しないまま動きます。

### 4. ボードのデータ用ブランチを作る（チャットなら「置き場所を用意して」）

```bash
node dist/cli.js store init
```

`置き場所を始めました（.ai-board/board.yaml と order.yaml を push しました）` と出れば成功です。
自分の fork に専用ブランチ `ai-board-data` ができます。`main` は動きません。

用意はカードが 0 枚のボードで終わります。アイデアは次の節で入れます。

## 空のボードを表示する

置き場所を用意した直後は、カードが 0 枚のボードが出れば成功です。ターミナルとページの 2 通りで確かめます。

### ターミナルで見る

チャットで「ボードの状態を見せて」と頼むか、次を打ちます。

```bash
node dist/cli.js status
```

期待する出力は次のとおりです。

```text
GitHub: 接続済み
ループ: 記録なし

判断待ち (0)

AI 作業中 (0)

次の一手: なし（AI が進められるカードはありません）
```

「GitHub:」の行が「接続済み」でなければ、その行に理由が出ます（「つまずいたとき」を参照）。

### ページで見る

チャットで「ボードを見せて」と頼むと、`board-view` のスキルがページを `.ai-board/local/board.html` に書き出し、そのパスを伝えます。ブラウザで開いて見ます。
ページは頼んだ時点の写しなので、新しくするには頼み直します。

| 場所           | 空のボードでの表示                                                      |
| -------------- | ----------------------------------------------------------------------- |
| 見出し         | ai-board ボード                                                         |
| 上の帯         | 「GitHub: 接続済み」「ループ: 記録なし」「次の一手: なし…」と作った時刻 |
| 判断待ち（0）  | 人の判断を待っているカードはありません。                                |
| AI 作業中（0） | AI が進めているカードはありません。                                     |
| アイデア（0）  | アイデアはありません。                                                  |
| 下の注記       | 判断はこのページからは書けません。チャットで頼んでください。            |

## 最初のアイデアを入れて表示する

`.ai-board/seed/` にあるアイデアカード（14 枚）を入れ、アイデアの列に 14 枚出れば成功です。
題材の `status-stage-counts`（「ユーザは、status で列ごとの枚数を見たい」）と、ai-board 自身のアイデアです。
`.ai-board/seed/order.txt` の順に付き、先頭にはボードのページを直す 3 枚（`board-view-*`）が並びます。各カードには種類（ボード改修 / ハーネス整備 / リファクタリング）のラベルが付きます。
区切り線は `order.txt` の `---` の位置（`retro-decisions` の下）に置かれ、上の 7 枚が「次にやる」、下の 7 枚が「あとで考える」になります。

### 入れる

チャットで「最初のアイデアカードを入れて」と頼むか、次を打ちます。起票は 1 枚ずつ `ai-board-data` へのコミットとして push されます。

```bash
node dist/cli.js store seed
```

`<ID>: 起票しました` が 11 行出ます。もう一度走らせると、どのカードも「<ID>: 既にあるので飛ばしました」と出て、重複しません。

### 確かめる

**ターミナルの `status` は、空のボードと同じ出力のままです。** 人向けの `status` は判断待ちと AI 作業中だけを出し、アイデアは出しません。
アイデアは次のどれかで確かめます。

| 確かめ方                                         | 期待する結果                                                                                                                                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node dist/cli.js card list`                     | JSON の配列に 14 件。どれも `startedAt` / `branch` / `pr` は `null`                                                                                                                                              |
| `node dist/cli.js card show status-stage-counts` | frontmatter と、本文の `## アイデア` / `## 背景`                                                                                                                                                                 |
| チャットで「ボードを見せて」                     | ページの「アイデア（14）」に、起票の順で種類のラベルとタイトルと ID（先頭は `board-view-idea-link`）。7 枚目の `retro-decisions` の下に点線の区切り「ここから下はあとで考える」。判断待ちと AI 作業中は 0 のまま |

### 自分で 1 枚書く（任意）

チャットで次のように頼むと、アイデアの末尾に 1 枚足されます。ページを頼み直して、アイデアが 12 枚になることを確かめてください。

> 「ユーザは、status で中止のカードの枚数も見たい」というアイデアカードを、ID を status-aborted-count にして起票して。背景は、片付けたカードがどれだけあるかが分からないこと。

## 確認チェックリスト

- [ ] `node -v` が 24 以上、`gh auth status` がログイン済み
- [ ] `npm ci` と `npm run build` がエラーなく終わる
- [ ] `.ai-board/config.yaml` を sample から写して `repository` を書き換えても、`git status` に出ない（git に載らない）
- [ ] `store init` で、fork に `ai-board-data` ができ、`.ai-board/board.yaml` と `order.yaml` が入る（`main` は動かない）
- [ ] `status` が「GitHub: 接続済み」と判断待ち (0)・AI 作業中 (0) を出す
- [ ] 「ボードを見せて」で空のページが開く
- [ ] 「最初のアイデアカードを入れて」の後、`card list` が `status-stage-counts` を含む 14 件を返す
- [ ] 「ボードを見せて」を頼み直すと、アイデア（14）に 14 枚が出る
- [ ] （任意）自分で起票したカードがアイデアの末尾に付く
- [ ] （任意）別の PC で clone してビルドすると、`card list` で同じカードが見える
- [ ] （任意）2 台から同じカードに判断を書くと、どちらの判断も `card show` の `## レビュー` に残る

## 毎日の流れ

| やること                     | 方法                                                                                                                                                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 上流のコードの更新を取り込む | 初回だけ `git remote add upstream https://github.com/iepyon/ai-board.git`。以降は `git fetch upstream && git merge upstream/main`（`src/` が変わったら `npm run build`。`.ai-board/config.yaml` が消えたら sample から写し直す） |
| ボードの状態を見る           | `node dist/cli.js status` / `card list`                                                                                                                                                                                          |
| カードを起票する・判断を書く | チャットで頼む、または `ai-board card ...` / `decide ...`                                                                                                                                                                        |
| 機能修正を出す               | 普通の PR を `main` に出す                                                                                                                                                                                                       |

カードの書き込みは `ai-board-data` に自動で積まれるので、手元の `git status` には現れません。

## つまずいたとき

CLI は失敗すると、次にすることを 1 行で出します。下の表の「症状」は実際に出る文面です（パスなどは環境で変わります）。

| 症状（出る文面）                                                                    | 原因                                                                                                             | 対処                                                                                                                          |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `npm ci` で `EBADENGINE` の警告                                                     | Node が 24 より古い                                                                                              | Node 24 以上を入れて `npm ci` からやり直す                                                                                    |
| `…/dist/cli.js は HEAD のコミットより古い。ビルドし直してください`                  | `git pull` の後にビルドしていない                                                                                | `npm run build`                                                                                                               |
| `[ai-board] …/.ai-board/config.yaml がありません。GitHub とは連携しないで動きます…` | `config.yaml` を写していない。上流の取り込みや `git pull` で消えた（前の版は `config.yaml` を git に載せていた） | `cp .ai-board/config.yaml.sample .ai-board/config.yaml` で写し、`repository` を書き換える                                     |
| `置き場所が空です（.ai-board/board.yaml がありません）…`                            | `store init` を走らせていない                                                                                    | `node dist/cli.js store init`                                                                                                 |
| `置き場所は既に始まっています（board/meta があります）`                             | fork のときに「Copy the `main` branch only」を外して、上流の `ai-board-data` も付いてきた                        | そのまま `store seed` に進んでよい。上流のカードが入っているので、不要なら `ai-board-data` を消して `store init` からやり直す |
| `置き場所のリモート origin がこのリポジトリにありません…`                           | clone ではなく `git init` したリポジトリなど                                                                     | `git remote add origin <URL>` か、`config.yaml` の `store.remote` を直す                                                      |
| `置き場所の git の操作（fetch）に失敗しました: …`                                   | ネットワークに出られない・`origin` を読めない                                                                    | `git fetch origin` が通るか確かめる                                                                                           |
| `置き場所の git の操作（push）に失敗しました: …`                                    | `ai-board-data` に push できない（ブランチ保護・権限）                                                           | `ai-board-data` に PR 必須のブランチ保護を入れていないか確かめる                                                              |
| `置き場所への push が 3 回とも先を越されました…`                                    | ほかの人が続けて書いている                                                                                       | 少し待ってやり直す                                                                                                            |
| `GitHub: 使えません（gh の終了コード 4 で失敗した）`                                | `gh` にログインしていない                                                                                        | `gh auth login`                                                                                                               |
| `GitHub: 使えません（gh の終了コード 1 で失敗した）`                                | `github.repository` が存在しない・見られないリポジトリ                                                           | fork の `<you>/ai-board` に書き換える。`gh repo view <you>/ai-board` で見られるか確かめる                                     |
| `…/config.yaml の内容が不正です: …`                                                 | `config.yaml` の書き方の誤り（例: `repository: null`）                                                           | 連携しないなら `github:` の節ごと消す。値は `'owner/repo'` の文字列で書く                                                     |
| `ほかの ai-board が置き場所に書いています（…）`                                     | 別の CLI が同時に書いている                                                                                      | 少し待ってやり直す                                                                                                            |
| `置き場所の形の版（…）が、この CLI の版（…）と違うため読みません`                   | 手元の CLI か置き場所のどちらかが古い                                                                            | 置き場所の版が小さければ `node dist/cli.js store upgrade`（1 度だけ）。CLI の版が小さければ `git pull` して `npm run build`   |
| アイデアを入れたのに `status` が変わらない                                          | 人向けの `status` はアイデアを出さない（仕様）                                                                   | `card list` か「ボードを見せて」で確かめる                                                                                    |
| ページが古いまま・アイデアが 0 件のまま                                             | ページは頼んだ時点の写し                                                                                         | 「ボードを見せて」と頼み直す                                                                                                  |
| `main` に計画をマージしたのにマージ済みにならない                                   | コードの `main` を fetch し直していない                                                                          | `node dist/cli.js status` をもう一度打つ。`store.planBranch` を書き換えていないかも確かめる                                   |

自分の fork のカードを汚さずに試したいときは、試しの置き場所（手元の bare のリポジトリ）を `AI_BOARD_STORE` で指します。本物の置き場所には届きません。

```bash
STORE="$(mktemp -d)/store.git"
git init --quiet --bare --initial-branch=main "$STORE"
export AI_BOARD_STORE="$STORE"
node dist/cli.js store init
node dist/cli.js store seed
node dist/cli.js status && node dist/cli.js card list
```

## フィードバックの返し方

つまずいた箇所ごとに、次の 4 つを書いて依頼者に返してください。

1. どの手順か（チェックリストの項目）
2. OS と、`node -v` / `gh --version` / Claude Code の版
3. 出た文面をそのまま（チャットで頼んだなら、頼んだ文と Claude の返事）
4. 期待していた結果

この手順書の分かりにくい言い回しや足りない情報も、動作の不具合と同じく歓迎します。
