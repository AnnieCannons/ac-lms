import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServerSupabaseClient: vi.fn(), createServiceSupabaseClient: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))

import {
  addHardwareNote,
  addToHardwareWaitlist,
  getHardwareDropPrompt,
  saveHardwareSubscription,
  updateHardwareTicket,
  deleteHardwareSubscription,
  recordHardwareReplacement,
  removeFromHardwareWaitlist,
  transferHardwareOwnership,
  cancelHardwareReturn,
  confirmHardwareLost,
  loanHardwareDevice,
  markHardwareAwaitingReturn,
  markHardwarePrepped,
  receiveHardwareDevices,
  searchHardwareStudents,
  createHardwareDevice,
  createHardwarePurchaseBatch,
  setHardwareDeviceStatus,
  updateHardwareDevice,
} from '@/lib/hardware-actions'
import { emptyDeviceInput, type BatchInput } from '@/lib/hardware'
import { createServerSupabaseClient, createServiceSupabaseClient } from '@/lib/supabase/server'

// Thenable chain: every method returns the chain; awaiting it resolves to `result`.
function chain(result: unknown, log?: [string, unknown[]][]) {
  const c: unknown = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve(result).then(res)
      return (...args: unknown[]) => { log?.push([String(prop), args]); return c }
    },
  })
  return c as never
}

function signedInAs(role: string) {
  vi.mocked(createServerSupabaseClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: 'me' } } }) },
    from: () => chain({ data: { role } }),
  } as never)
}

/** Service client whose `from(table)` resolves to the result given for that table. */
function serviceWith(results: Record<string, unknown>, log: [string, unknown[]][] = []) {
  vi.mocked(createServiceSupabaseClient).mockReturnValue({
    from: (table: string) => { log.push(['from', [table]]); return chain(results[table] ?? { data: null, error: null }, log) },
  } as never)
  return log
}

const batch: BatchInput = {
  kind: 'laptop', purchasedOn: '2026-10-01', vendor: 'Back Market', makeModel: 'Dell Latitude 5420', modelYear: '2021',
  condition: 'refurbished', unitCost: '289.99', warrantyEndsOn: '', notes: '', identifiers: 'SN1\nSN2', count: '',
}

beforeEach(() => vi.clearAllMocks())

describe('staff-only actions', () => {
  it.each(['student', 'ta', ''])('rejects role %j and never touches the service client', async role => {
    signedInAs(role)
    const laptop = { ...emptyDeviceInput('laptop'), serialNumber: 'SN1' }
    expect(await createHardwareDevice(laptop)).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await createHardwarePurchaseBatch(batch)).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await updateHardwareDevice('d1', laptop)).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await setHardwareDeviceStatus('d1', 'retired', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await addHardwareNote('d1', 'hi')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })
})

describe('createHardwarePurchaseBatch', () => {
  it('refuses the whole batch when a serial is already in the tracker, ignoring case', async () => {
    signedInAs('staff')
    const log = serviceWith({ hardware_devices: { data: [{ serial_number: 'sn2 ' }], error: null } })
    expect(await createHardwarePurchaseBatch(batch)).toEqual({ ok: false, error: 'Already in the tracker: SN2' })
    expect(log.some(([m, a]) => m === 'from' && a[0] === 'hardware_purchase_batches')).toBe(false)
  })

  it('creates one device per serial with the shared details', async () => {
    signedInAs('instructor')
    const inserts: [string, unknown][] = []
    const devices = { data: [{ id: 'd1' }, { id: 'd2' }], error: null }
    vi.mocked(createServiceSupabaseClient).mockReturnValue({
      from: (table: string) => {
        const result = table === 'hardware_purchase_batches' ? { data: { id: 'b1' }, error: null }
          : table === 'hardware_devices' ? { data: [], error: null } : { data: null, error: null }
        const log: [string, unknown[]][] = []
        const c = chain(result, log)
        return new Proxy({}, {
          get(_, prop) {
            if (prop === 'insert') return (rows: unknown) => {
              inserts.push([table, rows])
              return table === 'hardware_devices' ? chain(devices) : c
            }
            return (c as Record<string, unknown>)[prop as string]
          },
        })
      },
    } as never)

    expect(await createHardwarePurchaseBatch(batch)).toEqual({ ok: true, batchId: 'b1', created: 2 })
    const deviceRows = inserts.find(([t]) => t === 'hardware_devices')![1] as Record<string, unknown>[]
    expect(deviceRows).toHaveLength(2)
    expect(deviceRows[0]).toMatchObject({ kind: 'laptop', serial_number: 'SN1', model_year: 2021, condition: 'refurbished', purchase_batch_id: 'b1' })
    expect(deviceRows[1]).toMatchObject({ serial_number: 'SN2' })
  })
})

