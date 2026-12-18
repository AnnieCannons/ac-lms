import { describe, it, expect } from 'vitest'
import { isLive, isScheduled, livePostgrestFilter, publishPatch, schedulePatch } from '@/lib/publish-schedule'

const now = Date.parse('2026-12-18T12:00:00Z')

describe('publish-schedule', () => {
  it('published is live regardless of schedule', () => {
    expect(isLive({ published: true, publish_at: '2027-01-01T00:00:00Z' }, now)).toBe(true)
  })
  it('draft with no schedule is not live', () => {
    expect(isLive({ published: false }, now)).toBe(false)
    expect(isLive({ published: false, publish_at: null }, now)).toBe(false)
  })
  it('draft goes live once publish_at passes', () => {
    expect(isLive({ published: false, publish_at: '2026-12-18T11:59:59Z' }, now)).toBe(true)
    expect(isLive({ published: false, publish_at: '2026-12-18T12:00:01Z' }, now)).toBe(false)
  })
  it('isScheduled only for future drafts', () => {
    expect(isScheduled({ published: false, publish_at: '2027-01-01T00:00:00Z' }, now)).toBe(true)
    expect(isScheduled({ published: false, publish_at: '2026-01-01T00:00:00Z' }, now)).toBe(false)
    expect(isScheduled({ published: true, publish_at: '2027-01-01T00:00:00Z' }, now)).toBe(false)
  })
  it('builds the filter and patches', () => {
    expect(livePostgrestFilter(new Date(now))).toBe('published.eq.true,publish_at.lte.2026-12-18T12:00:00.000Z')
    expect(publishPatch(true)).toEqual({ published: true, publish_at: null })
    expect(schedulePatch('x')).toEqual({ published: false, publish_at: 'x' })
  })
})

import { pacificInputToIso, isoToPacificInput, formatPublishAt } from '@/lib/publish-schedule'

describe('pacific helpers', () => {
  it('converts winter (PST, UTC-8) and summer (PDT, UTC-7)', () => {
    expect(pacificInputToIso('2026-12-20T08:00')).toBe('2026-12-20T16:00:00.000Z')
    expect(pacificInputToIso('2026-07-01T08:00')).toBe('2026-07-01T15:00:00.000Z')
  })
  it('round-trips and formats', () => {
    expect(isoToPacificInput('2026-12-20T16:00:00.000Z')).toBe('2026-12-20T08:00')
    expect(formatPublishAt('2026-12-20T16:00:00.000Z')).toBe('Dec 20, 8:00 AM PT')
  })
  it('rejects malformed input', () => {
    expect(pacificInputToIso('')).toBeNull()
  })
})
