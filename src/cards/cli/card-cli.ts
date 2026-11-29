import { isErr, type Result } from '../../shared/result.js';
import { CardIdSchema, type CardId } from '../../shared/schemas/common.js';
import type { DocumentStore } from '../../infrastructure/document-store.js';
import type { CardCliParts } from '../composition.js';
import type { Card } from '../models/card.js';
import type { CardUsecaseError } from '../errors/card-errors.js';
import { serializeCard } from '../repositories/card-markdown.js';
import { isReviewGate, REVIEW_GATES, type ReviewGate } from '../models/review.js';
import { CARD_CATEGORIES, isCardCategory, type CardCategory } from '../models/category.js';
import { describeStoreError } from '../../infrastructure/store-messages.js';
import { describeCardError } from '../presenters/card-messages.js';
import {
  parseSeedOrder,
  readSeedCards,
  SEED_ORDER_FILE,
  selectExportCards,
  toSeedFile,
  type SeedFile,
} from './seed-cards.js';

// ============================================================
// ai-board card — エージェントがカードに書くための CLI
// ============================================================

/**
 * エージェントに許す操作だけを並べる。
 *
 * `startedAt`・`rank`・`skipGates` の書き換えと、承認 / 差し戻し / 中止の追記は
 * 人の判断であり、ここには入口を置かない（`ai-board decide` からだけ書く）。
 * 本文の差し替えも、`## レビュー` のエントリを変えるものは拒否する
 * （検査は本文の差し替えの usecase が持ち、CLI はその `ReviewEntriesChanged` を出すだけにする）。
 * 提出 / 保留も、書けるかの検査は提出と保留の usecase が持つ。どちらも種別を中で決めるので、
 * この CLI には承認 / 差し戻し / 中止を書く口が型の上でも無い（`CardCliDependencies.writes` に人の判断を書く口が無い）。
 * 提出 / 保留の判断は値のままリポジトリに渡すので、理由にどんな行を書いても判断は 1 件しか増えない。
 *
 * カードの正本は置き場所（git の置き場所のブランチの `.ai-board/`）にある。読むコマンドは頭で置き場所を読み込んで（`check`）から読み、
 * 書くコマンドは書き込みの usecase（`writes`）を呼ぶ。usecase が検査から書き込みまでを `DocumentStore.transact` の中で走らせ、
 * コミットの題も決める。書いたものは置き場所のブランチへ push される。
 */
export const CARD_USAGE = `使い方: ai-board card <command> [--root <path>]

Commands:
  list                     カードの一覧を JSON で出す（本文を除く。並び順は rank 順）
  show <id>                カードを Markdown（frontmatter + 本文）で出す
  create --title <t> [--id <id>] [--category <c>]
                           アイデアカードを作る。本文は標準入力から読む（任意）。
                           --category は種類（board = ボード改修 / harness = ハーネス整備 /
                           refactor = リファクタリング）
  seed --from <dir>        <dir> の *.md（show と同じ形）のうち、まだ無いカードだけを
                           アイデアカードとして作る。既にある ID は飛ばす。読むのは id・title・category・本文だけ。
                           1 つでも読めないファイルがあれば 1 枚も作らない。
                           <dir>/order.txt（1 行 1 ID）があればその順に、無い分はファイル名の順に作る
                           （アイデアはこの順に並ぶ）
  export --to <dir> [--started]
                           カードを seed が読む形（<id>.md。id・title・category・本文だけで、## レビュー を除く）で
                           <dir> に書き出す。別のリポジトリのボードへ移すときに使う。中止のカードは書き出さない。
                           既定は着手していないカードだけで、--started で着手済みのカードも足す
                           （ブランチか PR のあるカードは着手済みとみなす）。
                           <dir> に同じ名前のファイルが 1 つでもあれば 1 枚も書かない
  body <id>                本文を標準入力の内容に差し替える
                           （## レビュー のエントリが変わる差し替えは拒否する）
  branch <id> <name>       ブランチを紐付ける。--clear で外す
  category <id> <c>        種類（board / harness / refactor）を付ける。--clear で外す
  submit <id> [--gate plan] [--resubmit] [--reason <text>]
                           ## レビュー に提出（--resubmit で再提出）を追記する
                           （--gate はどのゲートへの提出か。plan だけで、既定も plan。
                           着手したカードで、plan が未提出か差し戻されたときにだけ書ける）
  hold <id> --gate plan --reason <text>
                           ## レビュー に保留を追記する。その手を自分では進められず
                           止まるときに、なぜ止まったか、人に何を決めてほしいかを書く
`;

