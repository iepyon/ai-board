import { describe, expect, it } from 'vitest';
import type { StoreConfig } from '../config.js';
import { missingBaseError } from '../git-branch-check.js';

const store = (overrides: Partial<StoreConfig>): StoreConfig => ({
  remote: 'origin',
  branch: 'ai-board-data',
  planBranch: 'main',
  branchRemote: 'origin',
  ...overrides,
});

describe('missingBaseError', () => {
  it('置き場所が専用ブランチなら、コードの store.planBranch を取れないエラーにする', () => {
    expect(missingBaseError(store({}))).toEqual({
      type: 'PlanBranchUnavailable',
      remote: 'origin',
      branch: 'main',
    });
  });

  it('置き場所が store.planBranch と同居なら、置き場所が無いエラーにする', () => {
    expect(missingBaseError(store({ branch: 'main' }))).toEqual({ type: 'StoreNotFetched' });
  });
});
