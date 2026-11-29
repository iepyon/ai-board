// ============================================================
// カードの種類 — 誰のための変更か
// ============================================================

/**
 * カードの種類の一覧。カードは 1 つまで持つ（持たなければ null）。
 *
 * - `board`: ボード改修。人がボードを見る・使う体験が変わる（ボードのページ、`status`、通知、記録、振り返り）
 * - `harness`: ハーネス整備。AI のループ・レビュー・品質ゲート・CI・スキルや権限など、AI が仕事を進める手順と足場が変わる
 * - `refactor`: リファクタリング。動きは変えず、コードの形だけ変える
 *
 * 一覧はボードごとに変えない（seed や export でカードを移したときに読めなくなるため）。
 * 種類は表示のためだけの項目で、ステージの導出と次の一手には使わない。
 */
export const CARD_CATEGORIES = ['board', 'harness', 'refactor'] as const;

export type CardCategory = (typeof CARD_CATEGORIES)[number];

export function isCardCategory(value: string): value is CardCategory {
  return (CARD_CATEGORIES as readonly string[]).includes(value);
}

const CATEGORY_LABELS: Readonly<Record<CardCategory, string>> = {
  board: 'ボード改修',
  harness: 'ハーネス整備',
  refactor: 'リファクタリング',
};

/**
 * 種類の人に読める名前。ボードのページのラベルにも使う。
 * ページ（`render.mjs`）は JSON の文字列をそのまま渡すので、一覧の外の値には undefined を返す
 */
export function categoryLabel(category: string): string | undefined {
  return isCardCategory(category) ? CATEGORY_LABELS[category] : undefined;
}
