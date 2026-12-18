'use client'

import { useState } from 'react'
import DatePickerField from '@/components/ui/DatePickerField'
import { createClient } from '@/lib/supabase/client'
import { formatPublishAt, isLive, isoToPacificInput, pacificInputToIso, schedulePatch, publishPatch } from '@/lib/publish-schedule'

// "Schedule" control for a draft module or assignment. Saves published=false + publish_at, and
// the item goes live on its own when that time passes (see src/lib/publish-schedule.ts).
// Hidden once the item is live. Times are Pacific.
export default function SchedulePublish({
  table, id, published, publishAt, onChanged,
}: {
  table: 'modules' | 'assignments'
  id: string
  published: boolean
  publishAt: string | null | undefined
  onChanged: (publishAt: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(publishAt ? isoToPacificInput(publishAt) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (isLive({ published, publish_at: publishAt })) return null
  const scheduled = !!publishAt

  async function save(next: string | null) {
    setSaving(true)
    setError(null)
    const supabase = createClient()
    const patch = next ? schedulePatch(next) : publishPatch(false)
    const { error: err } = await supabase.from(table).update(patch).eq('id', id)
    setSaving(false)
    if (err) { setError(err.message); return }
    onChanged(next)
    setOpen(false)
  }

  const iso = value ? pacificInputToIso(value) : null

  return (
    <span className="relative inline-block" onClick={e => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={`text-xs shrink-0 font-medium px-2 py-0.5 rounded-full border transition-colors ${
          scheduled
            ? 'badge-amber'
            : 'border-border text-muted-text hover:border-teal-primary hover:text-teal-primary'
        }`}
        aria-label={scheduled ? 'Change scheduled publish time' : 'Schedule publishing'}
      >
        {scheduled ? `Goes live ${formatPublishAt(publishAt!)}` : 'Schedule'}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 w-72 bg-surface border border-border rounded-xl shadow-lg p-3 space-y-2 text-left">
          <DatePickerField
            label="Publish on (Pacific time)"
            value={value}
            onChange={setValue}
            withTime
            unifiedPopup
            placeholder="Pick a date and time"
            minDate={new Date()}
          />
          {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || !iso}
              onClick={() => {
                if (iso && Date.parse(iso) <= Date.now()) { setError('That time has already passed. Pick a later one, or just publish it.'); return }
                save(iso)
              }}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-teal-primary [color:var(--color-background)] disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Schedule'}
            </button>
            {scheduled && (
              <button type="button" disabled={saving} onClick={() => { setValue(''); save(null) }} className="text-xs text-muted-text hover:text-red-500">
                Clear schedule
              </button>
            )}
            <button type="button" onClick={() => setOpen(false)} className="text-xs text-muted-text ml-auto">Cancel</button>
          </div>
        </div>
      )}
    </span>
  )
}
