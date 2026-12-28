'use server'

import { createServiceSupabaseClient } from '@/lib/supabase/server'
import { getHardwareActor } from '@/lib/hardware-access'
import { createHardwareDevice } from '@/lib/hardware-actions'
import { setStudentNeeds, shipToStudent } from '@/lib/hardware-shipping-actions'
import { DEVICE_COLUMNS, reservedForSomeoneElse } from '@/lib/hardware-server'
import { loadOpenLineStudents, loadUnfinishedStudents, type OpenShipment } from '@/lib/hardware-class-shipments-server'
import { loadCohortEquipment, needsFor } from '@/lib/onboarding-server'
import { blankToNull, emptyDeviceInput, KIND_LABELS, type DeviceKind, type HardwareDevice } from '@/lib/hardware'
import { isWifiChoice, validateShipInput, type Carrier } from '@/lib/hardware-shipping'
import {
  LINE_COLUMNS,
  boxesFor,
  boxIssues,
  boxNotes,
  sendsLaptop,
  wifiKindToSend,
  type BoxKey,
  type ClassShipmentLine,
  type LineInput,
} from '@/lib/hardware-class-shipments'

// Class shipments: assign equipment to a group of students, then ship it box by box. Setup
// work, so instructors, staff and admins only. Shipping itself goes through shipToStudent.

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string }
type Admin = ReturnType<typeof createServiceSupabaseClient>

const MAX_STUDENTS = 200
const now = () => new Date().toISOString()
const NOT_AUTHORIZED = { ok: false as const, error: 'Not authorized.' }

async function requireStaff(): Promise<string | null> {
  const actor = await getHardwareActor()
  return actor?.canManage ? actor.userId : null
}

async function loadLine(admin: Admin, lineId: string): Promise<ClassShipmentLine | null> {
  const { data } = await admin.from('hardware_class_shipment_students').select(LINE_COLUMNS).eq('id', lineId).maybeSingle()
  return (data as ClassShipmentLine | null) ?? null
}

/** Rows for these students, starting from what each one needs and already has. */
async function newLines(admin: Admin, classShipmentId: string, studentIds: string[], userId: string) {
  const equipment = await loadCohortEquipment(admin, studentIds)
  return studentIds.map(id => {
    const held = (equipment.held.get(id) ?? []).filter(d => d.status !== 'awaiting_return').map(d => d.kind)
    return { class_shipment_id: classShipmentId, student_id: id, send_laptop: sendsLaptop(needsFor(equipment.needs, id), held), updated_by: userId }
  })
}

const NOT_FINISHED = 'hasn’t finished Enrollment Readiness, so they can’t be sent equipment yet. Mark their work Complete first.'

/** Of these ids, the students who can join: finished, and not in another open class shipment. */
async function eligible(admin: Admin, ids: string[]): Promise<{ ids: string[]; busy: OpenShipment | null; unfinished: number }> {
  const [{ data }, open, unfinished] = await Promise.all([
    admin.from('users').select('id').in('id', ids).eq('role', 'student'),
    loadOpenLineStudents(admin),
    loadUnfinishedStudents(admin, ids),
  ])
  const students = ((data ?? []) as { id: string }[]).map(u => u.id)
  const free = students.filter(id => !open.has(id) && !unfinished.has(id))
  return { ids: free, busy: students.map(id => open.get(id)).find(s => !!s) ?? null, unfinished: unfinished.size }
}