describe('setHardwareDeviceStatus', () => {
  it('refuses loan statuses, which come from a loan', async () => {
    signedInAs('admin')
    expect(await setHardwareDeviceStatus('d1', 'on_loan', '')).toEqual({ ok: false, error: 'That status is set from a loan, not by hand.' })
  })

  it('refuses a device that is with a student', async () => {
    signedInAs('admin')
    serviceWith({ hardware_devices: { data: { status: 'on_loan', current_holder_id: 's1' }, error: null } })
    expect(await setHardwareDeviceStatus('d1', 'retired', '')).toMatchObject({ ok: false })
  })
})

describe('loans and returns', () => {
  it.each(['student', 'ta'])('rejects a %s for every loan action', async role => {
    signedInAs(role)
    expect(await loanHardwareDevice('d1', 's1', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await markHardwareAwaitingReturn(['d1'], '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await cancelHardwareReturn('d1', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await receiveHardwareDevices(['d1'], 'needs_prep', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await markHardwarePrepped('d1')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await confirmHardwareLost('d1', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await searchHardwareStudents('ana')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })

  it('only loans to a student', async () => {
    signedInAs('staff')
    serviceWith({ users: { data: { id: 'x', role: 'instructor' }, error: null } })
    expect(await loanHardwareDevice('d1', 'x', '')).toEqual({ ok: false, error: 'Choose a student.' })
  })

  it('refuses to loan a device that is not in stock', async () => {
    signedInAs('staff')
    const log = serviceWith({
      users: { data: { id: 's1', role: 'student' }, error: null },
      hardware_devices: { data: [], error: null },
    })
    expect(await loanHardwareDevice('d1', 's1', '')).toEqual({ ok: false, error: 'Only a device that is in stock can be loaned.' })
    expect(log.some(([m, a]) => m === 'eq' && a[0] === 'status' && a[1] === 'in_stock')).toBe(true)
    expect(log.some(([m, a]) => m === 'from' && a[0] === 'hardware_events')).toBe(false)
  })

  it('loaning a laptop in person stops their class shipment asking for one, and frees the one picked', async () => {
    signedInAs('staff')
    const line = { id: 'l1', student_id: 's1', send_laptop: true, laptop_device_id: 'other', wifi_kind: null, laptop_shipment_id: null, wifi_shipment_id: null }
    const updateFor = (kind: string) => {
      const log = serviceWith({
        users: { data: { id: 's1', role: 'student' }, error: null },
        hardware_devices: { data: [{ id: 'd1', kind }], error: null },
        hardware_class_shipment_students: { data: [line], error: null },
      })
      return loanHardwareDevice('d1', 's1', '').then(res => {
        expect(res).toEqual({ ok: true })
        return log.filter(([m]) => m === 'update').map(([, a]) => a[0]).find(u => 'send_laptop' in (u as object))
      })
    }
    expect(await updateFor('laptop')).toMatchObject({ send_laptop: false, laptop_device_id: null, wifi_kind: 'none', updated_by: 'me' })
    expect(await updateFor('hotspot')).toBeUndefined()
  })

  it('opens a return request with the first reminder 48 hours out', async () => {
    signedInAs('instructor')
    const log = serviceWith({ hardware_devices: { data: [{ id: 'd1', current_holder_id: 's1' }], error: null } })
    expect(await markHardwareAwaitingReturn(['d1', 'd1'], 'dropped')).toEqual({ ok: true, marked: 1 })
    const insert = log.find(([m], i) => m === 'insert' && log[i - 1]?.[0] === 'from' && log[i - 1][1][0] === 'hardware_return_requests')!
    const row = (insert[1][0] as Record<string, string>[])[0]
    expect(row).toMatchObject({ device_id: 'd1', student_id: 's1', requested_by: 'me' })
    expect(new Date(row.next_reminder_at).getTime() - new Date(row.requested_at).getTime()).toBe(48 * 60 * 60 * 1000)
  })

  it('receives a device: clears the holder, closes the request and records the student', async () => {
    signedInAs('admin')
    const log = serviceWith({ hardware_devices: { data: [{ id: 'd1', current_holder_id: 's1' }], error: null } })
    expect(await receiveHardwareDevices(['d1'], 'needs_prep', 'scratched lid')).toEqual({ ok: true, received: 1 })
    expect(log.some(([m, a]) => m === 'update' && (a[0] as Record<string, unknown>).current_holder_id === null && (a[0] as Record<string, unknown>).status === 'needs_prep')).toBe(true)
    expect(log.some(([m, a]) => m === 'update' && (a[0] as Record<string, unknown>).closed_reason === 'received')).toBe(true)
    const event = log.find(([m, a]) => m === 'insert' && Array.isArray(a[0]) && (a[0] as Record<string, unknown>[])[0]?.type === 'received')!
    expect((event[1][0] as Record<string, unknown>[])[0]).toMatchObject({ device_id: 'd1', student_id: 's1', notes: 'Next: Needs prep\nscratched lid' })
  })

  it('refuses an invalid next status after receiving', async () => {
    signedInAs('admin')
    expect(await receiveHardwareDevices(['d1'], 'lost' as never, '')).toEqual({ ok: false, error: 'Choose what happens next.' })
  })

  it('only marks lost a device that is awaiting return', async () => {
    signedInAs('admin')
    serviceWith({ hardware_devices: { data: [], error: null } })
    expect(await confirmHardwareLost('d1', '')).toMatchObject({ ok: false })
  })
})

describe('ownership, replacements and waitlist', () => {
  const replacement = {
    studentId: 's1', kind: 'laptop' as const, oldDeviceId: 'old', newDeviceId: 'new', oldComingBack: true,
    writeOff: '' as const, writeOffReason: '', overrideNote: '', notes: '',
  }

  it.each(['student', 'ta'])('rejects a %s', async role => {
    signedInAs(role)
    expect(await transferHardwareOwnership('d1', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await recordHardwareReplacement(replacement)).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await addToHardwareWaitlist('s1', 'hotspot', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await removeFromHardwareWaitlist('w1')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })

  it('only transfers a laptop that is on loan', async () => {
    signedInAs('staff')
    const log = serviceWith({ hardware_devices: { data: [], error: null } })
    expect(await transferHardwareOwnership('d1', '')).toEqual({ ok: false, error: 'Only a laptop that is on loan can be transferred.' })
    expect(log.some(([m, a]) => m === 'eq' && a[0] === 'kind' && a[1] === 'laptop')).toBe(true)
    expect(log.some(([m, a]) => m === 'eq' && a[0] === 'status' && a[1] === 'on_loan')).toBe(true)
  })

  it('needs an override note for a second laptop replacement', async () => {
    signedInAs('instructor')
    vi.mocked(createServiceSupabaseClient).mockReturnValue({
      from: (table: string) => chain(
        table === 'users' ? { data: { id: 's1', role: 'student' }, error: null }
          : table === 'hardware_replacements' ? { count: 1, data: null, error: null }
          : { data: null, error: null },
      ),
    } as never)
    expect(await recordHardwareReplacement(replacement)).toMatchObject({ ok: false, error: expect.stringMatching(/already used their laptop replacement/) })
  })

  it('refuses to replace a laptop that is not with the student', async () => {
    signedInAs('instructor')
    vi.mocked(createServiceSupabaseClient).mockReturnValue({
      from: (table: string) => chain(
        table === 'users' ? { data: { id: 's1', role: 'student' }, error: null }
          : table === 'hardware_replacements' ? { count: 0, data: null, error: null }
          : { data: { id: 'old', status: 'on_loan', kind: 'laptop', current_holder_id: 'someone-else' }, error: null },
      ),
    } as never)
    expect(await recordHardwareReplacement(replacement)).toEqual({ ok: false, error: 'That laptop is not with this student.' })
  })

  it('says so when a student is already on the waitlist', async () => {
    signedInAs('staff')
    vi.mocked(createServiceSupabaseClient).mockReturnValue({
      from: (table: string) => chain(table === 'users' ? { data: { id: 's1', role: 'student' }, error: null } : { data: null, error: { code: '23505', message: 'dup' } }),
    } as never)
    expect(await addToHardwareWaitlist('s1', 'hotspot', '')).toEqual({ ok: false, error: 'This student is already waiting for one.' })
  })
})

describe('getHardwareDropPrompt', () => {
  it('rejects a TA', async () => {
    signedInAs('ta')
    expect(await getHardwareDropPrompt('s1')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })

  it('returns nothing when the student has nothing on loan', async () => {
    signedInAs('instructor')
    serviceWith({ hardware_devices: { data: [], error: null } })
    expect(await getHardwareDropPrompt('s1')).toEqual({ ok: true, prompt: null })
  })

  it('lists loaned items and the current courses they are still a student in', async () => {
    signedInAs('instructor')
    serviceWith({
      hardware_devices: { data: [{ id: 'd1', asset_tag: 'LAP-001', kind: 'laptop', make_model: 'Dell' }], error: null },
      users: { data: { id: 's1', name: 'Ana', email: 'a@x.org' }, error: null },
      course_enrollments: { data: [
        { courses: { name: 'Intro to Programming (Sept 2099)', start_date: '2099-10-05', end_date: null, archived: false, is_template: false } },
        { courses: { name: 'Old course', start_date: '2020-01-01', end_date: '2020-04-01', archived: false, is_template: false } },
        { courses: { name: 'Archived', start_date: '2099-01-01', end_date: null, archived: true, is_template: false } },
      ], error: null },
    })
    const res = await getHardwareDropPrompt('s1')
    expect(res).toMatchObject({ ok: true, prompt: { student: { id: 's1' }, items: [{ asset_tag: 'LAP-001' }], otherCourses: ['Intro to Programming (Sept 2099)'] } })
  })
})

describe('hotspot plans', () => {
  const plan = { carrier: 'Mission Telecom', plan: '', startsOn: '2026-10-01', endsOn: '2027-10-01', cost: '120', accountNumber: '', lineNumber: '', notes: '' }

  it.each(['student', 'ta'])('rejects a %s', async role => {
    signedInAs(role)
    expect(await saveHardwareSubscription('d1', null, plan)).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await deleteHardwareSubscription('p1')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })

  it('only adds plans to hotspots', async () => {
    signedInAs('staff')
    serviceWith({ hardware_devices: { data: { kind: 'laptop' }, error: null } })
    expect(await saveHardwareSubscription('d1', null, plan)).toEqual({ ok: false, error: 'Only hotspots have plans.' })
  })

  it('checks the dates', async () => {
    signedInAs('staff')
    expect(await saveHardwareSubscription('d1', null, { ...plan, endsOn: '2026-09-01' })).toEqual({ ok: false, error: 'The end date must be after the start date.' })
  })
})

describe('updateHardwareTicket', () => {
  it.each(['student', 'ta'])('rejects a %s', async role => {
    signedInAs(role)
    expect(await updateHardwareTicket('t1', { status: 'resolved' })).toEqual({ ok: false, error: 'Not authorized.' })
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })

  it('refuses an unknown status', async () => {
    signedInAs('staff')
    expect(await updateHardwareTicket('t1', { status: 'closed' as never })).toEqual({ ok: false, error: 'Choose a valid status.' })
  })

  it('only matches tickets to students', async () => {
    signedInAs('staff')
    vi.mocked(createServiceSupabaseClient).mockReturnValue({
      from: (table: string) => chain(table === 'hardware_tickets'
        ? { data: { id: 't1', status: 'open', student_id: null, device_id: null }, error: null }
        : { data: { role: 'instructor' }, error: null }),
    } as never)
    expect(await updateHardwareTicket('t1', { studentId: 'x' })).toEqual({ ok: false, error: 'Choose a student.' })
  })
})

describe('TA access (day-to-day only)', () => {
  // A real TA: a student account with a TA enrollment in some course.
  function signedInAsTa() {
    vi.mocked(createServerSupabaseClient).mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id: 'ta1' } } }) },
      from: (table: string) => chain(table === 'course_enrollments' ? { data: [{ course_id: 'c1' }] } : { data: { name: 'Tia', role: 'student' } }),
    } as never)
  }
  const laptop = { ...emptyDeviceInput('laptop'), serialNumber: 'SN1' }

  it('refuses setup work before touching the database', async () => {
    signedInAsTa()
    expect(await createHardwareDevice(laptop)).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await createHardwarePurchaseBatch(batch)).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await updateHardwareDevice('d1', laptop)).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await markHardwareAwaitingReturn(['d1'], '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await confirmHardwareLost('d1', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await transferHardwareOwnership('d1', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await addToHardwareWaitlist('s1', 'hotspot', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await deleteHardwareSubscription('p1')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(await setHardwareDeviceStatus('d1', 'retired', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })

  it('lets a TA do day-to-day work', async () => {
    signedInAsTa()
    serviceWith({
      users: { data: { id: 's1', role: 'student' }, error: null },
      hardware_devices: { data: [{ id: 'd1', kind: 'laptop' }], error: null },
    })
    expect(await loanHardwareDevice('d1', 's1', '')).toEqual({ ok: true })
    expect(await addHardwareNote('d1', 'charger missing')).toEqual({ ok: true })
  })

  it('lets a TA set needs prep, but no other status by hand', async () => {
    signedInAsTa()
    serviceWith({ hardware_devices: { data: { status: 'in_stock', current_holder_id: null }, error: null } })
    expect(await setHardwareDeviceStatus('d1', 'needs_prep', '')).toEqual({ ok: true })
  })

  it('refuses a student with no TA enrollment', async () => {
    vi.mocked(createServerSupabaseClient).mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id: 's9' } } }) },
      from: (table: string) => chain(table === 'course_enrollments' ? { data: [] } : { data: { name: 'Sam', role: 'student' } }),
    } as never)
    expect(await loanHardwareDevice('d1', 's1', '')).toEqual({ ok: false, error: 'Not authorized.' })
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })
})
