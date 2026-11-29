import {
  COMPLETED_TASK_PATTERN,
  TASK_PATTERN,
  linesOutsideCodeBlocks,
} from '../models/plan-task.js';

// ============================================================
// 実装中の段（implement の手の中の区切り）
// ============================================================

/**
 * `implement` の手の中の区切り。どちらの段も本筋のセッションが `implement.md` で進める。
 *
 * - `task`: 未チェックのタスクがある
 * - `close`: 全部倒れている、または計画に `## 締め` の節がある（締め済み）
 *
 * 段はステージではない。列の導出（`stage-resolver.ts`）には使わない。
 */
export type ImplStep = 'task' | 'close';

/** 段の判定の入力。カードのブランチの計画の本文と、締め済み（`## 締め` の節がある）か */
export type ImplStepPlan =
  { readonly location: 'active'; readonly text: string } | { readonly location: 'closed' };

/** 締めの段が計画の末尾に足す節。archive へ移す代わりに、締め済みの印にする */
export const CLOSE_HEADING = '## 締め';

/** 計画に `## 締め` の節（コードブロックの外の、行全体がその見出しの行）があるか */
export function hasCloseSection(text: string): boolean {
  return linesOutsideCodeBlocks(text).some((line) => line.trimEnd() === CLOSE_HEADING);
}

/**
 * 計画から段を決める純関数。判定は `.claude/skills/board-loop/implement.md` の段の表と同じ順にする。
 *
 * | 計画の状態                       | 段      |
 * | -------------------------------- | ------- |
 * | `## 締め` の節がある（締め済み） | `close` |
 * | 未チェックのタスクがある         | `task`  |
 * | 全部倒れている                   | `close` |
 *
 * タスクは進捗バー（`plan.repository.ts` の `countTasks`）と同じく、`linesOutsideCodeBlocks` で
 * フェンスで囲んだコードブロックの中の行を外してから `TASK_PATTERN` で数える
 * （計画に書いたチェックボックスの例をタスクと数えないため。見分け方は `plan-task.ts`）。
 * タスクが 0 件の計画は「全部倒れている」と扱う。
 * どの節のチェックボックスもタスクとして数える（前の AI レビューが計画に書いた `## AI レビュー` 節の指摘も含む）。
 */
export function resolveImplStep(plan: ImplStepPlan): ImplStep {
  if (plan.location === 'closed') {
    return 'close';
  }

  return linesOutsideCodeBlocks(plan.text).some(isOpenTask) ? 'task' : 'close';
}

function isOpenTask(line: string): boolean {
  return TASK_PATTERN.test(line) && !COMPLETED_TASK_PATTERN.test(line);
}