export async function createClassShipment(input: { name: string; courseId: string | null; studentIds: string[] }): Promise<Result<{ id: string }> & { openShipment?: OpenShipment }> {
  const userId = await requireStaff()
  if (!userId) return NOT_AUTHORIZED
  const name = input.name.trim()
  if (!name) return { ok: false, error: 'Name the shipment.' }
  if (name.length > 120) return { ok: false, error: 'Keep the name under 120 characters.' }
  const ids = [...new Set(input.studentIds)]
  if (ids.length === 0) return { ok: false, error: 'Choose at least one student.' }
  if (ids.length > MAX_STUDENTS) return { ok: false, error: `Choose at most ${MAX_STUDENTS} students.` }

  const admin = createServiceSupabaseClient()
  const who = await eligible(admin, ids)
  if (who.unfinished) return { ok: false, error: `Someone you chose ${NOT_FINISHED}` }
  if (who.ids.length !== ids.length) {
    return who.busy
      ? { ok: false, error: `These students are already in a shipment that isn’t finished: ${who.busy.name}.`, openShipment: who.busy }
      : { ok: false, error: 'One of those people isn’t a student.' }
  }
  const { data, error } = await admin.from('hardware_class_shipments')
    .insert({ name, course_id: input.courseId, created_by: userId }).select('id').single()
  if (error || !data) return { ok: false, error: error?.message ?? 'Could not start the shipment.' }
  const id = (data as { id: string }).id
  const { error: lineError } = await admin.from('hardware_class_shipment_students').insert(await newLines(admin, id, who.ids, userId))
  if (lineError) {
    await admin.from('hardware_class_shipments').delete().eq('id', id)
    return { ok: false, error: lineError.message }
  }
  return { ok: true, id }
}

export async function addToClassShipment(classShipmentId: string, studentId: string): Promise<Result> {
  const userId = await requireStaff()
  if (!userId) return NOT_AUTHORIZED
  const admin = createServiceSupabaseClient()
  const who = await eligible(admin, [studentId])
  if (who.unfinished) return { ok: false, error: `This student ${NOT_FINISHED}` }
  if (who.ids.length === 0) return { ok: false, error: who.busy ? 'They’re already in an unfinished class shipment.' : 'Choose a student.' }
  const { error } = await admin.from('hardware_class_shipment_students').insert(await newLines(admin, classShipmentId, who.ids, userId))
  if (error?.code === '23505') return { ok: false, error: 'They’re already in this shipment.' }
  return error ? { ok: false, error: error.message } : { ok: true }
}

/** Takes a student out and frees their devices. Refused once anything has shipped. */
export async function removeFromClassShipment(lineId: string): Promise<Result> {
  if (!(await requireStaff())) return NOT_AUTHORIZED
  const admin = createServiceSupabaseClient()
  const { data, error } = await admin.from('hardware_class_shipment_students').delete()
    .eq('id', lineId).is('laptop_shipment_id', null).is('wifi_shipment_id', null).select('id')
  if (error) return { ok: false, error: error.message }
  return data?.length ? { ok: true } : { ok: false, error: 'Something already shipped to this student, so they stay in this shipment.' }
}

/** Cancels a shipment nobody has been sent anything from; its devices are free again. */
export async function deleteClassShipment(id: string): Promise<Result> {
  if (!(await requireStaff())) return NOT_AUTHORIZED
  const admin = createServiceSupabaseClient()
  const { data, error: readError } = await admin.from('hardware_class_shipment_students').select('laptop_shipment_id, wifi_shipment_id').eq('class_shipment_id', id)
  if (readError) return { ok: false, error: readError.message }
  if (((data ?? []) as { laptop_shipment_id: string | null; wifi_shipment_id: string | null }[]).some(l => l.laptop_shipment_id || l.wifi_shipment_id)) {
    return { ok: false, error: 'Something has already shipped, so this can’t be cancelled.' }
  }
  const { error } = await admin.from('hardware_class_shipments').delete().eq('id', id)
  return error ? { ok: false, error: error.message } : { ok: true }
}

/** Checks a picked device is the right kind and can go to this student. */
async function checkDevice(admin: Admin, id: string, kind: DeviceKind, studentId: string): Promise<string | null> {
  const { data } = await admin.from('hardware_devices').select(DEVICE_COLUMNS).eq('id', id).maybeSingle()
  const d = data as HardwareDevice | null
  if (!d || d.kind !== kind) return `Choose a ${KIND_LABELS[kind].toLowerCase()} from the list.`
  if (d.current_holder_id !== studentId && (d.status !== 'in_stock' || d.current_holder_id)) return `${d.asset_tag} isn’t in stock any more.`
  return reservedForSomeoneElse(admin, [id], studentId)
}

