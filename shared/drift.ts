// 差分の記録（docs/superpowers/drift/<プラン名>.json）の形と検査。
// 確認のスキル（scripts/validate-drift.ts）と画面のサーバーの両方が使う。

export type Side = 'spec' | 'plan' | 'impl';
export type Between = 'spec-plan' | 'plan-impl' | 'spec-impl';

export interface Evidence {
  side: Side;
  path: string;
  line: number;
  quote: string;
}

export interface Drift {
  id: string;
  between: Between;
  title: string;
  evidence: Evidence[];
  suggestion: string;
  accepted?: { reason: string; date: string };
}

export interface DriftRecord {
  version: 1;
  spec: string | null;
  plan: string;
  checkedAt: string;
  commit: string;
  files: string[];
  drifts: Drift[];
  unchecked: string[];
}

const BETWEEN: Record<Between, [Side, Side]> = {
  'spec-plan': ['spec', 'plan'],
  'plan-impl': ['plan', 'impl'],
  'spec-impl': ['spec', 'impl'],
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);

function driftErrors(d: unknown, where: string): string[] {
  if (!isObj(d)) return [`${where}: 項目の組になっていません`];
  const errors: string[] = [];
  const need = (ok: boolean, message: string) => { if (!ok) errors.push(`${where}: ${message}`); };
  need(typeof d.id === 'string' && /^D\d+$/.test(d.id), 'id は D1 の形にしてください');
  need(isText(d.title), 'title がありません');
  need(isText(d.suggestion), 'suggestion がありません');
  const sides = Object.hasOwn(BETWEEN, String(d.between)) ? BETWEEN[d.between as Between] : null;
  need(sides !== null, `between は ${Object.keys(BETWEEN).join('、')} のどれかにしてください`);

  const evidence: unknown[] = Array.isArray(d.evidence) ? d.evidence : [];
  need(evidence.length >= 2, '根拠（evidence）が2か所以上要ります');
  evidence.forEach((e, i) => {
    const at = `根拠${i + 1}`;
    if (!isObj(e)) return need(false, `${at} が項目の組になっていません`);
    need(['spec', 'plan', 'impl'].includes(String(e.side)), `${at} の side は spec、plan、impl のどれかにしてください`);
    need(isText(e.path), `${at} の path がありません`);
    need(Number.isInteger(e.line) && (e.line as number) >= 1, `${at} の line は1以上の整数にしてください`);
    need(isText(e.quote), `${at} の quote がありません`);
  });
  for (const side of sides ?? []) {
    need(evidence.some((e) => isObj(e) && e.side === side), `${side} 側の根拠がありません`);
  }
  if (d.accepted !== undefined) {
    const a = d.accepted;
    need(isObj(a) && isText(a.reason) && /^\d{4}-\d{2}-\d{2}$/.test(String(a.date)), 'accepted には理由（reason）と日付（date）が要ります');
  }
  return errors;
}

export function parseRecord(value: unknown): { record: DriftRecord } | { errors: string[] } {
  if (!isObj(value)) return { errors: ['記録が項目の組になっていません'] };
  const errors: string[] = [];
  const need = (ok: boolean, message: string) => { if (!ok) errors.push(message); };
  need(value.version === 1, 'version は 1 にしてください');
  need(value.spec === null || isText(value.spec), 'spec は設計書のパスか null にしてください');
  need(isText(value.plan), 'plan がありません');
  need(isText(value.checkedAt) && !Number.isNaN(Date.parse(value.checkedAt)), 'checkedAt が日時として読めません');
  need(/^[0-9a-f]{40}$/.test(String(value.commit)), 'commit は40桁のコミットにしてください');
  need(isTexts(value.files), 'files はパスの一覧にしてください');
  need(isTexts(value.unchecked), 'unchecked は文の一覧にしてください');
  if (Array.isArray(value.drifts)) {
    const seen = new Set<unknown>();
    value.drifts.forEach((d, i) => {
      errors.push(...driftErrors(d, isObj(d) && isText(d.id) ? d.id : `${i + 1}件目の差分`));
      if (isObj(d) && seen.has(d.id)) errors.push(`${d.id}: 同じ番号が2つあります`);
      if (isObj(d)) seen.add(d.id);
    });
  } else {
    errors.push('drifts は差分の一覧にしてください');
  }
  return errors.length > 0 ? { errors } : { record: value as unknown as DriftRecord };
}

const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();

// 引用が、示した行に本当にあるかを調べる。
export function checkEvidence(record: DriftRecord, readFile: (path: string) => string | null): string[] {
  const errors: string[] = [];
  for (const d of record.drifts) {
    for (const e of d.evidence) {
      const text = readFile(e.path);
      if (text === null) errors.push(`${d.id}: ${e.path} がありません`);
      else if (!squeeze(text.split('\n')[e.line - 1] ?? '').includes(squeeze(e.quote))) {
        errors.push(`${d.id}: ${e.path}:${e.line} に、引用した文がありません`);
      }
    }
  }
  return errors;
}
