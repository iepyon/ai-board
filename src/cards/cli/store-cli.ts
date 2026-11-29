import { parseSeedOrder, seedDividerPosition } from './seed-cards.js';
import { describeCardError } from '../presenters/card-messages.js';
import type { StoreCliParts } from '../composition.js';
import { STORE_VERSION } from '../../infrastructure/document-store.js';
import { isErr, type Result } from '../../shared/result.js';
import type { StoreError } from '../../infrastructure/document-store.js';
import type { BranchCheckError } from '../../infrastructure/git-branch-check.js';
import { describeStoreError } from '../../infrastructure/store-messages.js';

// ============================================================
// ai-board store — git の置き場所を始める・seed を入れる・カードのブランチを検査する
// ============================================================

/**
 * カードの置き場所は、git の置き場所のブランチ（既定は `origin` の `ai-board-data`）の `.ai-board/` のファイルにある。
 * カードの読み書きは `ai-board card` / `decide` が直接 push するので、ここには置き場所そのものの準備と検査だけを置く。
 *
 * - `init`: 空の置き場所に最初の文書（`board.yaml` と空の並び順）を書く
 * - `upgrade`: 古い版の置き場所の形の版（`board.yaml` の version）を今の版へ上げる。カードには触らない
 * - `seed`: seed のファイルから、まだ無いカードを起票する（`ai-board card seed` と同じ）。
 *   起票の後、`order.txt` に区切り線の印（`---`）があり、置き場所の区切り線がまだ置かれていなければ、その位置に置く
 * - `check-branch`: カードのブランチが置き場所のファイルを変えていないかを確かめる。ループは push の前に走らせる
 *
 * カードの書き込みの口（AI に許す usecase）はここに無い。
 */
export const STORE_USAGE = `使い方: ai-board store <command> [--root <path>]

カードの置き場所（git の置き場所のブランチの .ai-board/）を始め、カードのブランチを検査する。

Commands:
  init                  空の置き場所に最初の文書（.ai-board/board.yaml と order.yaml）を書いて push する
  upgrade               置き場所の形の版（.ai-board/board.yaml の version）を、この CLI の版へ上げて push する
                        （CLI を更新して「形の版が違う」と出たときに 1 度だけ打つ。カードの中身は書き換えない）
  seed [--from <dir>]   seed のファイル（既定は .ai-board/seed/）から、まだ無いカードを起票する
                        （ai-board card seed と同じ）。<dir>/order.txt に区切り線の印（---）の行があれば、
                        区切り線がまだ置かれていない置き場所に限り、起票の後にその位置へアイデアの区切り線を置く
  check-branch <branch> 置き場所のブランチとの分岐点から <branch> までに、置き場所のファイル
                        （board.yaml・order.yaml・cards/<id>/card.md・cards/<id>/log/）の変更があれば
                        並べて 1 で終わる（計画 cards/<id>/plan.md の変更は通す）
`;

export interface StoreCliDependencies {
  /** 置き場所を始める。既にあれば `StoreAlreadyInitialized` */
  readonly initialize: () => Promise<Result<void, StoreError>>;
  /** 置き場所の形の版を今の版へ上げる。既に今の版なら `current` */
  readonly upgrade: () => Promise<Result<'upgraded' | 'current', StoreError>>;
  /** `seed` を `ai-board card seed --from <dir>` に渡す */
  readonly runSeed: (dir: string) => Promise<number>;
  /** `seed` の既定のディレクトリ */
  readonly seedDir: string;
  /** `seed` のディレクトリの起票する順のファイル（`order.txt`）を読む。無ければ null */
  readonly readSeedOrder: (dir: string) => Promise<Result<string | null, string>>;
  /** seed の区切り線を置く。既に置かれていれば動かさない */
  readonly placeSeedDivider: StoreCliParts['placeSeedDivider'];
  /** 置き場所を読み込んでから、`branch` が変えた置き場所のファイルを返す */
  readonly checkBranch: (
    branch: string
  ) => Promise<Result<readonly string[], StoreError | BranchCheckError>>;
}

export interface StoreCliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

const COMMANDS = ['init', 'upgrade', 'seed', 'check-branch'] as const;
type StoreCommand = (typeof COMMANDS)[number];

export function isStoreCommand(value: string | undefined): value is StoreCommand {
  return value !== undefined && (COMMANDS as readonly string[]).includes(value);
}

function isHelp(command: string | undefined, rest: readonly string[]): boolean {
  return (
    command === undefined ||
    command === '--help' ||
    command === '-h' ||
    rest.includes('--help') ||
    rest.includes('-h')
  );
}

export async function runStoreCli(
  argv: readonly string[],
  deps: StoreCliDependencies,
  io: StoreCliIo
): Promise<number> {
  const [command, ...rest] = argv;
  if (isHelp(command, rest)) {
    io.stderr(STORE_USAGE);
    return 0;
  }
  if (!isStoreCommand(command)) {
    io.stderr(`不明なコマンドです: ${String(command)}\n${STORE_USAGE}`);
    return 1;
  }

  switch (command) {
    case 'init':
      return rest.length > 0 ? fail(io, `不明な引数です: ${rest.join(' ')}`) : runInit(deps, io);
    case 'upgrade':
      return rest.length > 0 ? fail(io, `不明な引数です: ${rest.join(' ')}`) : runUpgrade(deps, io);
    case 'seed':
      return runSeed(rest, deps, io);
    case 'check-branch':
      return runCheckBranch(rest, deps, io);
  }
}

