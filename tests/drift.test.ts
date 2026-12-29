// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkEvidence, parseRecord, type DriftRecord } from '../shared/drift';

const drift = (over: object = {}) => ({
  id: 'D1',
  between: 'spec-plan',
  title: '設計は3秒、プランは5秒',
  evidence: [
    { side: 'spec', path: 'docs/spec.md', line: 2, quote: '3秒で止める' },
    { side: 'plan', path: 'docs/plan.md', line: 1, quote: '5秒で止める' },
  ],
  suggestion: 'プランを3秒に直す',
  ...over,
});
const record = (over: object = {}) => ({
  version: 1,
  spec: 'docs/spec.md',
  plan: 'docs/plan.md',
  checkedAt: '2026-12-29T01:00:00Z',
  commit: 'a'.repeat(40),
  files: ['src/stop.ts'],
  drifts: [drift()],
  unchecked: [],
  ...over,
});
const errors = (value: unknown) => {
  const result = parseRecord(value);
  return 'errors' in result ? result.errors.join('\n') : '';
};

describe('記録の形', () => {
  it('正しい記録を通す', () => {
    expect(parseRecord(record())).toEqual({ record: record() });
    expect(errors(record({ spec: null, drifts: [] }))).toBe('');
    expect(errors(record({ drifts: [drift({ accepted: { reason: '実機に合わせた', date: '2026-12-29' } })] }))).toBe('');
  });

  it.each([
    ['オブジェクトでない', [], '記録'],
    ['知らない版', record({ version: 2 }), 'version'],
    ['日時でない', record({ checkedAt: 'きのう' }), 'checkedAt'],
    ['短いコミット', record({ commit: 'abc1234' }), 'commit'],
    ['ファイルの一覧がない', record({ files: undefined }), 'files'],
    ['確かめていないことがない', record({ unchecked: undefined }), 'unchecked'],
    ['差分の一覧がない', record({ drifts: undefined }), 'drifts'],
    ['知らない組', record({ drifts: [drift({ between: 'spec-code' })] }), 'between'],
    ['直し方がない', record({ drifts: [drift({ suggestion: ' ' })] }), 'suggestion'],
    ['根拠が1か所', record({ drifts: [drift({ evidence: drift().evidence.slice(0, 1) })] }), '根拠'],
    ['根拠が片側だけ', record({ drifts: [drift({ evidence: [drift().evidence[0], drift().evidence[0]] })] }), 'plan'],
    ['行が0', record({ drifts: [drift({ evidence: [{ ...drift().evidence[0], line: 0 }, drift().evidence[1]] })] }), 'line'],
    ['理由のない意図した差分', record({ drifts: [drift({ accepted: { reason: '', date: '2026-12-29' } })] }), 'accepted'],
    ['番号の重複', record({ drifts: [drift(), drift()] }), 'D1'],
  ])('%s記録を断る', (_name, value, word) => {
    expect(errors(value)).toContain(word);
  });
});

describe('根拠の検査', () => {
  const files: Record<string, string> = { 'docs/spec.md': '# 設計\n- 異常なら 3秒で止める\n', 'docs/plan.md': '5秒で止める' };
  const check = (r: object) => checkEvidence(r as DriftRecord, (p) => files[p] ?? null);

  it('その行に引用があれば通す', () => expect(check(record())).toEqual([]));
  it('引用が違う行、ない行、ないファイルを返す', () => {
    const [spec, plan] = drift().evidence;
    const bad = (e: object) => check(record({ drifts: [drift({ evidence: [{ ...spec, ...e }, plan] })] })).join();
    expect(bad({ line: 1 })).toContain('docs/spec.md:1');
    expect(bad({ line: 99 })).toContain('docs/spec.md:99');
    expect(bad({ path: 'none.md' })).toContain('none.md');
  });
});
