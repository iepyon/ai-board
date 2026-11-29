import type { Result } from '../../../shared/result.js';
import type { CardId } from '../../../shared/schemas/common.js';
import type { Card } from '../../models/card.js';
import type { CardCategory } from '../../models/category.js';
import type { CardRepository } from '../../repositories/card.repository.js';
import type { UpdateCardError } from '../../errors/card-errors.js';
import { err, ok } from '../../../shared/result.js';

// ============================================================
// 種類を書くユースケース
// ============================================================

export interface SetCardCategoryInput {
  readonly id: CardId;
  /** 書く種類。null なら外す */
  readonly category: CardCategory | null;
}

export type SetCardCategoryCommand = (
  input: SetCardCategoryInput
) => Promise<Result<Card, UpdateCardError>>;

/**
 * カードの `category` だけを書き換える。種類は人の判断ではないので、AI の口（`ai-board card category`）から書いてよい。
 * 入力が `category` しか持たないので、`startedAt` / `skipGates`（人の判断）はこの口からは書けない。
 * `## レビュー` にも何も足さない。
 */
export function createSetCardCategoryCommand(
  cardRepository: CardRepository
): SetCardCategoryCommand {
  return async ({ id, category }) => {
    const existing = await cardRepository.findById(id);
    if (!existing) {
      return err({ type: 'CardNotFound', id });
    }

    const updated: Card = { ...existing, category };
    const saved = await cardRepository.save(updated);
    if (!saved) {
      return err({ type: 'CardNotFound', id });
    }

    return ok(updated);
  };
}
