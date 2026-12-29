// Pure rules for class shipments: assigning equipment to a group of students, then shipping it
// box by box (no database access). See _plans/hardware-class-shipments.md.

import { KIND_LABELS, serialKey, type DeviceKind, type HardwareDevice } from '@/lib/hardware'
import { kindList, shipmentLabel, trackingUrl, type ShipmentTracking, type StudentNeeds, type WifiChoice } from '@/lib/hardware-shipping'

export const DEFAULT_HOTSPOT_VENDOR = 'Mission Telecom'

export type WifiKind = 'none' | 'hotspot' | 'booster'
export type WifiSource = 'us' | 'vendor'

/** One student's row in a class shipment. */
export type ClassShipmentLine = {
  id: string
  class_shipment_id: string
  student_id: string
  send_laptop: boolean
  laptop_device_id: string | null
  charger_included: boolean
  /** The wifi device being sent; null until staff have gone through this student */
  wifi_kind: WifiKind | null
  wifi_source: WifiSource
  wifi_vendor: string | null
  wifi_device_id: string | null
  wifi_separate_box: boolean
  notes: string | null
  laptop_shipment_id: string | null
  wifi_shipment_id: string | null
  created_at: string
}

export const LINE_COLUMNS =
  'id, class_shipment_id, student_id, send_laptop, laptop_device_id, charger_included, wifi_kind, wifi_source, wifi_vendor, wifi_device_id, wifi_separate_box, notes, laptop_shipment_id, wifi_shipment_id, created_at'

type Parts = Pick<ClassShipmentLine,
  'send_laptop' | 'laptop_device_id' | 'wifi_kind' | 'wifi_source' | 'wifi_device_id' | 'wifi_separate_box' | 'laptop_shipment_id' | 'wifi_shipment_id'>

/** `main` is the box with the laptop (and the wifi device, when it's in there too). */
export type BoxKey = 'main' | 'wifi'
export type Box = {
  key: BoxKey
  kinds: DeviceKind[]
  /** Devices picked so far for this box */
  deviceIds: string[]
  /** Coming straight from the vendor instead of us */
  vendor: boolean
  shipmentId: string | null
}

const wifiDevice = (line: Parts): 'hotspot' | 'booster' | null =>
  line.wifi_kind === 'hotspot' || line.wifi_kind === 'booster' ? line.wifi_kind : null

/** The boxes a student's equipment goes out in: none, one, or a second one for the wifi device. */
export function boxesFor(line: Parts): Box[] {
  const wifi = wifiDevice(line)
  const together = !!wifi && line.send_laptop && (
    line.laptop_shipment_id || line.wifi_shipment_id
      // Once either has shipped, they were together only if it was the same box
      ? line.laptop_shipment_id === line.wifi_shipment_id
      : line.wifi_source === 'us' && !line.wifi_separate_box
  )
  const boxes: Box[] = []
  if (line.send_laptop) {
    boxes.push({
      key: 'main',
      kinds: together ? ['laptop', wifi!] : ['laptop'],
      deviceIds: [line.laptop_device_id, together ? line.wifi_device_id : null].filter((id): id is string => !!id),
      vendor: false,
      shipmentId: line.laptop_shipment_id,
    })
  }
  if (wifi && !together) {
    boxes.push({
      key: 'wifi',
      kinds: [wifi],
      deviceIds: line.wifi_device_id ? [line.wifi_device_id] : [],
      vendor: line.wifi_source === 'vendor',
      shipmentId: line.wifi_shipment_id,
    })
  }
  return boxes
}

/** Still being worked on: not gone through yet, or a box hasn't shipped. */
export function lineIsOpen(line: Parts): boolean {
  return line.wifi_kind === null || boxesFor(line).some(b => !b.shipmentId)
}

export type LineDevice = Pick<HardwareDevice, 'id' | 'kind' | 'asset_tag' | 'status' | 'current_holder_id'>

