import type { createServiceSupabaseClient } from '@/lib/supabase/server'
import { DEVICE_COLUMNS, loadDevices, loadPeople, loadReservations, type Person } from '@/lib/hardware-server'
import { loadCohortEquipment, loadCohorts, needsFor } from '@/lib/onboarding-server'
import { courseIsCurrent, type DeviceKind, type HardwareDevice } from '@/lib/hardware'
import { pacificToday } from '@/lib/hardware-reminders'
import { SHIPMENT_COLUMNS, type Shipment, type StudentNeeds, type WifiChoice } from '@/lib/hardware-shipping'
import {
  LINE_COLUMNS,
  boxesFor,
  boxIssues,
  lineIsOpen,
  lineState,
  laptopGivenElsewhere,
  linkShipment,
  currentWifi,
  wifiChoiceMoved,
  wifiKindToSend,
  type Box,
  type ClassShipmentLine,
  type LineState,
  type WifiKind,
} from '@/lib/hardware-class-shipments'

// Server-only loaders for class shipments. Callers check access first.

type Admin = ReturnType<typeof createServiceSupabaseClient>

export type ClassShipment = { id: string; name: string; course_id: string | null; created_at: string }
const SHIPMENT_FIELDS = 'id, name, course_id, created_at'

export type ClassShipmentRow = {
  line: ClassShipmentLine
  student: Person
  needs: StudentNeeds
  /** What they already have, not counting anything in this shipment */
  held: HardwareDevice[]
  heldKinds: DeviceKind[]
  /** Their wifi choice, from their record (or what already shipped) */
  wifi: WifiChoice
  expectedWifi: WifiKind
  state: LineState
  issues: string[]
  boxes: (Box & { issues: string[]; shipment: Shipment | null })[]
}

export type ClassShipmentView = {
  shipment: ClassShipment
  rows: ClassShipmentRow[]
  /** Devices on any row */
  devices: Map<string, HardwareDevice>
  /** In stock and not set aside for anyone */
  available: HardwareDevice[]
}

export async function loadClassShipment(admin: Admin, id: string): Promise<ClassShipmentView | null> {
  const { data } = await admin.from('hardware_class_shipments').select(SHIPMENT_FIELDS).eq('id', id).maybeSingle()
  const shipment = data as ClassShipment | null
  if (!shipment) return null

  const { data: lineRows } = await admin.from('hardware_class_shipment_students').select(LINE_COLUMNS).eq('class_shipment_id', id)
  const lines = (lineRows as ClassShipmentLine[] | null) ?? []
  const studentIds = lines.map(l => l.student_id)
  const deviceIds = [...new Set(lines.flatMap(l => [l.laptop_device_id, l.wifi_device_id]).filter((d): d is string => !!d))]
  const shipmentIds = [...new Set(lines.flatMap(l => [l.laptop_shipment_id, l.wifi_shipment_id]).filter((d): d is string => !!d))]

  const [people, equipment, inStock, reservations, { data: deviceRows }, { data: boxRows }] = await Promise.all([
    loadPeople(admin, studentIds),
    loadCohortEquipment(admin, studentIds),
    loadDevices(admin, { status: 'in_stock' }),
    loadReservations(admin),
    deviceIds.length ? admin.from('hardware_devices').select(DEVICE_COLUMNS).in('id', deviceIds) : Promise.resolve({ data: [] }),
    shipmentIds.length ? admin.from('hardware_shipments').select(SHIPMENT_COLUMNS).in('id', shipmentIds) : Promise.resolve({ data: [] }),
  ])
  const devices = new Map(((deviceRows ?? []) as HardwareDevice[]).map(d => [d.id, d]))
  const shipments = new Map(((boxRows ?? []) as Shipment[]).map(s => [s.id, s]))

  const rows = lines.map((line): ClassShipmentRow => {
    const student = people.get(line.student_id) ?? { id: line.student_id, name: null, email: '' }
    const needs = needsFor(equipment.needs, line.student_id)
    const held = (equipment.held.get(line.student_id) ?? [])
      .filter(d => d.id !== line.laptop_device_id && d.id !== line.wifi_device_id && d.status !== 'awaiting_return')
    const heldKinds = [...new Set(held.map(d => d.kind))]
    const waiting = [...(equipment.waiting.get(line.student_id)?.keys() ?? [])]
    const wifi: WifiChoice = line.wifi_shipment_id && line.wifi_kind && line.wifi_kind !== 'none' ? line.wifi_kind : currentWifi(needs, waiting)
    const { state, issues } = lineState(line, devices, wifiChoiceMoved(line, wifi, heldKinds))
    return {
      line, student, needs, held, heldKinds, wifi, state, issues,
      expectedWifi: wifiKindToSend(wifi, heldKinds),
      boxes: boxesFor(line).map(b => ({ ...b, issues: boxIssues(line, b, devices), shipment: b.shipmentId ? shipments.get(b.shipmentId) ?? null : null })),
    }
  }).sort((a, b) => (a.student.name ?? a.student.email).localeCompare(b.student.name ?? b.student.email))

  return { shipment, rows, devices, available: inStock.filter(d => !d.current_holder_id && !reservations.has(d.id)) }
}

