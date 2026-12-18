// Scheduled publishing for modules and assignments. An item is live (visible to students, counted
// in gradebooks and missing/late) when it is published OR its publish_at time has passed.
// Nothing flips `published` when the time arrives, so every reader has to apply this check:
// JS filters use isLive(), PostgREST queries use .or(livePostgrestFilter()).
// Manually publishing or unpublishing clears publish_at (see publishPatch).

export type PublishFields = { published?: boolean | null; publish_at?: string | null }

export function isLive(row: PublishFields, now: number = Date.now()): boolean {
  if (row.published === true) return true
  if (!row.publish_at) return false
  const t = Date.parse(row.publish_at)
  return !Number.isNaN(t) && t <= now
}

/** True when the item is waiting on a future publish_at. */
export function isScheduled(row: PublishFields, now: number = Date.now()): boolean {
  return row.published !== true && !!row.publish_at && !isLive(row, now)
}

/** Value for supabase-js `.or(...)`: published, or its publish time has passed. */
export function livePostgrestFilter(now: Date = new Date()): string {
  return `published.eq.true,publish_at.lte.${now.toISOString()}`
}

/** Column patch for a manual publish/unpublish: always clears any schedule. */
export function publishPatch(published: boolean) {
  return { published, publish_at: null as string | null }
}

/** Column patch for scheduling: stays a draft until the time arrives. */
export function schedulePatch(publishAtIso: string) {
  return { published: false, publish_at: publishAtIso }
}

// ── Pacific time helpers for the "Publish on" picker ────────────────────────────────────
const PT = 'America/Los_Angeles'

function ptOffsetMs(at: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: PT, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(at))
  const g = (t: string) => Number(parts.find(p => p.type === t)!.value)
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'))
  return asUtc - Math.floor(at / 1000) * 1000
}

/** 'YYYY-MM-DDTHH:mm' read as Pacific wall-clock time → UTC ISO string. */
export function pacificInputToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!m) return null
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  let t = guess - ptOffsetMs(guess)
  t = guess - ptOffsetMs(t) // settle across a DST boundary
  return new Date(t).toISOString()
}

/** UTC ISO → 'YYYY-MM-DDTHH:mm' in Pacific time (for the picker). */
export function isoToPacificInput(iso: string): string {
  const t = Date.parse(iso)
  const d = new Date(t + ptOffsetMs(t))
  return d.toISOString().slice(0, 16)
}

/** e.g. "Dec 20, 8:00 AM PT" */
export function formatPublishAt(iso: string): string {
  const s = new Intl.DateTimeFormat('en-US', {
    timeZone: PT, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(iso))
  return `${s} PT`
}