/** Why a picked device can't go in the box any more, or null when it can. */
function deviceProblem(device: LineDevice | undefined, studentId: string): string | null {
  if (!device) return 'A device is missing. Choose another.'
  if (device.current_holder_id === studentId) return null
  if (device.status !== 'in_stock' || device.current_holder_id) return `${device.asset_tag ?? 'A device'} isn’t in stock any more. Choose another.`
  return null
}

/** What's stopping one box from shipping. A vendor box only waits on the vendor, so it has none. */
export function boxIssues(line: Parts & { student_id: string }, box: Box, devices: Map<string, LineDevice>): string[] {
  if (box.shipmentId || box.vendor) return []
  if (line.wifi_kind === null) return ['Not gone through yet']
  const issues: string[] = []
  for (const kind of box.kinds) {
    const id = kind === 'laptop' ? line.laptop_device_id : line.wifi_device_id
    if (!id) { issues.push(`Choose a ${KIND_LABELS[kind].toLowerCase()}`); continue }
    const problem = deviceProblem(devices.get(id), line.student_id)
    if (problem) issues.push(problem)
  }
  return issues
}

/** The student's wifi choice changed after staff went through them here. */
export function wifiChoiceMoved(line: Parts, choice: WifiChoice, heldKinds: DeviceKind[]): boolean {
  if (line.wifi_kind === null || line.wifi_shipment_id) return false
  return line.wifi_kind !== wifiKindToSend(choice, heldKinds)
}

export type LineState = 'to_do' | 'missing' | 'ready' | 'waiting_vendor' | 'shipped' | 'nothing'
export const LINE_STATE_LABELS: Record<LineState, string> = {
  to_do: 'To do',
  missing: 'Something missing',
  ready: 'Ready to ship',
  waiting_vendor: 'Waiting on vendor',
  shipped: 'Shipped',
  nothing: 'Nothing to send',
}

export function lineState(line: Parts & { student_id: string }, devices: Map<string, LineDevice>, choiceMoved = false): { state: LineState; issues: string[] } {
  if (line.wifi_kind === null) return { state: 'to_do', issues: [] }
  const boxes = boxesFor(line)
  const issues = boxes.flatMap(b => boxIssues(line, b, devices))
  if (choiceMoved) issues.push('Their wifi choice changed. Open and save them again.')
  if (issues.length) return { state: 'missing', issues }
  if (boxes.length === 0) return { state: 'nothing', issues: [] }
  const open = boxes.filter(b => !b.shipmentId)
  if (open.length === 0) return { state: 'shipped', issues: [] }
  return { state: open.every(b => b.vendor) ? 'waiting_vendor' : 'ready', issues: [] }
}

/** Where a new row starts: what to send, given what the student needs and already has. */
export function sendsLaptop(needs: StudentNeeds, heldKinds: DeviceKind[]): boolean {
  return needs.laptop === 'needs' && !heldKinds.includes('laptop')
}

/** What they need for wifi: their saved choice, else a device they're waitlisted for. */
export function currentWifi(needs: StudentNeeds, waitingKinds: DeviceKind[]): WifiChoice {
  if (needs.wifi !== 'none') return needs.wifi
  if (waitingKinds.includes('hotspot')) return 'hotspot'
  if (waitingKinds.includes('booster')) return 'booster'
  return 'none'
}

/** The device a wifi choice means sending: nothing for Comcast NOW, or when they already have one. */
export function wifiKindToSend(choice: WifiChoice, heldKinds: DeviceKind[]): WifiKind {
  if (choice !== 'hotspot' && choice !== 'booster') return 'none'
  return heldKinds.includes(choice) ? 'none' : choice
}

type LinkChange = Partial<Pick<ClassShipmentLine, 'send_laptop' | 'laptop_device_id' | 'laptop_shipment_id' | 'wifi_kind' | 'wifi_source' | 'wifi_device_id' | 'wifi_shipment_id'>>

/**
 * What to save on a student's row when a box ships from anywhere (their own page, or here), or
 * null when the box has nothing this row is waiting for. A different device than the one picked
 * replaces it, which frees the picked one. `wifiNeeded` is what they'd still be sent for wifi: a
 * row nobody has gone through is settled when that's nothing, and otherwise left to go through.
 */
