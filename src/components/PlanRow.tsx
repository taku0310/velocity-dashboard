import type { PlanReport } from '../../shared/report';
import { DriftItem } from './DriftItem';

const day = (iso: string) => new Date(iso).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });

function Fold({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="border-t border-rule">
      <summary className="turn flex gap-3 px-5 py-2.5 text-sm text-muted hover:bg-desk/60">{label}</summary>
      {children}
    </details>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="border-t border-rule px-5 py-3 text-sm">{children}</div>;
}

export function PlanRow({ plan }: { plan: PlanReport }) {
  const stale = plan.staleReasons.length > 0;
  return (
    <li className="bg-white">
      <details open={plan.status === 'drift'}>
        <summary className="turn flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-4 hover:bg-desk/40">
          <span className="min-w-0 flex-1 basis-64">
            <h2 className="text-lg font-bold leading-snug">{plan.title}</h2>
            <span className="text-sm text-muted">{plan.repo}</span>
          </span>
          <span className="flex flex-wrap items-baseline gap-x-4 text-sm">
            {plan.status === 'drift' && <strong className="text-base text-mark">差分 {plan.open.length}件</strong>}
            {stale && <strong>確認が古い</strong>}
            {plan.status === 'unchecked' && <strong>未確認</strong>}
            {plan.status === 'clean' && <span className="text-impl">差分なし</span>}
            <span className="text-muted">チェック {plan.done}/{plan.total}</span>
            {plan.checkedAt && <span className="text-muted">{day(plan.checkedAt)}に確認</span>}
          </span>
        </summary>

        {plan.open.map((d) => <DriftItem key={d.id} drift={d} />)}

        {stale && (
          <Note>
            <p>確認のあとに変わったものがあります。Claude Code で「差分を確認して」と頼むと、記録が新しくなります。</p>
            <ul className="mt-1 list-disc break-all pl-5 text-muted">{plan.staleReasons.map((r) => <li key={r}>{r}</li>)}</ul>
          </Note>
        )}
        {plan.recordErrors.length > 0 && (
          <Note>
            <p>確認の記録がありますが、形が合わないので使えません。</p>
            <ul className="mt-1 list-disc break-all pl-5 text-muted">{plan.recordErrors.map((r) => <li key={r}>{r}</li>)}</ul>
          </Note>
        )}
        {plan.status === 'unchecked' && plan.recordErrors.length === 0 && (
          <Note>まだ確認していません。Claude Code で「差分を確認して」と頼むと、ここに結果が出ます。</Note>
        )}
        {plan.accepted.length > 0 && (
          <Fold label={`意図した差分 ${plan.accepted.length}件`}>{plan.accepted.map((d) => <DriftItem key={d.id} drift={d} />)}</Fold>
        )}
        {plan.unverified.length > 0 && (
          <Fold label={`確かめていないこと ${plan.unverified.length}件`}>
            <ul className="list-disc px-5 pb-4 pl-12 text-sm">{plan.unverified.map((t) => <li key={t}>{t}</li>)}</ul>
          </Fold>
        )}
        <Note>
          <a className="text-spec underline underline-offset-2" href={plan.url} target="_blank" rel="noreferrer">プランを開く</a>
          {plan.ref.pr && (
            <a className="ml-5 text-spec underline underline-offset-2" href={plan.ref.pr.url} target="_blank" rel="noreferrer">
              {`PR ${plan.ref.pr.number}（${plan.ref.pr.branch}）`}
            </a>
          )}
        </Note>
      </details>
    </li>
  );
}
