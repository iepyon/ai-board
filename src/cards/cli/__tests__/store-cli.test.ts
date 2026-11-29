import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { err, isErr, ok } from '../../../shared/result.js';
import { createCliRunner } from '../../../infrastructure/cli-runner.js';
import { initialDocuments } from '../../../infrastructure/document-store.js';
import { changedStoreFiles } from '../../../infrastructure/git-branch-check.js';
import type { GitDocumentStore } from '../../../infrastructure/git-document-store.js';
import {
  createGitStoreFixture,
  git,
  initializedStore,
  type GitStoreFixture,
} from '../../../__tests__/git-store-fixture.js';
import { isStoreFilePath } from '../../repositories/card-file-codec.js';
import { createCardCliParts, createCardDependencies, placeSeedDivider } from '../../composition.js';
import { ideaRows } from '../../../board/services/idea-tiers.js';
import { createCardId } from '../../../shared/schemas/common.js';
import {
  isStoreCommand,
  runStoreCli,
  STORE_USAGE,
  type StoreCliDependencies,
} from '../store-cli.js';

let fixture: GitStoreFixture;
let store: GitDocumentStore;
let stdout: string;
let stderr: string;
let seedCalls: string[];
/** `seed` のディレクトリの order.txt（null なら無い） */
let orderText: string | null;
/** 試しの `runSeed` が起票するカード ID */
let seedIds: string[];

beforeEach(() => {
  fixture = createGitStoreFixture();
  store = fixture.open();
  stdout = '';
  stderr = '';
  seedCalls = [];
  orderText = null;
  seedIds = [];
});

afterEach(() => {
  fixture.remove();
});

/** `cli-main.ts` の組み立てと同じ依存。置き場所は一時の bare リポジトリ */
function deps(): StoreCliDependencies {
  return {
    initialize: () => store.initialize(initialDocuments()),
    upgrade: () => store.upgrade(),
    runSeed: async (dir) => {
      seedCalls.push(dir);
      const { writes } = createCardCliParts(store);
      let at = Date.parse('2026-11-01T00:00:00.000Z');
      for (const id of seedIds) {
        const created = await writes.create({ title: id, id, createdAt: new Date((at += 1000)) });
        if (!created.ok && created.error.type !== 'DuplicateCardId') return 1;
      }
      return 0;
    },
    seedDir: '/repo/.ai-board/seed',
    readSeedOrder: () => Promise.resolve(ok(orderText)),
    placeSeedDivider: (target) => placeSeedDivider(store, target),
    checkBranch: async (branch) => {
      const checked = await store.check();
      if (isErr(checked)) return checked;
      return changedStoreFiles({
        runner: createCliRunner(),
        repoDir: fixture.repo,
        storeHead: store.headCommit(),
        branch,
        isStoreFile: isStoreFilePath,
      });
    },
  };
}

function run(argv: readonly string[]): Promise<number> {
  return runStoreCli(argv, deps(), {
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });
}