async function runInit(deps: StoreCliDependencies, io: StoreCliIo): Promise<number> {
  const result = await deps.initialize();
  if (isErr(result)) return fail(io, describeStoreError(result.error));
  io.stdout('置き場所を始めました（.ai-board/board.yaml と order.yaml を push しました）\n');
  return 0;
}

async function runUpgrade(deps: StoreCliDependencies, io: StoreCliIo): Promise<number> {
  const result = await deps.upgrade();
  if (isErr(result)) return fail(io, describeStoreError(result.error));
  io.stdout(
    result.value === 'current'
      ? '置き場所の形の版は既にこの CLI の版です（何も書きませんでした）\n'
      : `置き場所の形の版を ${STORE_VERSION} に上げました（.ai-board/board.yaml を push しました）\n`
  );
  return 0;
}

async function runSeed(
  rest: readonly string[],
  deps: StoreCliDependencies,
  io: StoreCliIo
): Promise<number> {
  let dir = deps.seedDir;
  if (rest.length > 0) {
    const [flag, value, ...extra] = rest;
    if (flag !== '--from' || value === undefined || value.startsWith('--') || extra.length > 0) {
      return fail(io, '--from には seed のディレクトリを指定してください');
    }
    dir = value;
  }

  const seeded = await deps.runSeed(dir);
  if (seeded !== 0) return seeded;
  return placeDivider(dir, deps, io);
}

/**
 * 起票を終えた後、`order.txt` の区切り線の印の位置へ区切り線を置く。印が無ければ何もしない。
 * 起票は済んでいるので、置けなかったときも理由を 1 行出すだけで 0 で終わる（書き込みに失敗したときだけ 1）
 */
async function placeDivider(
  dir: string,
  deps: StoreCliDependencies,
  io: StoreCliIo
): Promise<number> {
  const orderText = await deps.readSeedOrder(dir);
  // 読めない order.txt は起票の段で問題として出て 0 以外で終わるので、ここには来ない
  if (isErr(orderText) || orderText.value === null) return 0;

  const position = seedDividerPosition(parseSeedOrder(orderText.value));
  if (position === null) return 0;

  const placed = await deps.placeSeedDivider(position);
  if (isErr(placed))
    return fail(io, `区切り線を置けませんでした: ${describeCardError(placed.error)}`);

  switch (placed.value.type) {
    case 'placed':
      io.stdout(
        `区切り線を ${describeSide(position.after, '先頭')} と ${describeSide(position.before, '末尾')} の間に置きました\n`
      );
      return 0;
    case 'kept':
      io.stdout('区切り線は既に置かれているので動かしませんでした\n');
      return 0;
    case 'not-idea':
      io.stdout(
        `${placed.value.id} が着手済みでアイデアの列に無いので、区切り線は置きませんでした（decide move-divider で置いてください）\n`
      );
      return 0;
    default:
      return 0;
  }
}

function describeSide(id: string | null, edge: string): string {
  return id ?? `列の${edge}`;
}

async function runCheckBranch(
  rest: readonly string[],
  deps: StoreCliDependencies,
  io: StoreCliIo
): Promise<number> {
  const [branch, ...extra] = rest;
  if (branch === undefined || branch.startsWith('-') || extra.length > 0) {
    return fail(io, 'check-branch には検査するブランチを 1 つ指定してください');
  }

  const result = await deps.checkBranch(branch);
  if (isErr(result)) return fail(io, describeCheckError(result.error));
  if (result.value.length > 0) {
    return fail(
      io,
      `${branch} が置き場所のファイルを変えています。カードの書き込みは ai-board card / decide で行い、` +
        `ブランチではこれらのファイルを変えないでください:\n${result.value.map((name) => `  ${name}`).join('\n')}`
    );
  }
  io.stdout(`${branch} は置き場所のファイルを変えていません\n`);
  return 0;
}

function describeCheckError(error: StoreError | BranchCheckError): string {
  switch (error.type) {
    case 'BranchNotFound':
      return `ブランチ ${error.branch} が見つかりません`;
    case 'StoreNotFetched':
      return '置き場所のブランチがまだありません。ai-board store init を走らせてください';
    case 'PlanBranchUnavailable':
      return (
        `${error.remote} の ${error.branch}（store.planBranch）を取れないため、ブランチを検査できません。` +
        'ネットワークと .ai-board/config.yaml の store.planBranch を確かめてください'
      );
    case 'BranchCheckFailed':
      return `ブランチの差分を読めませんでした: ${error.message}`;
    default:
      return describeStoreError(error);
  }
}

function fail(io: StoreCliIo, message: string): number {
  io.stderr(`${message}\n`);
  return 1;
}