export interface CardCliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** 標準入力を最後まで読む。端末から起動されて入力が無ければ null */
  readonly readStdin: () => Promise<string | null>;
  /**
   * ディレクトリの直下の `*.md` を読む（`seed` が使う。下の階層は読まない）。相対パスは作業ディレクトリから解決する。
   * 読めなければ理由の文を返す
   */
  readonly readMarkdownDir: (dir: string) => Promise<Result<readonly SeedFile[], string>>;
  /**
   * ディレクトリの直下の起票する順のファイル（`SEED_ORDER_FILE`）を読む（`seed` が使う）。無ければ null。
   * 読めなければ理由の文を返す
   */
  readonly readSeedOrder: (dir: string) => Promise<Result<string | null, string>>;
  /**
   * ディレクトリ（無ければ作る）に `*.md` を書く（`export` が使う）。相対パスは作業ディレクトリから解決する。
   * 同じ名前のファイルが 1 つでもあれば 1 つも書かずに理由の文を返す
   */
  readonly writeMarkdownFiles: (
    dir: string,
    files: readonly SeedFile[]
  ) => Promise<Result<void, string>>;
  readonly now: () => Date;
}

/** 引数の解析結果。位置引数とフラグを分けておく */
interface ParsedArgs {
  readonly positionals: readonly string[];
  readonly flags: ReadonlyMap<string, string | true>;
}

/** 読む口（`cards`）と AI に許す書き込みの口（`writes`）は `createCardCliParts` が組む */
export interface CardCliDependencies extends CardCliParts {
  /** 置き場所。読む前に読み込んで確かめる */
  readonly store: Pick<DocumentStore, 'check'>;
}

type Handler = (args: ParsedArgs, deps: CardCliDependencies, io: CardCliIo) => Promise<number>;

const VALUE_FLAGS = new Set([
  '--title',
  '--id',
  '--reason',
  '--from',
  '--to',
  '--gate',
  '--category',
]);

const HANDLERS: Readonly<Record<string, Handler>> = {
  list: runList,
  show: runShow,
  create: runCreate,
  seed: runSeed,
  export: runExport,
  body: runBody,
  branch: runBranch,
  category: runCategory,
  submit: runSubmit,
  hold: runHold,
};

/** `ai-board card <command>` を実行し、終了コードを返す */
export async function runCardCli(
  argv: readonly string[],
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const [command, ...rest] = argv;
  const handler = command === undefined ? undefined : HANDLERS[command];

  if (handler === undefined) {
    io.stderr(CARD_USAGE);
    return command === undefined || command === '--help' || command === '-h' ? 0 : 1;
  }

  const parsed = parseCommandArgs(rest);
  if (typeof parsed === 'string') {
    io.stderr(`${parsed}\n`);
    return 1;
  }

  return handler(parsed, deps, io);
}

/** 引数を位置引数とフラグに分ける。`--root` は呼び出し側で取り除いてある */
export function parseCommandArgs(argv: readonly string[]): ParsedArgs | string {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';

    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }

    if (!VALUE_FLAGS.has(arg)) {
      flags.set(arg, true);
      continue;
    }

    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      return `${arg} には値を指定してください`;
    }
    flags.set(arg, value);
    i += 1;
  }

  return { positionals, flags };
}