describe('runStoreCli', () => {
  it('引数が無い・--help なら使い方を出して 0', async () => {
    expect(await run([])).toBe(0);
    expect(await run(['init', '--help'])).toBe(0);
    expect(stderr).toContain(STORE_USAGE);
  });

  it('消したコマンドは不明なコマンドとして 1', async () => {
    for (const command of ['pull', 'outbox', 'ack', 'discard', 'import']) {
      expect(isStoreCommand(command)).toBe(false);
      expect(await run([command])).toBe(1);
    }
    expect(stderr).toContain('不明なコマンドです: outbox');
  });

  describe('init', () => {
    it('空の置き場所に形の版を書いて push し、2 度目は拒む', async () => {
      expect(await run(['init'])).toBe(0);
      expect(fixture.files()).toEqual(['.ai-board/board.yaml']);
      expect(fixture.show('.ai-board/board.yaml')).toBe('version: 4\n');

      expect(await run(['init'])).toBe(1);
      expect(stderr).toContain('既に始まっています');
    });
  });

  describe('upgrade', () => {
    it('版 3 の置き場所の版の印だけを 4 に上げて push し、カードは変えない。2 度目は何も書かない', async () => {
      await store.initialize([
        { collection: 'board', id: 'meta', data: { version: 3 } },
        { collection: 'cards', id: 'a', data: { id: 'a', title: 'A', body: '本文' } },
      ]);
      const card = fixture.show('.ai-board/cards/a/card.md');

      expect(await run(['upgrade'])).toBe(0);
      expect(stdout).toContain('置き場所の形の版を 4 に上げました');
      expect(fixture.show('.ai-board/board.yaml')).toBe('version: 4\n');
      expect(fixture.show('.ai-board/cards/a/card.md')).toBe(card);
      expect(await store.check()).toEqual(ok(undefined));

      const commits = fixture.commitSubjects().length;
      expect(fixture.commitSubjects().at(-1)).toBe('chore(board): 置き場所の形の版を 4 に上げる');
      stdout = '';
      expect(await run(['upgrade'])).toBe(0);
      expect(stdout).toContain('既にこの CLI の版です');
      expect(fixture.commitSubjects()).toHaveLength(commits);
    });

    it('始まっていない・上げられない版の置き場所は 1 で、何も書かない', async () => {
      expect(await run(['upgrade'])).toBe(1);
      expect(stderr).toContain('store init');

      await store.initialize([{ collection: 'board', id: 'meta', data: { version: 2 } }]);
      stderr = '';
      expect(await run(['upgrade'])).toBe(1);
      expect(stderr).toContain('置き場所の形の版（2）');
      expect(fixture.show('.ai-board/board.yaml')).toBe('version: 2\n');
    });
  });

  describe('seed', () => {
    it('既定は seedDir、--from で別のディレクトリを渡す', async () => {
      expect(await run(['seed'])).toBe(0);
      expect(await run(['seed', '--from', 'other'])).toBe(0);
      expect(seedCalls).toEqual(['/repo/.ai-board/seed', 'other']);
    });

    describe('区切り線の印', () => {
      beforeEach(async () => {
        store = await initializedStore(fixture);
        seedIds = ['a', 'b', 'c'];
      });

      /** アイデアの表の並び（区切り線は ---） */
      async function ideaOrder(): Promise<string[]> {
        const reopened = fixture.open();
        expect(await reopened.check()).toEqual(ok(undefined));
        const cards = createCardDependencies(reopened);
        const all = await cards.cardRepository.findAll();
        const divider = await cards.ideaDividerRepository.get();
        return ideaRows(
          all.filter((card) => card.startedAt === null),
          divider
        ).map((row) => (row.kind === 'divider' ? '---' : row.id));
      }

      it('空の置き場所では、起票の後に印の直前と直後の間へ区切り線を置く', async () => {
        orderText = '# 順\na\n---\nb\nc\n';

        expect(await run(['seed'])).toBe(0);
        expect(stdout).toContain('区切り線を a と b の間に置きました');
        expect(await ideaOrder()).toEqual(['a', '---', 'b', 'c']);
      });

      it('印が先頭なら列の先頭に置く', async () => {
        orderText = '---\na\nb\nc\n';

        expect(await run(['seed'])).toBe(0);
        expect(stdout).toContain('区切り線を 列の先頭 と a の間に置きました');
        expect(await ideaOrder()).toEqual(['---', 'a', 'b', 'c']);
      });

      it('区切り線が既に置かれていれば動かさない', async () => {
        orderText = 'a\n---\nb\nc\n';
        expect(await run(['seed'])).toBe(0);
        // 人が置き直した位置（b と c の間）を、もう一度の seed が上書きしない
        stdout = '';
        const moved = await store.transact('人が区切り線を動かす', () =>
          createCardDependencies(store).moveIdeaDividerCommand({
            after: createCardId('b'),
            before: createCardId('c'),
          })
        );
        expect(moved.ok).toBe(true);

        expect(await run(['seed'])).toBe(0);
        expect(stdout).toContain('区切り線は既に置かれているので動かしませんでした');
        expect(await ideaOrder()).toEqual(['a', 'b', '---', 'c']);
      });

      it('印が無ければ区切り線を置かず、何も出さない', async () => {
        orderText = 'a\nb\nc\n';

        expect(await run(['seed'])).toBe(0);
        expect(stdout).toBe('');
        expect(await ideaOrder()).toEqual(['a', 'b', 'c', '---']);
      });

      it('印の隣のカードが着手済みなら置かずに理由を出し、0 で終わる', async () => {
        orderText = 'a\n---\nb\nc\n';
        await createCardCliParts(store).writes.create({
          title: 'b',
          id: 'b',
          createdAt: new Date('2026-10-01T00:00:00.000Z'),
        });
        await store.transact('着手する', async () => {
          const cards = createCardDependencies(store);
          return cards.updateCardMetaCommand({
            id: createCardId('b'),
            patch: { startedAt: '2026-10-02T00:00:00.000Z' },
          });
        });

        expect(await run(['seed'])).toBe(0);
        expect(stdout).toContain(
          'b が着手済みでアイデアの列に無いので、区切り線は置きませんでした'
        );
      });

      it('起票が失敗したら区切り線を置かない', async () => {
        orderText = 'a\n---\nb\n';
        seedIds = ['Bad Id'];

        expect(await run(['seed'])).toBe(1);
        expect(stdout).not.toContain('区切り線');
      });
    });

    it('--from に値が無ければ 1', async () => {
      expect(await run(['seed', '--from'])).toBe(1);
      expect(seedCalls).toEqual([]);
    });
  });

  describe('check-branch', () => {
    /** 置き場所の先頭からカードのブランチを作り、ファイルを書いてコミットする */
    function branchFrom(name: string, files: Record<string, string>): void {
      git(fixture.repo, 'checkout', '--quiet', '-B', name, 'refs/ai-board/store');
      for (const [file, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(fixture.repo, file)), { recursive: true });
        fs.writeFileSync(path.join(fixture.repo, file), content);
        git(fixture.repo, 'add', file);
      }
      git(fixture.repo, 'commit', '--quiet', '-m', `${name} の変更`);
    }

    beforeEach(async () => {
      store = await initializedStore(fixture);
    });

    it('置き場所のファイルを変えたブランチは、ファイルを並べて 1', async () => {
      branchFrom('feat/bad', {
        '.ai-board/cards/a/card.md': '---\nid: a\n---\n',
        '.ai-board/cards/a/plan.md': '# 計画\n',
      });

      expect(await run(['check-branch', 'feat/bad'])).toBe(1);
      expect(stderr).toContain('.ai-board/cards/a/card.md');
      expect(stderr).not.toContain('plan.md');
    });

    it('計画とコードだけを変えたブランチは 0', async () => {
      branchFrom('feat/good', { '.ai-board/cards/a/plan.md': '# 計画\n', 'src/a.ts': '' });

      expect(await run(['check-branch', 'feat/good'])).toBe(0);
      expect(stdout).toContain('変えていません');
    });

    it('置き場所のファイルを外へ移した（名前を変えた）ブランチも、消した側を並べて 1', async () => {
      await store.transact('カードを書く', () => {
        store.set('cards', 'a', {
          id: 'a',
          title: 'a',
          created: '2026-11-22T00:00:00.000Z',
          skipGates: [],
          branch: null,
          pr: null,
          body: '',
        });
        return Promise.resolve(ok(undefined));
      });
      git(fixture.repo, 'fetch', '--quiet', fixture.bare, '+refs/heads/main:refs/ai-board/store');
      git(fixture.repo, 'checkout', '--quiet', '-B', 'feat/move', 'refs/ai-board/store');
      fs.mkdirSync(path.join(fixture.repo, 'docs'), { recursive: true });
      git(fixture.repo, 'mv', '.ai-board/cards/a/card.md', 'docs/a.md');
      git(fixture.repo, 'commit', '--quiet', '-m', 'カードを移す');

      expect(await run(['check-branch', 'feat/move'])).toBe(1);
      expect(stderr).toContain('.ai-board/cards/a/card.md');
    });

    it('置き場所のファイルを変えた main を取り込んだだけのブランチは 0（分岐点からの差分で見る）', async () => {
      branchFrom('feat/merge', { '.ai-board/cards/a/plan.md': '# 計画\n' });
      await store.transact('並び順を変える', () => {
        store.set('order', 'order', { divider: null, ranks: { a: 1 } });
        return Promise.resolve(ok(undefined));
      });
      git(fixture.repo, 'fetch', '--quiet', fixture.bare, '+refs/heads/main:refs/ai-board/store');
      git(fixture.repo, 'merge', '--quiet', '--no-edit', 'refs/ai-board/store');

      expect(await run(['check-branch', 'feat/merge'])).toBe(0);
    });

    it('ブランチが無い、- で始まる名前は 1', async () => {
      expect(await run(['check-branch', 'missing'])).toBe(1);
      expect(stderr).toContain('見つかりません');

      stderr = '';
      expect(await run(['check-branch', '--output=x'])).toBe(1);
      expect(stderr).toContain('ブランチを 1 つ指定');
    });

    it('比べる相手のコードの main を取れなければ、store init を促さずに取れないことを伝えて 1', async () => {
      const code = await runStoreCli(
        ['check-branch', 'feat/x'],
        {
          ...deps(),
          checkBranch: () =>
            Promise.resolve(
              err({ type: 'PlanBranchUnavailable', remote: 'origin', branch: 'main' })
            ),
        },
        { stdout: () => undefined, stderr: (text) => (stderr += text) }
      );
      expect(code).toBe(1);
      expect(stderr).toContain('origin の main（store.planBranch）を取れない');
      expect(stderr).not.toContain('store init');
    });
  });
});