/**
 * Saves one student's screen in the walkthrough. Unfinished choices are fine (the overview
 * lists what's missing). Parts that already shipped keep what they shipped with.
 */
export async function saveClassShipmentLine(lineId: string, input: LineInput): Promise<Result> {
  const userId = await requireStaff()
  if (!userId) return NOT_AUTHORIZED
  if (!isWifiChoice(input.wifi)) return { ok: false, error: 'Choose a wifi option.' }
  const admin = createServiceSupabaseClient()
  const line = await loadLine(admin, lineId)
  if (!line) return { ok: false, error: 'That student isn’t in this shipment any more.' }

  const change: Record<string, unknown> = { notes: blankToNull(input.notes), updated_by: userId, updated_at: now() }
  if (!line.laptop_shipment_id) {
    const laptop = input.sendLaptop ? input.laptopDeviceId : null
    if (laptop) {
      const problem = await checkDevice(admin, laptop, 'laptop', line.student_id)
      if (problem) return { ok: false, error: problem }
    }
    Object.assign(change, { send_laptop: input.sendLaptop, laptop_device_id: laptop, charger_included: input.chargerIncluded })
  }
  if (!line.wifi_shipment_id) {
    const equipment = await loadCohortEquipment(admin, [line.student_id])
    const held = (equipment.held.get(line.student_id) ?? [])
      .filter(d => d.id !== line.wifi_device_id && d.status !== 'awaiting_return').map(d => d.kind)
    const kind = wifiKindToSend(input.wifi, held)
    const vendor = kind !== 'none' && input.wifiSource === 'vendor'
    if (vendor && !input.wifiVendor.trim()) return { ok: false, error: 'Enter the vendor shipping it.' }
    // A vendor device added on an earlier try stays with this row
    const device = kind === 'none' ? null
      : vendor ? (line.wifi_source === 'vendor' && line.wifi_kind === kind ? line.wifi_device_id : null)
      : input.wifiDeviceId
    if (device && !vendor) {
      const problem = await checkDevice(admin, device, kind as DeviceKind, line.student_id)
      if (problem) return { ok: false, error: problem }
    }
    Object.assign(change, {
      wifi_kind: kind,
      wifi_source: vendor ? 'vendor' : 'us',
      wifi_vendor: vendor ? input.wifiVendor.trim() : null,
      wifi_device_id: device,
      wifi_separate_box: kind !== 'none' && !vendor && input.wifiSeparateBox,
    })
  }
  const { error } = await admin.from('hardware_class_shipment_students').update(change).eq('id', lineId)
  if (error?.code === '23505') return { ok: false, error: 'That device was just picked for another student. Choose another.' }
  if (error) return { ok: false, error: error.message }

  // The student's wifi choice lives in one place, so the onboarding and hardware pages agree.
  if (!line.wifi_shipment_id) {
    const res = await setStudentNeeds(line.student_id, { wifi: input.wifi })
    if (!res.ok) return res
  }
  return { ok: true }
}

export type ShipBoxInput = {
  carrier: Carrier
  trackingNumber: string
  shippedOn: string
  /** For a device coming from a vendor: what identifies it (a hotspot's IMEI or phone number) */
  vendorDevice?: { imei: string; phoneNumber: string; makeModel: string }
}

/** The device a vendor is sending: already in the tracker (by IMEI), or added now. */
async function vendorDeviceId(admin: Admin, line: ClassShipmentLine, input: ShipBoxInput): Promise<Result<{ id: string }>> {
  const kind = line.wifi_kind as 'hotspot' | 'booster'
  const imei = input.vendorDevice?.imei.trim() ?? ''
  if (kind === 'hotspot' && imei) {
    const { data } = await admin.from('hardware_devices').select(DEVICE_COLUMNS).eq('imei', imei).maybeSingle()
    if (data) {
      const problem = await checkDevice(admin, (data as HardwareDevice).id, 'hotspot', line.student_id)
      return problem ? { ok: false, error: problem } : { ok: true, id: (data as HardwareDevice).id }
    }
  }
  return createHardwareDevice({
    ...emptyDeviceInput(kind),
    imei: kind === 'hotspot' ? imei : '',
    phoneNumber: kind === 'hotspot' ? input.vendorDevice?.phoneNumber ?? '' : '',
    makeModel: input.vendorDevice?.makeModel ?? '',
    notes: `Shipped to the student by ${line.wifi_vendor ?? 'the vendor'}`,
  })
}

