import type { Between, Side } from '../../shared/drift';
import type { LinkedDrift } from '../../shared/report';

const SIDE: Record<Side, { name: string; text: string; edge: string }> = {
  spec: { name: '設計', text: 'text-spec', edge: 'border-spec' },
  plan: { name: 'プラン', text: 'text-plan', edge: 'border-plan' },
  impl: { name: '実装', text: 'text-impl', edge: 'border-impl' },
};
const PAIR: Record<Between, [Side, Side]> = { 'spec-plan': ['spec', 'plan'], 'plan-impl': ['plan', 'impl'], 'spec-impl': ['spec', 'impl'] };

function Column({ side, drift }: { side: Side; drift: LinkedDrift }) {
  const { name, text, edge } = SIDE[side];
  return (
    <div className={`min-w-0 flex-1 border-t-4 bg-white px-4 py-3 ${edge}`}>
      <h4 className={`font-bold ${text}`}>{name}</h4>
      {drift.evidence.filter((e) => e.side === side).map((e) => (
        <figure key={`${e.path}:${e.line}:${e.quote}`} className="mt-2">
          <blockquote className="whitespace-pre-wrap break-words">{e.quote}</blockquote>
          <figcaption className="mt-1 break-all text-sm">
            <a className="text-muted underline underline-offset-2 hover:text-ink" href={e.url} target="_blank" rel="noreferrer">
              {`${e.path}:${e.line}`}
            </a>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

export function DriftItem({ drift }: { drift: LinkedDrift }) {
  const pair = PAIR[drift.between];
  const third = (Object.keys(SIDE) as Side[]).filter((s) => !pair.includes(s) && drift.evidence.some((e) => e.side === s));
  return (
    <details className="border-t border-rule">
      <summary className="turn flex gap-3 px-5 py-3 hover:bg-desk/60">
        <span className="flex min-w-0 flex-col gap-y-1 sm:flex-row sm:gap-x-3">
          <span className="flex w-32 flex-none items-baseline gap-1.5 text-sm font-bold">
            <span className={SIDE[pair[0]].text}>{SIDE[pair[0]].name}</span>
            <span className="text-lg leading-none text-mark">≠</span>
            <span className={SIDE[pair[1]].text}>{SIDE[pair[1]].name}</span>
          </span>
          <span className="min-w-0">
            <span className="mr-2 text-sm text-muted">{drift.id}</span>
            <span>{drift.title}</span>
          </span>
        </span>
      </summary>
      <div className="bg-desk/60 px-5 pb-5 pt-4">
        <div className="flex flex-col items-stretch gap-3 md:flex-row">
          <Column side={pair[0]} drift={drift} />
          <span aria-hidden className="self-center text-3xl font-bold text-mark">≠</span>
          <Column side={pair[1]} drift={drift} />
        </div>
        {third.map((s) => <div key={s} className="mt-3 flex"><Column side={s} drift={drift} /></div>)}
        <p className="mt-4 max-w-prose"><span className="mr-3 font-bold">直し方</span><span>{drift.suggestion}</span></p>
        {drift.accepted && (
          <p className="mt-2 max-w-prose"><span className="mr-3 font-bold">意図した理由</span>{drift.accepted.reason}（{drift.accepted.date}）</p>
        )}
      </div>
    </details>
  );
}
