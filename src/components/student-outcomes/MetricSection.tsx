import { groupMeta, sortGroupKeys, STAGE_LABELS, STAGES, type Progression } from '@/lib/student-outcomes'

export type Column<T> = { label: string; value: (m: T) => string; hint?: string }

export function num(n: number): string {
  return n.toLocaleString('en-US')
}

export function pct(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—'
}

function SectionShell({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-6">
      <h2 className="text-lg font-semibold text-dark-text">{title}</h2>
      {note && <p className="text-sm text-muted-text mt-1">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Empty() {
  return <p className="text-sm text-muted-text">No data yet.</p>
}

/**
 * One metric area. With a single group (All Time) the values show as stat tiles; with several
 * (Per Cohort / Per Year) as a table with a row per group, newest first.
 */
export function MetricSection<T>({ title, note, data, columns }: {
  title: string
  note?: string
  data: Map<string, T>
  columns: Column<T>[]
}) {
  const keys = sortGroupKeys(data.keys())
  if (keys.length === 0) return <SectionShell title={title} note={note}><Empty /></SectionShell>

  if (keys.length === 1 && keys[0] === 'all') {
    const m = data.get('all')!
    return (
      <SectionShell title={title} note={note}>
        <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {columns.map(c => (
            <div key={c.label} className="rounded-xl border border-border bg-background p-4">
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-text">{c.label}</dt>
              <dd className="mt-1 text-2xl font-bold text-dark-text tabular-nums">{c.value(m)}</dd>
              {c.hint && <p className="mt-1 text-xs text-muted-text">{c.hint}</p>}
            </div>
          ))}
        </dl>
      </SectionShell>
    )
  }

  return (
    <SectionShell title={title} note={note}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-text border-b border-border">
              <th scope="col" className="py-2 pr-4 font-semibold whitespace-nowrap" />
              {columns.map(c => (
                <th key={c.label} scope="col" title={c.hint} className="py-2 px-3 font-semibold text-right whitespace-nowrap">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keys.map(k => (
              <tr key={k} className="border-b border-border last:border-0">
                <th scope="row" className="py-2 pr-4 text-left font-semibold text-dark-text whitespace-nowrap">{groupMeta(k).label}</th>
                {columns.map(c => (
                  <td key={c.label} className="py-2 px-3 text-right text-dark-text tabular-nums">{c.value(data.get(k)!)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {columns.some(c => c.hint) && (
        <ul className="mt-3 text-xs text-muted-text space-y-0.5">
          {columns.filter(c => c.hint).map(c => <li key={c.label}><span className="font-semibold">{c.label}:</span> {c.hint}</li>)}
        </ul>
      )}
    </SectionShell>
  )
}

/** Students at each stage, how many completed it, and how many went on to the next stage. */
export function ProgressionSection({ data }: { data: Map<string, Progression> }) {
  const keys = sortGroupKeys(data.keys())
  const single = keys.length === 1 && keys[0] === 'all'
  return (
    <SectionShell
      title="Moving through the program"
      note="Students in each stage, how many were marked Completed, and how many went on to enroll in the next stage. Advanced is the last stage, so it has no next step."
    >
      {keys.length === 0 ? <Empty /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-text border-b border-border">
                {!single && <th scope="col" className="py-2 pr-4 font-semibold" />}
                <th scope="col" className="py-2 pr-4 font-semibold">Stage</th>
                <th scope="col" className="py-2 px-3 font-semibold text-right">Students</th>
                <th scope="col" className="py-2 px-3 font-semibold text-right">Completed</th>
                <th scope="col" className="py-2 px-3 font-semibold text-right">Completion rate</th>
                <th scope="col" className="py-2 pl-3 font-semibold text-right">Went on to next stage</th>
              </tr>
            </thead>
            <tbody>
              {keys.flatMap(k => {
                const p = data.get(k)!
                const stages = STAGES.filter(s => p[s].students > 0)
                return stages.map((s, i) => (
                  <tr key={`${k}-${s}`} className={i === stages.length - 1 ? 'border-b border-border last:border-0' : ''}>
                    {!single && (
                      <th scope="row" className="py-2 pr-4 text-left font-semibold text-dark-text whitespace-nowrap align-top">
                        {i === 0 ? groupMeta(k).label : ''}
                      </th>
                    )}
                    <td className="py-2 pr-4 text-dark-text">{STAGE_LABELS[s]}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-dark-text">{num(p[s].students)}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-dark-text">{num(p[s].completed)}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-dark-text">{pct(p[s].completed, p[s].students)}</td>
                    <td className="py-2 pl-3 text-right tabular-nums text-dark-text">
                      {s === 'advanced' ? '—' : `${num(p[s].wentOn)} (${pct(p[s].wentOn, p[s].students)})`}
                    </td>
                  </tr>
                ))
              })}
            </tbody>
          </table>
        </div>
      )}
    </SectionShell>
  )
}