/**
 * Records one box as shipped: loans what's in it, saves the tracking number and tells the
 * student. Safe to retry: a box that was already recorded is linked, not sent twice.
 */
export async function shipClassBox(lineId: string, boxKey: BoxKey, input: ShipBoxInput): Promise<Result<{ alreadyShipped?: boolean }>> {
  const userId = await requireStaff()
  if (!userId) return NOT_AUTHORIZED
  const admin = createServiceSupabaseClient()
  let line = await loadLine(admin, lineId)
  if (!line) return { ok: false, error: 'That student isn’t in this shipment any more.' }
  let box = boxesFor(line).find(b => b.key === boxKey)
  if (!box) return { ok: false, error: 'This box changed. Refresh and try again.' }
  if (box.shipmentId) return { ok: true, alreadyShipped: true }

  const shared = { studentId: line.student_id, carrier: input.carrier, trackingNumber: input.trackingNumber, shippedOn: input.shippedOn, notes: boxNotes(line, box) }
  // Check the tracking details before a vendor's device is added to the tracker
  const invalid = validateShipInput({ ...shared, loanDeviceIds: ['check'], heldDeviceIds: [] })
  if (invalid) return { ok: false, error: invalid }

  if (box.vendor && !line.wifi_device_id) {
    const made = await vendorDeviceId(admin, line, input)
    if (!made.ok) return made
    const { error } = await admin.from('hardware_class_shipment_students').update({ wifi_device_id: made.id, updated_by: userId, updated_at: now() }).eq('id', lineId)
    if (error) return { ok: false, error: error.message }
    line = { ...line, wifi_device_id: made.id }
    box = boxesFor(line).find(b => b.key === boxKey)!
  }

  const { data } = await admin.from('hardware_devices').select(DEVICE_COLUMNS).in('id', box.deviceIds)
  const devices = new Map(((data ?? []) as HardwareDevice[]).map(d => [d.id, d]))
  const issues = boxIssues(line, box, devices)
  if (issues.length) return { ok: false, error: issues.join('. ') }

  const link = async (shipmentId: string) => {
    const ids: Record<string, unknown> = { updated_by: userId, updated_at: now() }
    if (box!.kinds.includes('laptop')) ids.laptop_shipment_id = shipmentId
    if (box!.kinds.some(k => k !== 'laptop')) ids.wifi_shipment_id = shipmentId
    const { error } = await admin.from('hardware_class_shipment_students').update(ids).eq('id', lineId)
    return error
  }

  const held = box.deviceIds.filter(id => devices.get(id)?.current_holder_id === line!.student_id)
  if (held.length === box.deviceIds.length) {
    // Already with them: shipped from another page, or an earlier try that didn't finish here
    const { data: past } = await admin.from('hardware_shipments').select('id')
      .eq('student_id', line.student_id).contains('device_ids', box.deviceIds).gte('created_at', line.created_at)
      .order('created_at', { ascending: false }).limit(1)
    const found = ((past ?? []) as { id: string }[])[0]
    if (found) {
      const error = await link(found.id)
      return error ? { ok: false, error: error.message } : { ok: true, alreadyShipped: true }
    }
  }

  const res = await shipToStudent({ ...shared, loanDeviceIds: box.deviceIds.filter(id => !held.includes(id)), heldDeviceIds: held })
  if (!res.ok) return res
  const error = await link(res.shipmentId)
  return error ? { ok: false, error: `It shipped and the student was told, but this page couldn’t be updated (${error.message}). Try again to finish; they won’t be told twice.` } : { ok: true }
}
