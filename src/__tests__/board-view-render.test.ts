import { mkdtempSync, realpathSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { describeForge, describeLoop, describeNext } from '../board/presenters/status-describe.js';
import { STAGE_LABELS } from '../shared/stage-labels.js';
import { categoryLabel } from '../cards/models/category.js';

/**
 * `.claude/skills/board-view/render.mjs`（`status --json --active` をボードのページに流し込む）を確かめる。
 *
 * テストは `dist/` の無い状態でも走るので、スクリプトの純関数だけを import し、
 * 文言の関数には `src/` のものを渡す（直接走らせたときの `dist/` の import は動作確認で見る）。
 */

const SKILL_DIR = new URL('../../.claude/skills/board-view/', import.meta.url);
const TEMPLATE = readFileSync(fileURLToPath(new URL('template.html', SKILL_DIR)), 'utf-8');

interface PageCard {
  id: string;
  title: string;
  stageLabel: string;
  reason: string;
  running: boolean;
  prUrl: string | null;
  decisions?: string[];
  stale?: boolean;
}

interface PageData {
  generatedAt: string;
  header: { forge: string; loop: string; next: string };
  waiting: PageCard[];
  working: PageCard[];
  ideas: (
    | { id: string; title: string; category: string | null; categoryLabel: string | null }
    | { divider: true }
  )[];
}

interface RenderModule {
  MARKER: string;
  buildPageData(report: unknown, helpers: unknown): PageData;
  renderHtml(template: string, data: unknown): string;
  isInvokedDirectly(moduleUrl: string, argv1: string | undefined): boolean;
}

async function loadRender(): Promise<RenderModule> {
  // 変数で渡すと tsc は .mjs の型を探さない
  const specifier = new URL('render.mjs', SKILL_DIR).href;
  return (await import(specifier)) as RenderModule;
}

/** 描画の JS が組み立てる要素（偽の DOM の 1 つ） */
interface FakeElement {
  tagName: string;
  className: string;
  textContent: string;
  children: FakeElement[];
  attributes: Record<string, string>;
  [key: string]: unknown;
}

function fakeElement(tagName: string): FakeElement {
  const node: FakeElement = {
    tagName,
    className: '',
    textContent: '',
    children: [],
    attributes: {},
    append(...nodes: FakeElement[]) {
      node.children.push(...nodes);
    },
    setAttribute(name: string, value: string) {
      node.attributes[name] = value;
    },
    remove() {},
  };
  return node;
}

/**
 * 出力の HTML の最後の `<script>` を、描画に要る分だけの偽の `document` の上で走らせ、`#board` の要素を返す。
 * vitest の環境は node で DOM が無いため、描画の JS が使う操作（createElement / getElementById / append など）だけを持つ
 */
function runPageScript(html: string): FakeElement {
  const start = html.lastIndexOf('<script>') + '<script>'.length;
  const script = html.slice(start, html.indexOf('</script>', start));
  const board = fakeElement('main');
  const document = {
    createElement: fakeElement,
    getElementById: (id: string) => (id === 'board' ? board : fakeElement('p')),
  };
  runInNewContext(script, { document });
  return board;
}

function findAll(
  node: FakeElement | undefined,
  match: (node: FakeElement) => boolean
): FakeElement[] {
  if (node === undefined) return [];
  return [
    ...(match(node) ? [node] : []),
    ...node.children.flatMap((child) => findAll(child, match)),
  ];
}

function textOf(node: FakeElement): string {
  return node.textContent + node.children.map(textOf).join('');
}

const helpers = {
  describeForge,
  describeLoop,
  describeNext,
  stageLabels: STAGE_LABELS,
  categoryLabel,
};

function report(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    next: null,
    waiting: [
      {
        id: 'reviewing',
        title: '計画を見てほしい',
        stage: 'plan-review',
        reason: '計画の PR #9（Draft）が人の承認を待っている',
        running: false,
        decisions: [
          { gate: 'plan', kind: '承認', label: '承認', reasonRequired: false },
          { gate: 'plan', kind: '差し戻し', label: '差し戻す', reasonRequired: true },
        ],
      },
    ],
    working: [
      {
        id: 'building',
        title: '実装している',
        stage: 'impling',
        reason: '計画が承認されている',
        running: true,
        stale: false,
      },
    ],
    cards: [
      {
        id: 'reviewing',
        title: '計画を見てほしい',
        prState: { webUrl: 'https://github.com/a/b/pull/9' },
      },
      { id: 'building', title: '実装している', prState: { webUrl: 'javascript:alert(1)' } },
    ],
    ideas: [
      { id: 'next-one', title: '次にやる', category: 'harness' },
      { divider: true },
      { id: 'later-one', title: '後で', category: null },
    ],
    forge: { status: 'connected', kind: 'github' },
    loop: { running: [], lastFinishedAt: null },
    generatedAt: '2026-11-07T00:00:00.000Z',
    ...overrides,
  };
}

