import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceSupabaseClient: vi.fn(), createServerSupabaseClient: vi.fn() }))
vi.mock('@/lib/hardware-access', () => ({ getHardwareActor: vi.fn() }))
vi.mock('@/lib/hardware-actions', () => ({ createHardwareDevice: vi.fn() }))
vi.mock('@/lib/hardware-shipping-actions', () => ({ shipToStudent: vi.fn(), setStudentNeeds: vi.fn(async () => ({ ok: true })) }))
vi.mock('@/lib/onboarding-server', () => ({
  loadCohortEquipment: vi.fn(async () => ({ needs: new Map(), held: new Map(), waiting: new Map(), shipments: new Map(), plans: new Map() })),
  loadCohorts: vi.fn(async () => [{ id: 'er', name: 'Enrollment Readiness', start_date: null, end_date: null }]),
  needsFor: () => ({ laptop: 'needs', wifi: 'none' }),
}))

import { addToClassShipment, createClassShipment, deleteClassShipment, removeFromClassShipment, saveClassShipmentLine, shipClassBox } from '@/lib/hardware-class-shipment-actions'
import { getHardwareActor } from '@/lib/hardware-access'
import { createHardwareDevice } from '@/lib/hardware-actions'
import { setStudentNeeds, shipToStudent } from '@/lib/hardware-shipping-actions'
import { createServiceSupabaseClient } from '@/lib/supabase/server'
import type { LineInput } from '@/lib/hardware-class-shipments'

type Op = [string, unknown[]]
const has = (ops: Op[], name: string) => ops.some(([op]) => op === name)

/** Fake service client: `resolve` answers each query; writes are logged. */
function db(resolve: (table: string, ops: Op[]) => unknown) {
  const writes: { table: string; op: string; row: unknown }[] = []
  vi.mocked(createServiceSupabaseClient).mockReturnValue({
    from: (table: string) => {
      const ops: Op[] = []
      const chain: unknown = new Proxy({}, {
        get(_, prop) {
          if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve(resolve(table, ops)).then(res)
          return (...args: unknown[]) => {
            ops.push([String(prop), args])
            if (['insert', 'update', 'delete'].includes(String(prop))) writes.push({ table, op: String(prop), row: args[0] })
            return chain
          }
        },
      })
      return chain
    },
  } as never)
  return writes
}

const LINES = 'hardware_class_shipment_students'
const line = {
  id: 'l1', class_shipment_id: 'c1', student_id: 'st', send_laptop: true, laptop_device_id: 'lap', charger_included: true, wifi_kind: 'none',
  wifi_source: 'us', wifi_vendor: null, wifi_device_id: null, wifi_separate_box: false, notes: null, laptop_shipment_id: null, wifi_shipment_id: null, created_at: '2026-12-28T00:00:00Z',
}
const laptop = { id: 'lap', kind: 'laptop', asset_tag: 'LAP-001', status: 'in_stock', current_holder_id: null }
const input: LineInput = { sendLaptop: true, laptopDeviceId: 'lap', chargerIncluded: true, wifi: 'none', wifiSource: 'us', wifiVendor: '', wifiDeviceId: null, wifiSeparateBox: false, notes: '' }
const box = { carrier: 'usps' as const, trackingNumber: '9400', shippedOn: '2026-12-28' }

/** Answers for one saved line and a list of devices. */
const world = (l: object, devices: object[] = [laptop], extra: (t: string, ops: Op[]) => unknown = () => undefined) => (table: string, ops: Op[]) => {
  const special = extra(table, ops)
  if (special !== undefined) return special
  if (table === LINES && has(ops, 'maybeSingle')) return { data: l }
  if (table === 'hardware_devices') return { data: has(ops, 'maybeSingle') ? devices[0] ?? null : devices }
  return { data: null, error: null }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getHardwareActor).mockResolvedValue({ userId: 'me', name: 'Me', role: 'staff', canManage: true })
  vi.mocked(shipToStudent).mockResolvedValue({ ok: true, shipmentId: 'b1' })
})

it('refuses TAs and students', async () => {
  for (const actor of [null, { userId: 'ta', name: null, role: 'student', canManage: false }]) {
    vi.mocked(getHardwareActor).mockResolvedValue(actor)
    const no = { ok: false, error: 'Not authorized.' }
    expect(await createClassShipment({ name: 'x', courseId: null, studentIds: ['st'] })).toEqual(no)
    expect(await addToClassShipment('c1', 'st')).toEqual(no)
    expect(await removeFromClassShipment('l1')).toEqual(no)
    expect(await deleteClassShipment('c1')).toEqual(no)
    expect(await saveClassShipmentLine('l1', input)).toEqual(no)
    expect(await shipClassBox('l1', 'main', box)).toEqual(no)
  }
  expect(createServiceSupabaseClient).not.toHaveBeenCalled()
})