// ============================================================
// サブコマンド
// ============================================================

async function runList(
  _args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  if (!(await checkForRead(deps, io))) return 1;

  const cards = await deps.cards.cardRepository.findAll();
  const summaries = cards.map(({ body: _body, ...meta }) => meta);

  io.stdout(`${JSON.stringify(summaries, null, 2)}\n`);
  return 0;
}

async function runShow(
  args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const id = requireCardId(args, io);
  if (id === null) return 1;
  if (!(await checkForRead(deps, io))) return 1;

  const card = await deps.cards.cardRepository.findById(id);
  if (card === null) {
    io.stderr(`カードが見つかりません: ${id}\n`);
    return 1;
  }

  io.stdout(serializeCard(card));
  return 0;
}

async function runCreate(
  args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const title = args.flags.get('--title');
  if (typeof title !== 'string' || title.trim() === '') {
    io.stderr('--title を指定してください\n');
    return 1;
  }

  const categoryFlag = args.flags.get('--category');
  const category =
    categoryFlag === undefined ? null : parseCategory(categoryFlag, io, '--category');
  if (category === undefined) return 1;

  const id = args.flags.get('--id');
  const body = await io.readStdin();
  const createdAt = io.now();

  return report(
    await deps.writes.create({
      title: title.trim(),
      id: typeof id === 'string' ? id : undefined,
      body: body ?? undefined,
      category,
      createdAt,
    }),
    io
  );
}

/**
 * 題材のカードの一式を起票する。
 *
 * 先に全部読み、1 つでも読めないファイルがあれば 1 枚も書かない（チームで 1 つの fork を共有するので、
 * 一部だけ起票されると誰が何を直すかが分かりにくい）。
 * 起票は 1 枚ずつ `card create` と同じ口で行い、1 枚 1 コミットにする。既にある ID は失敗にせず飛ばすので、
 * 何度走らせても重複しない。途中で失敗したら止まり、それまでに起票した分は残る（次に走らせれば続きから起票される）。
 * `rank`・`startedAt`・`## レビュー` は書かない。本文の `## レビュー` に判断があれば起票の口が拒む。
 * 起票する順は `SEED_ORDER_FILE`（無ければファイル名の順）で、起票の時刻をこの順に必ず増やすので、アイデアもこの順に並ぶ。
 */
async function runSeed(
  args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const from = args.flags.get('--from');
  if (typeof from !== 'string') {
    io.stderr('--from に題材のディレクトリを指定してください\n');
    return 1;
  }

  const files = await io.readMarkdownDir(from);
  if (isErr(files)) {
    io.stderr(`${from} を読めません: ${files.error}\n`);
    return 1;
  }

  const orderText = await io.readSeedOrder(from);
  if (isErr(orderText)) {
    io.stderr(`${from}/${SEED_ORDER_FILE} を読めません: ${orderText.error}\n`);
    return 1;
  }

  const read = readSeedCards(
    files.value,
    orderText.value === null ? [] : parseSeedOrder(orderText.value)
  );
  if (isErr(read)) {
    const lines = read.error.map((problem) => `${problem.file}: ${problem.reason}`);
    io.stderr(`${lines.join('\n')}\n読めないファイルがあるので、1 枚も起票しませんでした\n`);
    return 1;
  }
  if (read.value.length === 0) {
    io.stderr(`${from} に *.md がありません\n`);
    return 1;
  }

  // 既にある ID は、書き込み（fetch・ロック・push）を経ずに飛ばす。取り直しは頭の 1 回だけにする
  if (!(await checkForRead(deps, io))) return 1;
  const existing = new Set((await deps.cards.cardRepository.findAll()).map((card) => card.id));

  // アイデアは起票の時刻の順に並ぶ（同じ時刻なら ID の順）。速い端末で同じミリ秒に起票すると
  // 起票した順が崩れるので、時刻は前に起票したカードより必ず後にする
  let lastCreatedMs = Number.NEGATIVE_INFINITY;

  for (const card of read.value) {
    if (existing.has(card.id)) {
      io.stdout(`${card.id}: 既にあるので飛ばしました\n`);
      continue;
    }

    const createdAt = new Date(Math.max(io.now().getTime(), lastCreatedMs + 1));
    lastCreatedMs = createdAt.getTime();
    const result = await deps.writes.create({
      title: card.title,
      id: card.id,
      body: card.body,
      category: card.category,
      createdAt,
    });

    if (result.ok) {
      io.stdout(`${card.id}: 起票しました\n`);
    } else if (result.error.type === 'DuplicateCardId') {
      // 頭の取り直しの後に、ほかの人が同じ ID を起票していた
      io.stdout(`${card.id}: 既にあるので飛ばしました\n`);
    } else {
      io.stderr(`${card.file}: ${describeCardError(result.error)}\n`);
      return 1;
    }
  }
  return 0;
}

