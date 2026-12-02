import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { locateWorktree } from './git-worktree.js';
import { isRemoteName } from './git-document-store.js';

// ============================================================
// ai-board の設定
// ============================================================

export const BOARD_DIR = '.ai-board';
/** 各自の設定。git に載せず、`CONFIG_SAMPLE_FILE` から写す */
export const CONFIG_FILE = 'config.yaml';
/** git に載せる設定のひな形。fork したらこれを `CONFIG_FILE` へ写して書き換える */
export const CONFIG_SAMPLE_FILE = 'config.yaml.sample';
/** git に載せない各自のファイル（PR の控え・ループの記録・ロック・ボードの HTML）を置くディレクトリ（`sharedBoardDir` の下） */
export const LOCAL_DIR = 'local';
/**
 * 置き場所のリモートの代わりに使う git のリポジトリ（`git init --bare` したもの）のパスを明示する環境変数。
 * 共有のカードを汚さずに試すときに使う。手元のファイルもそのパスの隣の `<パス>.local/` に置く
 */
export const STORE_ENV = 'AI_BOARD_STORE';
/** 置き場所のリモートとブランチの既定。カードのデータは、コードの変更と履歴が交わらない専用のブランチに置く */
export const DEFAULT_STORE_REMOTE = 'origin';
export const DEFAULT_STORE_BRANCH = 'ai-board-data';
/** マージ済みの計画（`.ai-board/cards/<id>/plan.md`）を読む、コードのリポジトリのブランチの既定 */
export const DEFAULT_PLAN_BRANCH = 'main';

/** GitHub は API パスが owner/repo 固定なので数値 id を受ける意味が無い */
const GitHubConfigSchema = z.object({
  repository: z.string().regex(/^[^/\s]+\/[^/\s]+$/, 'repository は owner/repo の形式で書く'),
});

/** git の引数として読まれないよう、`-` で始まる値を拒む */
const GitValueSchema = (name: string) =>
  z
    .string()
    .min(1)
    .regex(/^[^-\s][^\s]*$/, `${name} は空白を含まず、- で始まらない値にする`);

/**
 * ブランチの名前（`git check-ref-format --branch` の主な決まり）。fetch の refspec（`+refs/heads/<branch>:…`）に埋め込むので、
 * `:`・`..`・`~^?*[\\`・空白・制御文字を含むもの、`-`・`/` で始まるもの、`/`・`.`・`.lock` で終わるもの、`@{` を含むものを拒む
 */
const BranchNameSchema = (name: string) =>
  z
    .string()
    .min(1)
    .refine((value) => isValidBranchName(value), {
      message: `${name} は git のブランチの名前にする（: や .. や空白を含めない）`,
    });

/** ブランチの名前に使えない文字（空白・制御文字・`:~^?*[\\`） */
const FORBIDDEN_BRANCH_CHARS = /[\s:~^?*[\\]/;

/** ブランチの名前に使えない並び */
const FORBIDDEN_BRANCH_PARTS = ['..', '@{', '//'];

function isValidBranchName(name: string): boolean {
  if (FORBIDDEN_BRANCH_CHARS.test(name) || hasControlChar(name)) return false;
  if (FORBIDDEN_BRANCH_PARTS.some((part) => name.includes(part))) return false;
  if (/^[-/]/.test(name) || /(\/|\.|\.lock)$/.test(name)) return false;
  return !name.split('/').some((part) => part.startsWith('.'));
}

function hasControlChar(text: string): boolean {
  return [...text].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f;
  });
}

/** 置き場所。git のリポジトリの 1 つのブランチの `.ai-board/` */
const StoreConfigSchema = z.object({
  remote: GitValueSchema('store.remote').nullable().optional(),
  branch: BranchNameSchema('store.branch').nullable().optional(),
  /** マージ済みの計画を読む、コードのリポジトリのブランチ。置き場所と別のブランチのときだけ効く */
  planBranch: BranchNameSchema('store.planBranch').nullable().optional(),
});

