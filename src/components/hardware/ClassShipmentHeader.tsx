import Link from 'next/link'

export type ClassShipmentStep = 'assign' | 'review' | 'tracking'

/** The shipment's name and its three steps, on every class shipment page. */
export default function ClassShipmentHeader({ id, name, step, assignHref, progress }: {
  id: string
  name: string
  step: ClassShipmentStep
  /** The student to go to for step 1 */
  assignHref: string | null
  progress: string
}) {
  const base = `/instructor/hardware/class-shipments/${id}`
  const steps: { key: ClassShipmentStep; label: string; href: string | null }[] = [
    { key: 'assign', label: '1. Assign equipment', href: assignHref },
    { key: 'review', label: '2. Review and pack', href: base },
    { key: 'tracking', label: '3. Add tracking', href: `${base}/tracking` },
  ]
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-bold text-dark-text">{name}</h1>
      <p className="text-sm text-muted-text mt-1">{progress}</p>
      <ol className="flex flex-wrap gap-2 mt-4">
        {steps.map(s => {
          const cls = `block text-sm font-semibold px-4 py-2 rounded-full border ${step === s.key ? 'border-teal-primary text-teal-primary' : 'border-border text-muted-text'}`
          return (
            <li key={s.key}>
              {s.href
                ? <Link href={s.href} aria-current={step === s.key ? 'step' : undefined} className={`${cls} hover:text-dark-text`}>{s.label}</Link>
                : <span className={cls}>{s.label}</span>}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
