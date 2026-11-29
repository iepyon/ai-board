import { describe, it, expect } from 'vitest';
import { resolveImplStep } from '../impl-step.js';

function active(...lines: string[]) {
  return { location: 'active' as const, text: lines.join('\n') };
}

describe('resolveImplStep', () => {
  describe('段の表', () => {
    it('締め済み（## 締め の節がある）なら close', () => {
      expect(resolveImplStep({ location: 'closed' })).toBe('close');
    });

    it('未チェックのタスクがあれば task', () => {
      const plan = active('# 計画', '', '## タスク', '', '- [x] 1 つ目', '- [ ] 2 つ目');
      expect(resolveImplStep(plan)).toBe('task');
    });

    it('全部倒れていれば、## AI レビュー 節が無くても close', () => {
      const plan = active('# 計画', '', '## タスク', '', '- [x] 1 つ目', '- [x] 2 つ目');
      expect(resolveImplStep(plan)).toBe('close');
    });

    it('全部倒れていて ## AI レビュー 節が残っていても close', () => {
      const plan = active(
        '## タスク',
        '',
        '- [x] 1 つ目',
        '',
        '## AI レビュー',
        '',
        '- [x] 指摘を直す'
      );
      expect(resolveImplStep(plan)).toBe('close');
    });

    it('前の AI レビューが書いた ## AI レビュー 節の未チェックの指摘もタスクとして数え、task', () => {
      const plan = active(
        '## タスク',
        '',
        '- [x] 1 つ目',
        '',
        '## AI レビュー',
        '',
        '- [ ] 指摘を直す'
      );
      expect(resolveImplStep(plan)).toBe('task');
    });
  });

  describe('コードブロック', () => {
    it('コードブロックの中にだけ未チェックの行がある計画は、タスクと数えず close（進捗バーと同じ）', () => {
      const plan = active('- [x] 1 つ目', '', '```md', '- [ ] 例', '```');
      expect(resolveImplStep(plan)).toBe('close');
    });

    it('~~~ の中の未チェックの行も数えず、close', () => {
      const plan = active('- [x] 1 つ目', '', '~~~markdown', '- [ ] 例', '~~~');
      expect(resolveImplStep(plan)).toBe('close');
    });

    it('箇条書きの中に字下げしたフェンスの中の未チェックの行も数えず、close', () => {
      const plan = active('- [x] 1 つ目', '  ```md', '  - [ ] 例', '  ```');
      expect(resolveImplStep(plan)).toBe('close');
    });

    it('閉じていないフェンスは無かったものとし、後ろの未チェックの行を数えて task', () => {
      const plan = active('- [x] 1 つ目', '', '```md', '- [ ] 2 つ目');
      expect(resolveImplStep(plan)).toBe('task');
    });
  });

  describe('書き方の揺れ', () => {
    it('[X] は倒れたタスクと数える', () => {
      const plan = active('- [X] 1 つ目', '* [X] 2 つ目');
      expect(resolveImplStep(plan)).toBe('close');
    });

    it('詰めた書き方の未チェックも task', () => {
      expect(resolveImplStep(active('-[x] 1 つ目', '-[ ] 2 つ目'))).toBe('task');
    });

    it('詰めた書き方の倒れたタスクだけなら close', () => {
      expect(resolveImplStep(active('-[x] 1 つ目', '*[X] 2 つ目'))).toBe('close');
    });

    it('字下げされたサブタスクの未チェックも task', () => {
      expect(resolveImplStep(active('- [x] 1 つ目', '  - [ ] 1.1'))).toBe('task');
    });
  });

  describe('タスクが 0 件の計画', () => {
    it('全部倒れていると扱い、close', () => {
      expect(resolveImplStep(active('# 計画', '', '## タスク', '', 'まだ無い'))).toBe('close');
    });

    it('空の本文も close', () => {
      expect(resolveImplStep(active(''))).toBe('close');
    });
  });
});