describe('board-view の render.mjs', () => {
  it('区画・文言・ステージの名前・出せる判断を、ページが描くだけのデータにする', async () => {
    const { buildPageData } = await loadRender();
    const data = buildPageData(report(), helpers);

    const forge = { status: 'connected', kind: 'github' } as const;
    expect(data.header.forge).toBe(`GitHub: ${describeForge(forge)}`);
    expect(data.header.next).toBe(`次の一手: ${describeNext(null, forge)}`);
    expect(data.header.loop).toMatch(/^ループ: /);
    expect(data.waiting).toEqual([
      expect.objectContaining({
        id: 'reviewing',
        stageLabel: '計画レビュー',
        decisions: ['承認', '差し戻す'],
        prUrl: 'https://github.com/a/b/pull/9',
      }),
    ]);
    expect(data.working).toEqual([
      expect.objectContaining({
        id: 'building',
        stageLabel: '実装中',
        running: true,
        stale: false,
      }),
    ]);
    expect(data.ideas).toEqual([
      { id: 'next-one', title: '次にやる', category: 'harness', categoryLabel: 'ハーネス整備' },
      { divider: true },
      { id: 'later-one', title: '後で', category: null, categoryLabel: null },
    ]);
  });

  it('一覧の外の種類は、種類なし（どちらも null）として扱う', async () => {
    const { buildPageData } = await loadRender();
    const data = buildPageData(
      report({ ideas: [{ id: 'odd', title: '変な種類', category: 'docs" onclick="x' }] }),
      helpers
    );

    expect(data.ideas).toEqual([
      { id: 'odd', title: '変な種類', category: null, categoryLabel: null },
    ]);
  });

  it('PR のリンクは https:// の URL だけにする', async () => {
    const { buildPageData } = await loadRender();
    const data = buildPageData(report(), helpers);

    expect(data.working[0]?.prUrl).toBeNull();
  });

  it('必要な項目が無い・JSON のオブジェクトでない入力は誤りにする', async () => {
    const { buildPageData } = await loadRender();

    expect(() => buildPageData({}, helpers)).toThrow('waiting');
    expect(() => buildPageData(report({ ideas: 'x' }), helpers)).toThrow('ideas');
    expect(() => buildPageData([], helpers)).toThrow('ボードの JSON ではありません');
    expect(() => buildPageData(null, helpers)).toThrow('ボードの JSON ではありません');
  });

  it('ひな形の印にデータを流し込み、タイトルの </script> で抜け出さない', async () => {
    const { buildPageData, renderHtml, MARKER } = await loadRender();
    expect(TEMPLATE).toContain(MARKER);

    const evil = '</script><script>alert(1)</script>$&\u2028';
    const html = renderHtml(
      TEMPLATE,
      buildPageData(report({ ideas: [{ id: 'evil', title: evil }] }), helpers)
    );

    expect(html).not.toContain(MARKER);
    const script = html.slice(html.lastIndexOf('<script>') + '<script>'.length);
    expect(script.indexOf('</script>')).toBe(script.lastIndexOf('</script>'));
    expect(html).toContain('\\u003c/script>');
    expect(html).toContain('$&');
    expect(html).not.toContain('\u2028');
  });

  it('手元のファイルとして開いても文字化けしないよう、出力が文書の外枠と文字コードの宣言を持つ', async () => {
    const { buildPageData, renderHtml } = await loadRender();
    const html = renderHtml(TEMPLATE, buildPageData(report(), helpers));

    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="ja">');
    // ブラウザは文字コードの宣言を先頭の 1024 バイトの中でしか探さない
    const head = Buffer.from(html, 'utf-8').subarray(0, 1024).toString('utf-8');
    expect(head).toContain('<meta charset="utf-8">');
  });

  it('アイデアを判断待ちと同じ箱で描き、区切り線より下の箱だけを薄く見せる', async () => {
    const { buildPageData, renderHtml } = await loadRender();
    const html = renderHtml(TEMPLATE, buildPageData(report(), helpers));
    const root = runPageScript(html);

    const list = findAll(root, (node) => node.tagName === 'ol')[0];
    expect(list?.className).toBe('ideas');
    const rows = (list?.children ?? []).map((row) => ({
      classes: row.className.split(' ').sort(),
      text: textOf(row),
    }));
    expect(rows).toEqual([
      { classes: ['card', 'idea'], text: 'ハーネス整備次にやるnext-one' },
      { classes: ['divider'], text: 'ここから下はあとで考える' },
      { classes: ['card', 'idea', 'later'], text: '後でlater-one' },
    ]);
    const firstIdea = list?.children[0];
    expect(findAll(firstIdea, (node) => node.className === 'title').map(textOf)).toEqual([
      '次にやる',
    ]);
    expect(findAll(firstIdea, (node) => node.className === 'id').map(textOf)).toEqual(['next-one']);
    // 種類のある行だけ、タイトルの上に種類のラベルを出す
    expect(
      findAll(firstIdea, (node) => node.className.startsWith('chip cat')).map((node) => ({
        className: node.className,
        text: textOf(node),
      }))
    ).toEqual([{ className: 'chip cat cat-harness', text: 'ハーネス整備' }]);
    expect(findAll(list?.children[2], (node) => node.className.startsWith('chip cat'))).toEqual([]);
  });

  it('ひな形に印が無ければ誤りにする', async () => {
    const { renderHtml } = await loadRender();

    expect(() => renderHtml('<p>印なし</p>', {})).toThrow('印');
  });

  it('シンボリックリンクを通った道筋で走らせても、直接走らされたと分かる', async () => {
    const { isInvokedDirectly } = await loadRender();
    const skillDir = realpathSync(fileURLToPath(SKILL_DIR));
    const moduleUrl = pathToFileURL(path.join(skillDir, 'render.mjs')).href;
    const dir = mkdtempSync(path.join(tmpdir(), 'board-view-'));
    try {
      const link = path.join(dir, 'skill');
      symlinkSync(skillDir, link);

      expect(isInvokedDirectly(moduleUrl, path.join(skillDir, 'render.mjs'))).toBe(true);
      expect(isInvokedDirectly(moduleUrl, path.join(link, 'render.mjs'))).toBe(true);
      expect(isInvokedDirectly(moduleUrl, path.join(dir, 'missing.mjs'))).toBe(false);
      expect(isInvokedDirectly(moduleUrl, undefined)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