export function linkShipment(line: ClassShipmentLine, shipmentId: string, devices: { id: string; kind: DeviceKind }[], wifiNeeded: WifiKind): LinkChange | null {
  const change: LinkChange = {}
  const laptop = devices.find(d => d.kind === 'laptop')
  if (laptop && line.send_laptop && !line.laptop_shipment_id) {
    change.laptop_device_id = laptop.id
    change.laptop_shipment_id = shipmentId
  }
  const wifi = line.wifi_kind === null
    ? devices.find(d => d.kind === 'hotspot') ?? devices.find(d => d.kind === 'booster')
    : devices.find(d => d.kind === line.wifi_kind)
  if (wifi && !line.wifi_shipment_id) {
    change.wifi_kind = wifi.kind as 'hotspot' | 'booster'
    change.wifi_device_id = wifi.id
    change.wifi_shipment_id = shipmentId
    // Not the device a vendor was sending, so it came from us
    if (wifi.id !== line.wifi_device_id) change.wifi_source = 'us'
  } else if (line.wifi_kind === null && change.laptop_shipment_id && wifiNeeded === 'none') {
    change.wifi_kind = 'none'
  }
  return Object.keys(change).length ? change : null
}

/**
 * What to save on a student's row when they got a laptop some other way (loaned in person, or
 * found in the equipment check-in), or null. They don't need one sent, and the one picked for
 * them is freed. If it's the very laptop picked here, it's left as is: its box still needs
 * tracking. Wifi devices need nothing: the row already asks staff to check it again.
 */
export function laptopGivenElsewhere(line: ClassShipmentLine, laptopId: string, wifiNeeded: WifiKind): LinkChange | null {
  if (!line.send_laptop || line.laptop_shipment_id || line.laptop_device_id === laptopId) return null
  return {
    send_laptop: false,
    laptop_device_id: null,
    ...(line.wifi_kind === null && wifiNeeded === 'none' ? { wifi_kind: 'none' as const } : {}),
  }
}

/** Stock against what this shipment still needs from us, per kind. */
export function stockCheck(
  lines: { line: ClassShipmentLine; expectedWifi: WifiKind }[],
  available: Pick<HardwareDevice, 'kind'>[],
): { kind: DeviceKind; needed: number; available: number }[] {
  const needed: Record<DeviceKind, number> = { laptop: 0, hotspot: 0, booster: 0 }
  for (const { line, expectedWifi } of lines) {
    if (line.send_laptop && !line.laptop_shipment_id && !line.laptop_device_id) needed.laptop += 1
    const wifi = line.wifi_kind ?? expectedWifi
    if (wifi !== 'none' && line.wifi_source === 'us' && !line.wifi_shipment_id && !line.wifi_device_id) needed[wifi] += 1
  }
  return (Object.keys(needed) as DeviceKind[])
    .map(kind => ({ kind, needed: needed[kind], available: available.filter(d => d.kind === kind).length }))
    .filter(r => r.needed > 0)
}

/**
 * Finds a device from a typed or scanned tag or serial number. Apple's serial barcodes start
 * with an extra "S", so that's tried too.
 */
export function matchScan<T extends Pick<HardwareDevice, 'asset_tag' | 'serial_number' | 'imei'>>(text: string, devices: T[]): T | null {
  const key = serialKey(text)
  if (!key) return null
  const find = (k: string) => devices.find(d => [d.asset_tag, d.serial_number, d.imei].some(v => v && serialKey(v) === k)) ?? null
  return find(key) ?? (key.startsWith('s') && key.length > 8 ? find(key.slice(1)) : null)
}

/** Devices whose tag, serial, IMEI or model contains the text. */
export function searchDevices<T extends Pick<HardwareDevice, 'asset_tag' | 'serial_number' | 'imei' | 'make_model'>>(text: string, devices: T[]): T[] {
  const key = serialKey(text)
  if (!key) return devices
  return devices.filter(d => [d.asset_tag, d.serial_number, d.imei, d.make_model].some(v => v?.toLowerCase().includes(key)))
}