describe('starting and cancelling', () => {
  it('won’t put a student in two unfinished shipments, and says which one is open', async () => {
    const writes = db((table, ops) => table === 'users' ? { data: [{ id: 'st' }] } : table === LINES && has(ops, 'select') ? { data: [line] } : { data: [] })
    expect(await createClassShipment({ name: 'Jan', courseId: null, studentIds: ['st'] })).toMatchObject({ ok: false, openShipment: { id: 'c1' } })
    expect(writes).toEqual([])
  })
  it('won’t add a student who hasn’t finished Enrollment Readiness, and will once they have', async () => {
    const answer = (finished: boolean) => (table: string, ops: Op[]) =>
      table === 'users' ? { data: [{ id: 'st' }] }
      : table === 'course_enrollments' ? { data: [{ user_id: 'st' }] }
      : table === 'course_completions' ? { data: finished ? [{ user_id: 'st' }] : [] }
      : table === 'hardware_class_shipments' && has(ops, 'insert') ? { data: { id: 'c1' }, error: null }
      : { data: [], error: null }
    const writes = db(answer(false))
    const refused = { ok: false, error: expect.stringContaining('hasn’t finished Enrollment Readiness') }
    expect(await createClassShipment({ name: 'Jan', courseId: 'er', studentIds: ['st'] })).toEqual(refused)
    expect(await addToClassShipment('c1', 'st')).toEqual(refused)
    expect(writes).toEqual([])
    db(answer(true))
    expect(await createClassShipment({ name: 'Jan', courseId: 'er', studentIds: ['st'] })).toEqual({ ok: true, id: 'c1' })
  })
  it('won’t cancel once something shipped', async () => {
    const writes = db(() => ({ data: [{ laptop_shipment_id: 'b1', wifi_shipment_id: null }], error: null }))
    expect(await deleteClassShipment('c1')).toMatchObject({ ok: false })
    expect(writes).toEqual([])
  })
})

describe('saving a student', () => {
  it('saves a vendor hotspot without a device and updates their wifi choice', async () => {
    const writes = db(world(line))
    expect(await saveClassShipmentLine('l1', { ...input, wifi: 'hotspot', wifiSource: 'vendor', wifiVendor: 'Mission Telecom' })).toEqual({ ok: true })
    expect(writes[0].row).toMatchObject({ laptop_device_id: 'lap', wifi_kind: 'hotspot', wifi_source: 'vendor', wifi_vendor: 'Mission Telecom', wifi_device_id: null })
    expect(setStudentNeeds).toHaveBeenCalledWith('st', { wifi: 'hotspot' })
  })
  it('refuses a laptop set aside for someone else', async () => {
    const writes = db(world(line, [laptop], (table, ops) => table === LINES && has(ops, 'not')
      ? { data: [{ laptop_device_id: 'lap', wifi_device_id: 'x', student_id: 'other', class_shipment_id: 'c2' }] }
      : table === 'users' ? { data: [{ id: 'other', name: 'Sam', email: '' }] } : undefined))
    const res = await saveClassShipmentLine('l1', input)
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining('LAP-001 is set aside for Sam') })
    expect(writes).toEqual([])
  })
  it('never changes a laptop that already shipped', async () => {
    const writes = db(world({ ...line, laptop_shipment_id: 'b1' }))
    await saveClassShipmentLine('l1', { ...input, sendLaptop: false, laptopDeviceId: null })
    expect(writes[0].row).not.toHaveProperty('laptop_device_id')
    expect(writes[0].row).not.toHaveProperty('send_laptop')
  })
})

describe('shipping a box', () => {
  it('ships through shipToStudent and links the box', async () => {
    const writes = db(world(line))
    expect(await shipClassBox('l1', 'main', box)).toEqual({ ok: true })
    expect(shipToStudent).toHaveBeenCalledWith(expect.objectContaining({ studentId: 'st', loanDeviceIds: ['lap'], heldDeviceIds: [], notes: 'Charger included' }))
    expect(writes.at(-1)?.row).toMatchObject({ laptop_shipment_id: 'b1' })
    expect(writes.at(-1)?.row).not.toHaveProperty('wifi_shipment_id')
  })
  it('a retry links the box already recorded instead of telling the student twice', async () => {
    const writes = db(world(line, [{ ...laptop, status: 'on_loan', current_holder_id: 'st' }], t => t === 'hardware_shipments' ? { data: [{ id: 'b0' }] } : undefined))
    expect(await shipClassBox('l1', 'main', box)).toEqual({ ok: true, alreadyShipped: true })
    expect(shipToStudent).not.toHaveBeenCalled()
    expect(writes.at(-1)?.row).toMatchObject({ laptop_shipment_id: 'b0' })
  })
  it('checks tracking before adding a vendor’s hotspot to the tracker', async () => {
    db(world({ ...line, wifi_kind: 'hotspot', wifi_source: 'vendor', wifi_vendor: 'Mission Telecom' }))
    expect(await shipClassBox('l1', 'wifi', { ...box, trackingNumber: ' ' })).toMatchObject({ ok: false })
    expect(createHardwareDevice).not.toHaveBeenCalled()
  })
  it('adds the vendor’s hotspot, then ships it', async () => {
    vi.mocked(createHardwareDevice).mockResolvedValue({ ok: true, id: 'hot' })
    const hot = { id: 'hot', kind: 'hotspot', asset_tag: 'HOT-001', status: 'in_stock', current_holder_id: null }
    const writes = db(world({ ...line, wifi_kind: 'hotspot', wifi_source: 'vendor', wifi_vendor: 'Mission Telecom' }, [hot],
      (t, ops) => t === 'hardware_devices' && has(ops, 'maybeSingle') ? { data: null } : undefined))
    expect(await shipClassBox('l1', 'wifi', { ...box, vendorDevice: { imei: '35', phoneNumber: '', makeModel: '' } })).toEqual({ ok: true })
    expect(createHardwareDevice).toHaveBeenCalledWith(expect.objectContaining({ kind: 'hotspot', imei: '35', notes: 'Shipped to the student by Mission Telecom' }))
    expect(shipToStudent).toHaveBeenCalledWith(expect.objectContaining({ loanDeviceIds: ['hot'] }))
    expect(writes.at(-1)?.row).toMatchObject({ wifi_shipment_id: 'b1' })
  })
})