/**
 * カードを `seed` が読む形のファイルに書き出す。読むだけで、置き場所には書かない。
 *
 * 別のリポジトリへボードを移すときに、元のリポジトリで書き出し、移した先で `seed --from` で起票する。
 * 置き場所をそのまま移さないのは、カードの `pr` が元のリポジトリを指すため。
 */
async function runExport(
  args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const to = args.flags.get('--to');
  if (typeof to !== 'string') {
    io.stderr('--to に書き出す先のディレクトリを指定してください\n');
    return 1;
  }

  if (!(await checkForRead(deps, io))) return 1;

  const cards = selectExportCards(await deps.cards.cardRepository.findAll(), {
    includeStarted: args.flags.get('--started') === true,
  });
  if (cards.length === 0) {
    io.stderr('書き出すカードがありません\n');
    return 1;
  }

  const written = await io.writeMarkdownFiles(to, cards.map(toSeedFile));
  if (isErr(written)) {
    io.stderr(`${to} に書き出せません: ${written.error}\n1 枚も書き出しませんでした\n`);
    return 1;
  }

  for (const card of cards) {
    io.stdout(`${card.id}: 書き出しました\n`);
  }
  return 0;
}

async function runBody(
  args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const id = requireCardId(args, io);
  if (id === null) return 1;

  const body = await io.readStdin();
  if (body === null) {
    io.stderr('本文を標準入力から渡してください\n');
    return 1;
  }

  // 人の判断はレビューログにだけ残る。エントリが変わる差し替えは usecase が ReviewEntriesChanged で拒む
  return report(await deps.writes.replaceBody({ id, body: trimNewlines(body) }), io);
}

async function runBranch(
  args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const id = requireCardId(args, io);
  if (id === null) return 1;

  const clear = args.flags.get('--clear') === true;
  const name = args.positionals[1];

  if (clear === (name !== undefined)) {
    io.stderr('ブランチ名か --clear のどちらか一方を指定してください\n');
    return 1;
  }

  return report(await deps.writes.linkBranch({ id, branch: clear ? null : (name ?? null) }), io);
}

/**
 * 種類を付ける / 外す。種類は人の判断ではないので、AI の口から書いてよい（`## レビュー` には何も足さない）。
 */
async function runCategory(
  args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const id = requireCardId(args, io);
  if (id === null) return 1;

  const clear = args.flags.get('--clear') === true;
  const value = args.positionals[1];

  if (clear === (value !== undefined)) {
    io.stderr('種類か --clear のどちらか一方を指定してください\n');
    return 1;
  }

  const category = clear ? null : parseCategory(value ?? '', io, '種類');
  if (category === undefined) return 1;

  return report(await deps.writes.setCategory({ id, category }), io);
}

/** 種類の値を読む。一覧の外なら理由を出して undefined */
function parseCategory(
  value: string | true,
  io: CardCliIo,
  label: string
): CardCategory | undefined {
  if (typeof value === 'string' && isCardCategory(value)) return value;
  io.stderr(`${label} には ${CARD_CATEGORIES.join(' / ')} のどれかを指定してください\n`);
  return undefined;
}

