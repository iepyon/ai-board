# card-category Specification

## Purpose

カードに付ける種類（ボード改修 / ハーネス整備 / リファクタリング）を、誰が書き、どこに出すかを定める。種類はステージの導出に使わない。

## Requirements

### Requirement: カードは種類を 1 つまで持つ

システムはカードの種類として `board` / `harness` / `refactor` のどれか 1 つか、未設定（null）だけを受け付けなければならない (MUST)。
決めた一覧の外の値を書いては SHALL NOT。種類の無いカードは今までどおり読めなければならない (MUST)。

#### Scenario: 種類を付けて起票する

- **WHEN** `ai-board card create --title <t> --category harness` で起票する
- **THEN** カードの種類は `harness` になり、`card show` の frontmatter に `category: harness` が出る

#### Scenario: 一覧に無い種類を渡す

- **WHEN** `ai-board card create --title <t> --category docs` で起票しようとする
- **THEN** 起票は拒まれ、受け付ける値の一覧が出て、カードは増えない

#### Scenario: 種類の無いカード

- **WHEN** 種類を付ける前に作ったカードを読む
- **THEN** カードは読め、種類は null になる

### Requirement: 種類は AI のカードの口から書ける

システムは種類の書き込みを `ai-board card` の口（起票と `card category`）で受け付けなければならない (MUST)。
種類は人の判断ではないので、`## レビュー` には何も書いては SHALL NOT。ステージの導出と次の一手に種類を使っては SHALL NOT。

#### Scenario: 起票の後で種類を変える

- **WHEN** `ai-board card category <id> refactor` を実行する
- **THEN** カードの種類は `refactor` になり、`## レビュー` とステージは変わらない

#### Scenario: 種類を外す

- **WHEN** `ai-board card category <id> --clear` を実行する
- **THEN** カードの種類は null になる

#### Scenario: seed から起票する

- **WHEN** seed のファイルの frontmatter に `category: board` があり、`ai-board card seed --from <dir>` で起票する
- **THEN** 起票したカードの種類は `board` になる

### Requirement: 種類をボードに出す

システムは `ai-board status --json` の `cards[]` と `ideas[]` のカードの行に `category` を出さなければならない (MUST)。
ボードのページはアイデアに種類のラベル（ボード改修 / ハーネス整備 / リファクタリング）を出し、アイデアの並び順は変えては SHALL NOT。

#### Scenario: 種類の付いたアイデア

- **WHEN** 種類が `harness` のアイデアカードがあり、`status --json` を読む
- **THEN** `ideas[]` のそのカードの行に `"category": "harness"` が出る

#### Scenario: 種類の無いアイデア

- **WHEN** 種類の無いアイデアカードがある
- **THEN** `ideas[]` のそのカードの行は `"category": null` になり、ボードのページではラベルを出さない