export type ClassShipmentSummary = ClassShipment & { students: number; open: number }

/** Every class shipment, newest first, with how many students are still open. */
export async function loadClassShipments(admin: Admin): Promise<ClassShipmentSummary[]> {
  const [{ data: shipments }, { data: lines }] = await Promise.all([
    admin.from('hardware_class_shipments').select(SHIPMENT_FIELDS).order('created_at', { ascending: false }).limit(50),
    admin.from('hardware_class_shipment_students').select(LINE_COLUMNS).order('created_at', { ascending: false }).limit(1000),
  ])
  const all = (lines as ClassShipmentLine[] | null) ?? []
  return ((shipments as ClassShipment[] | null) ?? []).map(s => {
    const mine = all.filter(l => l.class_shipment_id === s.id)
    return { ...s, students: mine.length, open: mine.filter(lineIsOpen).length }
  })
}

export type OpenShipment = { id: string; name: string }

/** Students with something still to ship in a class shipment: student id → that shipment. */
export async function loadOpenLineStudents(admin: Admin): Promise<Map<string, OpenShipment>> {
  const [{ data: lines }, { data: shipments }] = await Promise.all([
    admin.from('hardware_class_shipment_students').select(LINE_COLUMNS).order('created_at', { ascending: false }).limit(1000),
    admin.from('hardware_class_shipments').select('id, name'),
  ])
  const names = new Map(((shipments ?? []) as { id: string; name: string }[]).map(s => [s.id, s.name]))
  return new Map(((lines as ClassShipmentLine[] | null) ?? []).filter(lineIsOpen)
    .map(l => [l.student_id, { id: l.class_shipment_id, name: names.get(l.class_shipment_id) ?? 'another shipment' }]))
}

/**
 * Saves a change to a student's row in an unfinished class shipment, if `changeFor` has one.
 * Only ever one row: the one these devices were picked on, else the oldest. Never throws, since
 * the device already went to the student by now: a problem is logged and the caller carries on.
 */
async function updateOpenLine(
  admin: Admin,
  input: { studentId: string; deviceIds: string[]; userId: string },
  changeFor: (line: ClassShipmentLine, wifiNeeded: WifiKind) => Partial<ClassShipmentLine> | null,
): Promise<void> {
  try {
    const { data, error } = await admin.from('hardware_class_shipment_students').select(LINE_COLUMNS).eq('student_id', input.studentId).order('created_at')
    if (error) throw new Error(error.message)
    const open = ((data as ClassShipmentLine[] | null) ?? []).filter(lineIsOpen)
    if (open.length === 0) return

    const picked = (l: ClassShipmentLine) => [l.laptop_device_id, l.wifi_device_id].some(id => !!id && input.deviceIds.includes(id))
    const equipment = await loadCohortEquipment(admin, [input.studentId])
    const heldKinds = [...new Set((equipment.held.get(input.studentId) ?? []).filter(d => d.status !== 'awaiting_return').map(d => d.kind))]
    const wifi = currentWifi(needsFor(equipment.needs, input.studentId), [...(equipment.waiting.get(input.studentId)?.keys() ?? [])])
    for (const line of [...open.filter(picked), ...open.filter(l => !picked(l))]) {
      const change = changeFor(line, wifiKindToSend(wifi, heldKinds))
      if (!change) continue
      const { error: failed } = await admin.from('hardware_class_shipment_students')
        .update({ ...change, updated_by: input.userId, updated_at: new Date().toISOString() }).eq('id', line.id)
      if (failed) throw new Error(failed.message)
      return
    }
  } catch (e) {
    console.error('class shipment: could not update the student’s row', e)
  }
}

