---
id: restore-ci
title: 開発者と AI エージェントは、外した CI を戻し、PR ごとに品質ゲートとカバレッジを自動で確かめたい
created: '2026-12-02T22:59:46.168Z'
skipGates: []
branch: null
pr: null
category: harness
---

## アイデア

一旦外した CI を、使える形で戻す。戻すのは次のまとまりで、どこまで戻すかは着手のときに決める。

- **GitHub Actions のワークフロー。** `.github/workflows/ci.yml` で `npm ci`・`typecheck`・`lint`・`format:check`・`test:coverage`・`build` を走らせる。PR と main への push で走らせるか、手で起動したときだけにするか
- **`ai-board pr checks`。** PR の最新コミットのチェック（`check-runs` と Commit Status API）を引いてまとめ、`--wait` で終わるまで待つコマンド
- **ループの締めの段で CI を確かめる手順。** `implement.md` の締めの段（赤なら 2 回まで直す・`pending` や読めないときは止まる）、`fix-pr.md` の push の後の確かめ、PR の本文の表の CI の行
- **文書。** CLAUDE.md の品質ゲートの節、REVIEW.md の「報告しないこと」、README・`docs/reference.md`、ADR 0005 / 0016 の CI の扱い

## 背景

2026-11-29、人の依頼で CI の機能を全部外した（ワークフロー・`pr checks`・ループの CI の確かめ・文書）。
それまでも GitHub の支払い・使用上限の問題でジョブが起動しないため、CI は PR と main への push では走らせず、手で起動したときだけにしていた。
PR で走るチェックが無いので、締めの段の `pr checks` は毎回 `none` を返すだけになっていた。
外した形は、外したときの PR の差分（`git log --grep "CI の機能を外す"`）から読める。戻すときはそこから起こせる。

## 論点

- Actions の使用量の問題は解けたか（解けていなければ、別の CI のサービスか、手元のゲートのままか）
- 締めの段で CI を待つか（待つぶん締めが長くなる。ADR 0005 の「CI が赤のまま人の番にならない」を戻すか）
- カバレッジの閾値（`test:coverage`）とビルド（`build`）を、手元のゲートか締めの段に入れるか。CI を外した今は、ループのどの手もこの 2 つを走らせず、崩れに気づけない（PR #122 の `/code-review` の指摘。2026-11-29 に、このカードで決めることにした）
