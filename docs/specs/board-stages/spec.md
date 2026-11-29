# board-stages Specification

## Purpose

カードが今どの工程にいて、次に動くのが人か AI かを、カード・計画ファイル・GitHub の PR の
実態だけから決める。ステージという値はどこにも保存せず、常に導出の結果として与える。

## Requirements

### Requirement: ステージは保存せず導出する

システムは カードのステージを保存 SHALL NOT、3 つの実態（カード・計画ファイル・
GitHub の PR）から毎回導出しなければならない (MUST)。

同じ実態に対しては常に同じステージを返さなければならない (MUST)。

#### Scenario: 同じ実態からは同じステージが出る

- **WHEN** カードの内容と計画ファイルと PR の状態が変わらないまま、ボードを 2 回取得する
- **THEN** 2 回とも同じステージが返る

#### Scenario: ステージを指定する入力口が無い

- **WHEN** `ai-board card` や `ai-board decide` でステージを直接指定しようとする
- **THEN** そのような入口はどの CLI にも無く、使い方の誤りとして拒否される

### Requirement: 6 段のステージ

システムは カードを次の 6 つのステージのいずれか 1 つに割り当てなければならない (MUST)。
並びはそのまま進行度を表す。

`idea` → `planning` → `plan-review` → `impling` → `pr` → `merged`

このうち `plan-review` / `pr` は人の判断を待つゲートであり、
`planning` / `impling` は AI が自走する工程である。
`plan-review` では計画を読み、`pr` では AI が PR の本文に書いた動作確認の結果を読み、必要なら実装を動かし、コードの差分を読む。

#### Scenario: 進行度の順序

- **WHEN** 2 つのステージの進行度を比べる
- **THEN** 上の並びで後ろにあるほうが進んでいると判定される

#### Scenario: 廃止した列は存在しない

- **WHEN** ボードが返すステージの一覧を見る
- **THEN** `exploring` / `explore-review` / `verifying` はどこにも現れない

### Requirement: 最も進んだステージが勝つ

システムは 複数の条件が同時に成り立つとき、最も進んだステージを採用しなければならない (MUST)。

#### Scenario: 着手済みで PR も Ready になっている

- **WHEN** カードに着手時刻が記録されており、かつ PR が open で Draft でない
- **THEN** ステージは `pr` になる

### Requirement: アイデアと計画提案中は人の着手指示で決まる

システムは カードに着手時刻が記録されていなければ `idea`、記録されていれば
`planning` を返さなければならない (MUST)。ただしより進んだ条件が成り立つ場合はそちらが優先される。

着手時刻は人だけが記録できる (MUST)。AI エージェントはこれを記録 SHALL NOT。

#### Scenario: 着手が指示されていない

- **WHEN** カードに着手時刻が無く、レビュー記録も計画ファイルも PR も無い
- **THEN** ステージは `idea` になる

#### Scenario: 着手が指示された

- **WHEN** カードに着手時刻が記録され、他に何も無い
- **THEN** ステージは `planning` になる

#### Scenario: 計画が差し戻されても着手時刻は残る

- **WHEN** 着手時刻のあるカードで plan ゲートの最新の記録が差し戻しである
- **THEN** ステージは `planning` に戻る

### Requirement: 計画レビューは計画の成果物の存在で立つ

システムは 計画の成果物があり、かつ plan ゲートが未提出か人の判断待ちのとき
`plan-review` を返さなければならない (MUST)。
plan ゲートが通過済み・差し戻し中・保留中のときは `plan-review` を返しては SHALL NOT。

計画の成果物とは、次のどちらかである。

- open で Draft の PR。AI は計画をコミットした時点で Draft の PR を出す。計画ファイル（`.ai-board/cards/<id>/plan.md`）はそのブランチにあり、main にはマージまで入らないので、Draft の PR を計画の成果物として扱う
- GitHub が未設定のボードでは、カードのブランチの計画ファイル（`cards/<id>/plan.md`）。PR が無いためである

GitHub があるボードでは、カードのブランチの計画ファイルを読んでは SHALL NOT（Draft の PR を出す前のコミットの時点で計画レビューが立ち、`status` のたびに git を走らせるため）。
main の計画はマージ済みの印になったので、「計画ファイルがあるだけで計画レビューが立つ」保険は、GitHub が未設定のボードのブランチの計画だけになる。

plan ゲートのレビュー記録が 1 件も無い場合も `plan-review` を返さなければならない (MUST)。
成果物が存在する事実を正とし、記録の欠落によって人待ちを取りこぼさないためである。

#### Scenario: 計画の Draft の PR が出た

- **WHEN** カードに open で Draft の PR が紐付き、plan ゲートの記録が無い
- **THEN** ステージは `plan-review` になる

#### Scenario: GitHub が未設定のボードで、計画がカードのブランチにだけある

- **WHEN** `config.yaml` に `github:` が無く、コードの main（`store.planBranch`）に計画ファイルは無いが、カードのブランチに `.ai-board/cards/<id>/plan.md` があり、plan ゲートの記録が提出である
- **THEN** ステージは `plan-review` になる

