import type { CardId, PullRequestNumber } from '../../shared/schemas/common.js';
import type { ReviewGate } from './review.js';
import type { CardCategory } from './category.js';

// ============================================================
// カード — アイデアから マージ済み までを貫く唯一の join テーブル
// ============================================================

/**
 * カードは置き場所の `cards/<id>` の文書に対応する。frontmatter の項目と本文は `cards/<id>` に、
 * `## レビュー` の判断と着手は `log` の 1 件 1 文書に、`rank` は `order/order` にあり、
 * 読むときにこれらから組み立てる（`repositories/card-files.ts` の `assembleCard`）。
 *
 * `id` は不変で、`branch` / `pr` が進行に応じて後から埋まる。
 * カードは全ステージを通じて存在し続ける（マージ済みでも削除しない）ため、
 * アイデアメモ → 計画 → ブランチ → PR → マージ を 1 本の線でつなげる。
 *
 * 計画は `.ai-board/cards/<id>/plan.md` に同じ ID で置かれる。ID がディレクトリ名を
 * 決めるので、紐付けのためのフィールドは持たない。
 *
 * ステージそのものは保存しない。`startedAt` と本文のレビューログ、
 * および計画ファイル / レビュー要求の実態から純関数で導出する。
 */
export interface Card {
  readonly id: CardId;
  readonly title: string;
  /** ISO 8601 文字列 */
  readonly created: string;
  /** 人が探索の着手を指示した時刻。null ならアイデア列に留まる */
  readonly startedAt: string | null;
  /** 人が事前に「見ない」と宣言したゲート。AI はここで止まらない */
  readonly skipGates: readonly ReviewGate[];
  readonly branch: string | null;
  readonly pr: PullRequestNumber | null;
  /** 種類（ボード改修 / ハーネス整備 / リファクタリング）。null なら付いていない。表示のためだけで、ステージの導出には使わない */
  readonly category: CardCategory | null;
  /**
   * 並び順。小さいほど上に並ぶ。null なら `created` のエポックミリ秒とみなす
   * （`services/card-order.ts`）。優先度は人の判断であり、エージェントは書かない。
   */
  readonly rank: number | null;
  /** frontmatter を除いた Markdown 本文。レビューログと探索メモを含む */
  readonly body: string;
}