const ConfigFileSchema = z.object({
  github: GitHubConfigSchema.optional(),
  store: StoreConfigSchema.optional(),
});

/**
 * レビュー要求の取得先。
 *
 * アクセストークンは持たない。認証は gh CLI に委ねる。
 */
export interface ForgeConfig {
  readonly kind: 'github';
  readonly owner: string;
  readonly repo: string;
}

export interface BoardPaths {
  /** 対象プロジェクトのルート */
  readonly root: string;
  /** .ai-board/ */
  readonly boardDir: string;
  /**
   * git に載らない各自のファイルを置く .ai-board/。
   * リンクされたワークツリーではメインのチェックアウトのもの、それ以外は `boardDir` と同じ
   */
  readonly sharedBoardDir: string;
  /** git を走らせるリポジトリ（メインのチェックアウト。`sharedBoardDir` の親） */
  readonly repoDir: string;
  /** git に載せない各自のファイルのディレクトリ。既定は `sharedBoardDir` の下の local/ */
  readonly localDir: string;
  /** `AI_BOARD_STORE` で指した置き場所のリポジトリ。指していなければ null */
  readonly storeOverride: string | null;
}

export interface AppConfig {
  readonly paths: BoardPaths;
  /** 取得先が未設定なら null（ボードはカードと計画ファイルだけで動く） */
  readonly forge: ForgeConfig | null;
  /** カードの置き場所（git のリモートとブランチ） */
  readonly store: StoreConfig;
}

export interface StoreConfig {
  /** リモートの名前か、リポジトリのパス・URL（`AI_BOARD_STORE` を指せばそのパス） */
  readonly remote: string;
  readonly branch: string;
  /**
   * マージ済みの計画を読む、コードのリポジトリのブランチ（`store.planBranch`、既定 `main`）。
   * 置き場所と同じリモート・同じブランチなら、置き場所の先頭から読む（`plansLiveInStore`）
   */
  readonly planBranch: string;
  /**
   * カードのブランチを追う、コードのリポジトリのリモートの名前（`store.remote`、既定 `origin`）。
   * `AI_BOARD_STORE` で置き場所を差し替えても、カードのブランチはこのリモートにある
   */
  readonly branchRemote: string;
}

/**
 * 置き場所を決める。
 *
 * 計画ファイルは git でブランチに乗るので `root` の下を読む。
 * データのワークツリーは git の作業ツリーとしては各自のものなので、リンクされたワークツリーでは
 * メインのチェックアウトのものを使う。全ワークツリーで 1 つのバックログを共有するため。
 */
export function resolvePaths(root: string, env: NodeJS.ProcessEnv = process.env): BoardPaths {
  const absoluteRoot = path.resolve(root);
  const boardDir = path.join(absoluteRoot, BOARD_DIR);
  const sharedBoardDir = resolveSharedBoardDir(absoluteRoot, boardDir);
  const storeFromEnv = env[STORE_ENV] ?? '';

  const storeOverride = storeFromEnv !== '' ? path.resolve(storeFromEnv) : null;

  return {
    root: absoluteRoot,
    boardDir,
    sharedBoardDir,
    repoDir: path.dirname(sharedBoardDir),
    localDir:
      storeOverride !== null ? `${storeOverride}.local` : path.join(sharedBoardDir, LOCAL_DIR),
    storeOverride,
  };
}

function resolveSharedBoardDir(root: string, boardDir: string): string {
  const location = locateWorktree(root);

  switch (location.kind) {
    case 'linked':
      return path.join(location.mainRoot, BOARD_DIR);
    case 'standalone':
      return boardDir;
    case 'unresolved':
      // ボードが開かないより、ワークツリーの下のデータで開く方が良い
      console.warn(
        `[ai-board] メインのチェックアウトを求められないため、${boardDir} の下の手元のファイルを使います: ${location.reason}`
      );
      return boardDir;
  }
}