#### Scenario: AI が差し戻された計画を直しきれずに止まった

- **WHEN** カードに Draft の PR があり、plan ゲートの最新の記録が保留である
- **THEN** ステージは `planning` のままである（止まりは board-hold の仕様で示す）

### Requirement: 実装中はタスクの進捗で分かれない

システムは plan ゲートが通過済みのとき `impling` を返さなければならない (MUST)。

タスクの進捗を独立したステージとして扱っては SHALL NOT。AI レビューは実装中の
内部工程であり、人が次に見るのは PR であってタスクの消化状況ではないためである。
進捗はカード上の表示としてのみ示す。AI レビューは PR を Ready にする前に済ませる。
AI レビューの指摘のうち直すものは、計画の末尾の `## AI レビュー` 節にチェックボックスで書かれ、
タスクと同じく進捗に数えられる。レビュー済みかどうかを表す状態やステージは持たない。

#### Scenario: タスクに未完がある

- **WHEN** 計画が承認済みで、タスクが 10 件中 3 件完了である
- **THEN** ステージは `impling` になる

#### Scenario: タスクを全部倒した

- **WHEN** 計画が承認済みで、タスクが 10 件中 10 件完了し、PR はまだ無い
- **THEN** ステージは `impling` のままである

#### Scenario: AI レビューの直す指摘が残っている

- **WHEN** 計画が承認済みで、タスクは全部完了し、`## AI レビュー` 節の直す指摘が 2 件未完である
- **THEN** ステージは `impling` のままである

#### Scenario: タスクがまだ無い

- **WHEN** 計画が承認済みで、タスクが 0 件である
- **THEN** ステージは `impling` になる

### Requirement: 廃止した verify ゲートの記録はステージに効かない

システムは カードに残る廃止した verify ゲートの記録と、`skipGates` に残る `verify` を、ステージの導出に使っては SHALL NOT（card-review-log）。

### Requirement: レビュー後の修正は PR 中のバッジで示す

システムは `pr` のカードで、PR の最新のコミットが最新のレビューコメントより新しいとき、
そのカードを再レビュー待ちとして示さなければならない (MUST)。
これは独立したステージとしては扱わない (MUST NOT)。

#### Scenario: 指摘のあとに修正が push された

- **WHEN** PR が Ready で open であり、最新コミットの時刻がレビューコメントの時刻より新しい
- **THEN** ステージは `pr` のままで、再レビュー待ちであることが示される

#### Scenario: レビューコメントがまだ無い

- **WHEN** PR が Ready で open であり、レビューコメントが 1 件も無い
- **THEN** 再レビュー待ちとしては示されない

### Requirement: PR 中とマージ済みは PR と main の計画で決まる

システムは PR が open で Draft でない（Ready の）とき `pr`、PR がマージされたか、コードの main（`store.planBranch`、既定 `main`）に `.ai-board/cards/<id>/plan.md` があるとき `merged` を返さなければならない (MUST)。
main の計画は、作業ツリーではなく、fetch した参照から読まなければならない (MUST)。置き場所が専用ブランチなら `store.planBranch` を取る専用の参照（`refs/ai-board/plan-main`）、置き場所が `store.planBranch` と同じブランチなら置き場所の参照から読む（board-store）。
メインのチェックアウトがほかのブランチにいても、そのブランチの計画でマージ済みに見えてはならないためである。
取れなければ警告して計画を読み飛ばし、ボード全体を止めては SHALL NOT。
計画の時刻は、その参照で計画ファイルを最後に変えたコミットの時刻としなければならない (MUST)。
open でも Draft の PR は `pr` を立てない。計画の成果物か、実装中の PR だからである。
計画はカードのブランチに載り、main にはマージでだけ入るので、main の計画をマージ済みの印に使う。
AI は実装と AI レビューを終えたら、動かした証拠を PR の本文に書き、計画の末尾に `## 締め` の節を足して PR を Ready にする。

#### Scenario: PR が Ready で出ている

- **WHEN** カードに紐付いた PR が open で Draft でない
- **THEN** ステージは `pr` になる

#### Scenario: PR が Draft のまま

- **WHEN** 計画が承認済みで、カードに紐付いた PR が open で Draft である
- **THEN** ステージは `pr` にならず、`impling` になる

#### Scenario: PR がマージされた

- **WHEN** カードに紐付いた PR がマージされている
- **THEN** ステージは `merged` になる

#### Scenario: 計画が main に入った

- **WHEN** fetch した `store.planBranch` の参照に `.ai-board/cards/<id>/plan.md` がある
- **THEN** ステージは `merged` になる

#### Scenario: メインのチェックアウトがほかのブランチにいる

- **WHEN** メインのチェックアウトがカードのブランチにいて、作業ツリーに `.ai-board/cards/<id>/plan.md` があるが、fetch した `store.planBranch` の参照には無い
- **THEN** ステージは `merged` にならない