export type LineInput = {
  sendLaptop: boolean
  laptopDeviceId: string | null
  chargerIncluded: boolean
  wifiSource: WifiSource
  wifiVendor: string
  wifiDeviceId: string | null
  wifiSeparateBox: boolean
  notes: string
}

/** The note saved with the box, e.g. "Charger included". */
export function boxNotes(line: Pick<ClassShipmentLine, 'charger_included' | 'notes'>, box: Box): string {
  return [
    box.kinds.includes('laptop') ? (line.charger_included ? 'Charger included' : 'Charger not included') : null,
    line.notes?.trim() || null,
  ].filter(Boolean).join(' · ')
}

/** Tracking numbers typed for more than one box in the same screen. */
export function repeatedTracking(numbers: string[]): string[] {
  const seen = new Set<string>()
  const twice = new Set<string>()
  for (const raw of numbers) {
    const n = raw.replace(/\s+/g, '').toUpperCase()
    if (!n) continue
    if (seen.has(n)) twice.add(n)
    seen.add(n)
  }
  return [...twice]
}

// ── Tracking list (for emailing students) ────────────────────────────────────

export const TRACKING_LIST_COLUMNS = ['Name', 'Email address', 'Laptop tracking', 'Hotspot tracking', 'Booster tracking'] as const

/**
 * One row per student, blank where nothing has shipped. The carrier goes in front of the
 * number ("USPS 9400…"): it's useful in an email, and it stops spreadsheets rounding a long
 * all-digit tracking number.
 */
export function trackingList(rows: {
  name: string
  email: string
  boxes: { kinds: DeviceKind[]; shipment: ShipmentTracking | null }[]
}[]): string[][] {
  return rows.map(({ name, email, boxes }) => {
    const tracking = (kind: DeviceKind) => {
      const shipment = boxes.find(b => b.kinds.includes(kind))?.shipment
      return shipment ? shipmentLabel(shipment) : ''
    }
    return [name, email, tracking('laptop'), tracking('hotspot'), tracking('booster')]
  })
}

/** One line, and never read as a formula by a spreadsheet (names are typed by students). */
function safeCell(value: string): string {
  const clean = value.replace(/[\t\r\n]+/g, ' ').trim()
  return /^[=+\-@]/.test(clean) ? `'${clean}` : clean
}

/** Tab-separated, which pastes into spreadsheet columns. */
export function toTsv(table: string[][]): string {
  return table.map(row => row.map(safeCell).join('\t')).join('\n')
}

export function toCsv(table: string[][]): string {
  return table.map(row => row.map(c => `"${safeCell(c).replace(/"/g, '""')}"`).join(',')).join('\r\n')
}

export const TRACKING_EMAIL_SUBJECT = 'Your AnnieCannons equipment is on the way'

/**
 * Plain text to paste into an email, one entry per box ("Laptop and hotspot: USPS 9400…") with
 * its tracking link. Null until something has shipped.
 */
export function trackingEmail(name: string | null, boxes: {
  kinds: DeviceKind[]
  shipment: ShipmentTracking | null
}[]): string | null {
  const entries = boxes.flatMap(({ kinds, shipment }) => {
    if (!shipment) return []
    const what = kindList(kinds)
    const link = trackingUrl(shipment.carrier, shipment.tracking_number)
    return [`${what[0].toUpperCase()}${what.slice(1)}: ${shipmentLabel(shipment)}${link ? `\n${link}` : ''}`]
  })
  if (entries.length === 0) return null
  const anyNumber = boxes.some(b => b.shipment?.tracking_number)
  const first = name?.trim().split(/\s+/)[0]
  return [`Hi${first ? ` ${first}` : ''},`, anyNumber ? 'Here are your device tracking numbers:' : 'Your equipment is on the way:', ...entries].join('\n\n')
}