/**
 * 設定を読み込む。
 *
 * config.yaml は git に載せず、各自が git に載せた `config.yaml.sample` から写して `github.repository` を書き換える。
 * 上流のコードを取り込んでも fork の設定とぶつからず、`main` へのコミットも要らないようにするためである。
 * git に載らないので、リンクされたワークツリーには無い。手元のファイルと同じく、
 * メインのチェックアウトの `.ai-board/config.yaml`（`sharedBoardDir`）から読む。
 * 置き場所は書かなければ `origin` の `ai-board-data`。
 *
 * 設定ファイルが無い、取得先のセクションが無いのいずれの場合も
 * 連携は無効になるだけでエラーにはしない。ただし sample があるのに config.yaml が無いのは写し忘れなので、警告する。
 */
export function loadConfig(root: string, env: NodeJS.ProcessEnv = process.env): AppConfig {
  const paths = resolvePaths(root, env);
  const configPath = path.join(paths.sharedBoardDir, CONFIG_FILE);

  let raw: unknown = {};
  if (fs.existsSync(configPath)) {
    raw = parseYaml(fs.readFileSync(configPath, 'utf-8')) ?? {};
  } else if (fs.existsSync(path.join(paths.sharedBoardDir, CONFIG_SAMPLE_FILE))) {
    console.warn(
      `[ai-board] ${configPath} がありません。GitHub とは連携しないで動きます。` +
        `cp ${BOARD_DIR}/${CONFIG_SAMPLE_FILE} ${BOARD_DIR}/${CONFIG_FILE} で写し、github.repository を自分の fork にしてください` +
        `（連携しないなら github: の無い ${CONFIG_FILE} を置けば、この警告は消えます）`
    );
  }

  const parsed = ConfigFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `${configPath} の内容が不正です: ${parsed.error.issues.map((i) => i.message).join(', ')}`
    );
  }

  return {
    paths,
    forge: toForgeConfig(parsed.data),
    store: toStoreConfig(paths, parsed.data.store),
  };
}

function toStoreConfig(
  paths: BoardPaths,
  store: z.infer<typeof StoreConfigSchema> | undefined
): StoreConfig {
  return {
    remote: paths.storeOverride ?? store?.remote ?? DEFAULT_STORE_REMOTE,
    branch: store?.branch ?? DEFAULT_STORE_BRANCH,
    planBranch: store?.planBranch ?? DEFAULT_PLAN_BRANCH,
    branchRemote: branchRemoteOf(store?.remote),
  };
}

/**
 * マージ済みの計画が置き場所のブランチの中にあるか。
 * 置き場所がコードと同じリモートの同じブランチ（カードをコードの `main` に同居させる形）のときだけ真。
 * 偽のときは、コードのリポジトリの `planBranch` から読む（`git-plan-tree.ts` の `resolvePlanCommit`）
 */
export function plansLiveInStore(store: StoreConfig): boolean {
  return store.remote === store.branchRemote && store.branch === store.planBranch;
}

/**
 * カードのブランチを追うリモートの名前。`store.remote` がリモートの名前ならそれ、パスや URL なら既定（`origin`）。
 * `refs/remotes/<名前>/` に埋め込むので、名前でない値は使わない
 */
function branchRemoteOf(remote: string | null | undefined): string {
  return remote !== null && remote !== undefined && isRemoteName(remote)
    ? remote
    : DEFAULT_STORE_REMOTE;
}

function toForgeConfig(data: z.infer<typeof ConfigFileSchema>): ForgeConfig | null {
  if (data.github !== undefined) {
    const [owner, repo] = data.github.repository.split('/');
    // スキーマの正規表現が owner/repo を保証しているが、型の上では undefined を取り得る
    if (owner !== undefined && repo !== undefined) {
      return { kind: 'github', owner, repo };
    }
  }

  return null;
}
