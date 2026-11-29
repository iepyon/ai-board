import { err, isErr, ok, type Result } from '../shared/result.js';
import { describeCliError, type CliRunner } from './cli-runner.js';
import { plansLiveInStore, type StoreConfig } from './config.js';
import { gitIn } from './git-objects.js';

// ============================================================
// カードのブランチが置き場所のファイルを変えていないかの検査
// ============================================================

export type BranchCheckError =
  /** ブランチが無い・コミットとして読めない */
  | { readonly type: 'BranchNotFound'; readonly branch: string }
  /** 置き場所の先頭が無い（置き場所のブランチがまだ無い） */
  | { readonly type: 'StoreNotFetched' }
  /** 置き場所が専用ブランチで、比べる相手のコードの `store.planBranch` を fetch できなかった */
  | { readonly type: 'PlanBranchUnavailable'; readonly remote: string; readonly branch: string }
  /** git の操作が失敗した */
  | { readonly type: 'BranchCheckFailed'; readonly message: string };

/**
 * 比べる相手の先頭が取れなかったときのエラーを、置き場所の形で見分ける。
 * 置き場所が `store.planBranch` と同居なら相手は置き場所の先頭なので「置き場所が無い」、
 * 専用ブランチなら相手はコードの `store.planBranch` なので「それを取れない」にする（`store init` を促さない）。
 */
export function missingBaseError(store: StoreConfig): BranchCheckError {
  return plansLiveInStore(store)
    ? { type: 'StoreNotFetched' }
    : { type: 'PlanBranchUnavailable', remote: store.branchRemote, branch: store.planBranch };
}

/**
 * 比べる相手（`storeHead`。コードの `store.planBranch` の先頭で、置き場所が同じブランチなら置き場所の先頭。
 * `resolvePlanCommit` が決める）と `branch` の分岐点から `branch` までの差分（`git diff --name-only <相手>...<branch>`）の
 * うち、置き場所のファイルを返す。置き場所が専用ブランチのときは、カードのブランチと共通の祖先が無いので、置き場所の先頭とは比べない。
 *
 * コミットごとには見ない。main を取り込んだマージのコミットは、取り込んだ置き場所のファイルの変更を含むが、
 * 分岐点からの差分には出ないので、誤って止めない。
 * `branch` は人や AI が書く値なので、オプションとして読まれないよう `--end-of-options` の後に置く。
 */
export async function changedStoreFiles(options: {
  readonly runner: CliRunner;
  readonly repoDir: string;
  readonly storeHead: string | null;
  readonly branch: string;
  readonly isStoreFile: (filePath: string) => boolean;
}): Promise<Result<readonly string[], BranchCheckError>> {
  if (options.storeHead === null) return err({ type: 'StoreNotFetched' });
  const git = gitIn(options.runner, options.repoDir);

  const branch = await git([
    'rev-parse',
    '--verify',
    '--quiet',
    '--end-of-options',
    `${options.branch}^{commit}`,
  ]);
  if (isErr(branch)) return err({ type: 'BranchNotFound', branch: options.branch });

  const diff = await git([
    'diff',
    '--name-only',
    // 名前の変更は移動先だけを出すので、置き場所のファイルを外へ移したのを見逃さないよう、消した側も出させる
    '--no-renames',
    '-z',
    `${options.storeHead}...${branch.value.trim()}`,
  ]);
  if (isErr(diff)) return err({ type: 'BranchCheckFailed', message: describeCliError(diff.error) });

  return ok(
    diff.value
      .split('\0')
      .filter((name) => name !== '' && options.isStoreFile(name))
      .sort()
  );
}