/**
 * AI の手の区切りを `提出` / `再提出` として残す。
 *
 * 書けるか（着手したカードで、ゲートが未提出か差し戻しか）は提出の usecase が確かめる（`submitReviewCommand`）。
 */
async function runSubmit(
  args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const id = requireCardId(args, io);
  if (id === null) return 1;

  const gate = parseGate(args.flags.get('--gate'));
  if (gate === null) {
    io.stderr(`${GATE_ERROR}\n${CARD_USAGE}`);
    return 1;
  }

  const reason = args.flags.get('--reason');

  const resubmit = args.flags.get('--resubmit') === true;

  return report(
    await deps.writes.submit({
      id,
      gate,
      resubmit,
      reason: typeof reason === 'string' ? reason : '',
      at: io.now(),
    }),
    io
  );
}

/**
 * AI が手を進められずに止まったことを `保留` として残す。
 *
 * ゲートは取り違えると別の手の止まりになるので既定を置かず、理由は人が次に何をするかを決める材料なので必須にする。
 * 書けるか（ゲートの最新の判断が差し戻しか）は保留の usecase が確かめる（`holdReviewCommand`）。
 */
async function runHold(
  args: ParsedArgs,
  deps: CardCliDependencies,
  io: CardCliIo
): Promise<number> {
  const id = requireCardId(args, io);
  if (id === null) return 1;

  const gateFlag = args.flags.get('--gate');
  const gate = gateFlag === undefined ? null : parseGate(gateFlag);
  if (gate === null) {
    io.stderr(`${GATE_ERROR}\n${CARD_USAGE}`);
    return 1;
  }

  const reason = args.flags.get('--reason');
  if (typeof reason !== 'string' || reason.trim() === '') {
    io.stderr('--reason に、なぜ止まったか、人に何を決めてほしいかを書いてください\n');
    return 1;
  }

  return report(await deps.writes.hold({ id, gate, reason: reason.trim(), at: io.now() }), io);
}
// ============================================================
// 置き場所の読み込み
// ============================================================

/** 読む前に置き場所を読み込んで確かめる。読めなければ理由を出して false */
async function checkForRead(deps: CardCliDependencies, io: CardCliIo): Promise<boolean> {
  const checked = await deps.store.check();
  if (isErr(checked)) io.stderr(`${describeStoreError(checked.error)}\n`);
  return checked.ok;
}

// ============================================================
// ヘルパー
// ============================================================

/** 前後の改行だけを落とす。Markdown の行頭の空白は意味を持つので trim しない */
function trimNewlines(text: string): string {
  return text.replace(/^\n+/, '').replace(/\n+$/, '');
}

/** `--gate` が規定外のときの文。ゲートの一覧から作り、ゲートが変わっても書き直さずに済むようにする */
const GATE_ERROR = `--gate には ${REVIEW_GATES.join(' か ')} を指定してください`;

/** `--gate` の値。省略は plan。規定外の値は null */
function parseGate(value: string | true | undefined): ReviewGate | null {
  if (value === undefined) return 'plan';
  return typeof value === 'string' && isReviewGate(value) ? value : null;
}

function requireCardId(args: ParsedArgs, io: CardCliIo): CardId | null {
  const parsed = CardIdSchema.safeParse(args.positionals[0]);

  if (!parsed.success) {
    io.stderr('カード ID（kebab-case）を指定してください\n');
    return null;
  }

  return parsed.data as CardId;
}

/** 成功なら書き込んだカードの ID を出す。失敗なら理由を stderr に出す */
function report(result: Result<Card, CardUsecaseError>, io: CardCliIo): number {
  if (result.ok) {
    io.stdout(`${result.value.id}\n`);
    return 0;
  }

  io.stderr(`${describeCardError(result.error)}\n`);
  return 1;
}