/** After a box ships from any page: shows it as shipped on their class shipment, so nobody sends a second one. */
export async function linkToClassShipment(admin: Admin, input: { studentId: string; shipmentId: string; devices: Pick<HardwareDevice, 'id' | 'kind'>[]; userId: string }): Promise<void> {
  await updateOpenLine(admin, { ...input, deviceIds: input.devices.map(d => d.id) },
    (line, wifiNeeded) => linkShipment(line, input.shipmentId, input.devices, wifiNeeded))
}

/** After a student gets a laptop without it being shipped: their class shipment stops asking for one. */
export async function stopSendingLaptop(admin: Admin, input: { studentId: string; laptopId: string; userId: string }): Promise<void> {
  await updateOpenLine(admin, { ...input, deviceIds: [input.laptopId] },
    (line, wifiNeeded) => laptopGivenElsewhere(line, input.laptopId, wifiNeeded))
}

export type VendorWait = { lineId: string; classShipmentId: string; student: Person; kind: 'hotspot' | 'booster'; vendor: string }

/** Hotspots and boosters a vendor is shipping that we don't have the details for yet. */
export async function loadVendorWaits(admin: Admin): Promise<VendorWait[]> {
  const { data } = await admin.from('hardware_class_shipment_students')
    .select('id, class_shipment_id, student_id, wifi_kind, wifi_vendor')
    .eq('wifi_source', 'vendor').in('wifi_kind', ['hotspot', 'booster']).is('wifi_shipment_id', null)
    .order('created_at')
  const rows = (data ?? []) as { id: string; class_shipment_id: string; student_id: string; wifi_kind: 'hotspot' | 'booster'; wifi_vendor: string | null }[]
  const people = await loadPeople(admin, rows.map(r => r.student_id))
  return rows.map(r => ({
    lineId: r.id, classShipmentId: r.class_shipment_id, kind: r.wifi_kind, vendor: r.wifi_vendor ?? 'the vendor',
    student: people.get(r.student_id) ?? { id: r.student_id, name: null, email: '' },
  }))
}

/**
 * Of these students, the ones in a current Enrollment Readiness course who haven't finished
 * one (no Completed row). They can't go in a class shipment. Students in no such course aren't
 * held back, so someone further along can still be sent equipment.
 */
export async function loadUnfinishedStudents(admin: Admin, studentIds: string[], today: string = pacificToday()): Promise<Set<string>> {
  const courseIds = (await loadCohorts(admin)).filter(c => courseIsCurrent(c, today)).map(c => c.id)
  if (courseIds.length === 0 || studentIds.length === 0) return new Set()
  const [enrolled, completed] = await Promise.all([
    admin.from('course_enrollments').select('user_id').in('course_id', courseIds).in('user_id', studentIds).eq('role', 'student'),
    admin.from('course_completions').select('user_id').in('course_id', courseIds).in('user_id', studentIds),
  ])
  // Never treat a failed lookup as "everyone finished"
  const error = enrolled.error ?? completed.error
  if (error) throw new Error(`Could not check who finished Enrollment Readiness: ${error.message}`)
  const done = new Set(((completed.data ?? []) as { user_id: string }[]).map(r => r.user_id))
  return new Set(((enrolled.data ?? []) as { user_id: string }[]).map(r => r.user_id).filter(id => !done.has(id)))
}
