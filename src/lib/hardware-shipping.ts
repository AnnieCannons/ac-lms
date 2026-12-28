// Pure rules for what a student needs, shipping and Comcast NOW plans (no database access).
// Part of New Student Onboarding — see _plans/new-student-onboarding-roadmap.md.

import { formatDateOnly, KIND_LABELS, type DeviceKind, type HardwareEvent } from '@/lib/hardware'

// ── What a student needs ─────────────────────────────────────────────────────

export const LAPTOP_NEEDS = ['needs', 'own'] as const
export type LaptopNeed = (typeof LAPTOP_NEEDS)[number]
export const LAPTOP_NEED_LABELS: Record<LaptopNeed, string> = {
  needs: 'Needs one',
  own: 'Has their own',
}

export const WIFI_CHOICES = ['none', 'comcast_now', 'booster', 'hotspot'] as const
export type WifiChoice = (typeof WIFI_CHOICES)[number]
export const WIFI_LABELS: Record<WifiChoice, string> = {
  none: 'None',
  comcast_now: 'Comcast NOW',
  booster: 'Booster',
  hotspot: 'Hotspot',
}

export type StudentNeeds = { laptop: LaptopNeed; wifi: WifiChoice }

/** No row in hardware_student_needs means this. */
export const DEFAULT_NEEDS: StudentNeeds = { laptop: 'needs', wifi: 'none' }

export function isLaptopNeed(v: unknown): v is LaptopNeed {
  return typeof v === 'string' && (LAPTOP_NEEDS as readonly string[]).includes(v)
}

export function isWifiChoice(v: unknown): v is WifiChoice {
  return typeof v === 'string' && (WIFI_CHOICES as readonly string[]).includes(v)
}

/** Devices we ship for these needs (Comcast NOW is a plan, not a device). */
export function deviceKindsNeeded(needs: StudentNeeds): DeviceKind[] {
  const kinds: DeviceKind[] = []
  if (needs.laptop === 'needs') kinds.push('laptop')
  if (needs.wifi === 'hotspot' || needs.wifi === 'booster') kinds.push(needs.wifi)
  return kinds
}

/** Wifi devices a choice rules out, so their waitlist entries can be dropped when it changes. */
export function wifiKindsNotNeeded(wifi: WifiChoice): DeviceKind[] {
  return (['hotspot', 'booster'] as const).filter(k => k !== wifi)
}

/**
 * The Wifi choice that matches the wifi devices a student holds, or null to leave it alone.
 * Only fills in "None": a deliberate choice (Comcast NOW, or a different device) is never
 * overwritten. With both a hotspot and a booster, the hotspot (the internet source) wins.
 */
export function wifiChoiceForDevices(current: WifiChoice, heldKinds: DeviceKind[]): WifiChoice | null {
  if (current !== 'none') return null
  if (heldKinds.includes('hotspot')) return 'hotspot'
  if (heldKinds.includes('booster')) return 'booster'
  return null
}

// ── Shipping ─────────────────────────────────────────────────────────────────

/** Bell notification a student gets when their box ships (links to My Equipment). */
export const SHIPPED_NOTIFICATION_TYPE = 'hardware_shipped'
/** Bell notification staff get when a Comcast NOW plan renews (receipt due). */
export const INTERNET_RENEWAL_NOTIFICATION_TYPE = 'hardware_internet_renewal'

export const CARRIERS = ['usps', 'ups', 'fedex', 'amazon', 'other'] as const
export type Carrier = (typeof CARRIERS)[number]
export const CARRIER_LABELS: Record<Carrier, string> = {
  usps: 'USPS',
  ups: 'UPS',
  fedex: 'FedEx',
  amazon: 'Amazon',
  other: 'Other',
}

export function isCarrier(v: unknown): v is Carrier {
  return typeof v === 'string' && (CARRIERS as readonly string[]).includes(v)
}

/** Tracking numbers are pasted from Pirate Ship; spaces are dropped so links work. */
export function normalizeTracking(n: string): string {
  return n.replace(/\s+/g, '').trim()
}

/** Amazon gives an arrival date instead of a tracking number (which is saved as ''). */
export function usesArrivalDate(carrier: Carrier): boolean {
  return carrier === 'amazon'
}

/** The parts of a shipment that say how to follow it. */
export type ShipmentTracking = { carrier: Carrier; tracking_number: string; arriving_by?: string | null }

/** "USPS 9400…", or without a number "Shipped by Amazon, arriving by Jan 3, 2027". */
export function shipmentLabel(s: ShipmentTracking): string {
  if (s.tracking_number) return `${CARRIER_LABELS[s.carrier]} ${s.tracking_number}`
  return `Shipped by ${CARRIER_LABELS[s.carrier]}${s.arriving_by ? `, arriving by ${formatDateOnly(s.arriving_by)}` : ''}`
}

/**
 * What to save for a carrier: Amazon keeps only the arrival date, every other carrier only the
 * number, so switching carrier never leaves the other one behind.
 */
export function cleanTracking(input: { carrier: Carrier; trackingNumber: string; arrivingBy?: string }): { trackingNumber: string; arrivingBy: string } {
  return usesArrivalDate(input.carrier)
    ? { trackingNumber: '', arrivingBy: (input.arrivingBy ?? '').trim() }
    : { trackingNumber: normalizeTracking(input.trackingNumber ?? ''), arrivingBy: '' }
}

/** What's wrong with the carrier, number or dates, or null. */
export function trackingProblem(input: { carrier: Carrier; trackingNumber: string; shippedOn: string; arrivingBy?: string }): string | null {
  if (!isCarrier(input.carrier)) return 'Choose a carrier.'
  const { trackingNumber, arrivingBy } = cleanTracking(input)
  if (!trackingNumber && !usesArrivalDate(input.carrier)) return 'Add the tracking number.'
  if (trackingNumber.length > 60) return 'That tracking number is too long.'
  if (!isDateOnly(input.shippedOn)) return 'Choose the date it shipped.'
  if (arrivingBy && !isDateOnly(arrivingBy)) return 'Choose the date it should arrive.'
  if (arrivingBy && arrivingBy < input.shippedOn) return 'The arrival date is before the date it shipped.'
  return null
}

/** The carrier's tracking page, or null when we don't know the carrier. */
export function trackingUrl(carrier: Carrier, trackingNumber: string): string | null {
  const n = encodeURIComponent(normalizeTracking(trackingNumber))
  if (!n) return null
  if (carrier === 'usps') return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`
  if (carrier === 'ups') return `https://www.ups.com/track?tracknum=${n}`
  if (carrier === 'fedex') return `https://www.fedex.com/fedextrack/?trknbr=${n}`
  return null
}

export type Shipment = {
  id: string
  student_id: string
  device_ids: string[]
  carrier: Carrier
  /** '' when the carrier gave none (Amazon only) */
  tracking_number: string
  shipped_on: string
  /** When it should arrive (Amazon only) */
  arriving_by?: string | null
  received_at: string | null
  received_by: string | null
  notes: string | null
  created_at: string
}

export type ShipInput = {
  studentId: string
  /** In-stock devices to loan and put in the box */
  loanDeviceIds: string[]
  /** Devices already with the student (loaned earlier, or a replacement) going in the same box */
  heldDeviceIds: string[]
  carrier: Carrier
  trackingNumber: string
  /** YYYY-MM-DD */
  shippedOn: string
  /** YYYY-MM-DD or blank; Amazon only */
  arrivingBy?: string
  notes: string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isDateOnly(v: unknown): v is string {
  return typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
}

export function validateShipInput(input: ShipInput): string | null {
  if (input.loanDeviceIds.length + input.heldDeviceIds.length === 0) return 'Choose at least one device.'
  if (new Set([...input.loanDeviceIds, ...input.heldDeviceIds]).size !== input.loanDeviceIds.length + input.heldDeviceIds.length) return 'A device is listed twice.'
  return trackingProblem(input)
}

/** "laptop", "laptop and hotspot", "laptop, hotspot and wifi booster" */
export function kindList(kinds: DeviceKind[]): string {
  const words = [...new Set(kinds)].map(k => KIND_LABELS[k].toLowerCase())
  if (words.length <= 1) return words[0] ?? 'equipment'
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

/** The bell, Slack DM and email a student gets when their box ships. */
export function shippedMessage(
  name: string | null,
  kinds: DeviceKind[],
  carrier: Carrier,
  trackingNumber: string,
  equipmentUrl: string,
  arrivingBy = '',
): { bell: string; text: string; subject: string } {
  const what = kindList(kinds)
  const verb = new Set(kinds).size > 1 ? 'are' : 'is'
  const link = trackingUrl(carrier, trackingNumber)
  const number = normalizeTracking(trackingNumber)
  const tracking = number
    ? `${CARRIER_LABELS[carrier]} tracking number: ${number}${link ? `\n${link}` : ''}`
    : `It's coming from ${CARRIER_LABELS[carrier]}${arrivingBy ? ` and should arrive by ${formatDateOnly(arrivingBy)}` : ''}.`
  return {
    bell: number
      ? `Your ${what} shipped! ${CARRIER_LABELS[carrier]} tracking: ${number}`
      : `Your ${what} ${verb} on the way from ${CARRIER_LABELS[carrier]}!${arrivingBy ? ` Arriving by ${formatDateOnly(arrivingBy)}.` : ''}`,
    subject: `Your AnnieCannons ${what} ${verb} on the way`,
    text: [
      `Hi${name ? ` ${name.split(' ')[0]}` : ''}! Your AnnieCannons ${what} ${verb} on the way.`,
      tracking,
      `When it arrives, open My Equipment and click "I got it" so we know: ${equipmentUrl}`,
    ].join('\n\n'),
  }
}

/** Shipments still on their way, newest first. */
export function inTransit(shipments: Shipment[]): Shipment[] {
  return shipments.filter(s => !s.received_at).sort((a, b) => b.shipped_on.localeCompare(a.shipped_on) || b.created_at.localeCompare(a.created_at))
}

/** The most recent shipment a device went out in. */
export function latestShipmentFor(deviceId: string, shipments: Shipment[]): Shipment | null {
  return shipments
    .filter(s => s.device_ids.includes(deviceId))
    .sort((a, b) => b.shipped_on.localeCompare(a.shipped_on) || b.created_at.localeCompare(a.created_at))[0] ?? null
}

// ── What the student is still waiting for ────────────────────────────────────

/**
 * `finish_first`: they're in an Enrollment Readiness course and haven't finished it yet.
 * `preparing`: they're on the waitlist (or finished), and it hasn't shipped.
 */
export type PendingState = 'finish_first' | 'preparing'
export type PendingItem = { kind: DeviceKind; state: PendingState }

export function pendingEquipment(input: {
  needs: StudentNeeds
  /** Kinds the student has right now (shipped ones included) */
  heldKinds: DeviceKind[]
  /** Kinds they have an open waitlist entry for */
  waitingKinds: DeviceKind[]
  /** Their Enrollment Readiness status, or null if they aren't in a current one */
  onboarding: 'in_progress' | 'finished' | null
}): PendingItem[] {
  const held = new Set(input.heldKinds)
  const waiting = new Set(input.waitingKinds)
  const kinds = [...new Set([...deviceKindsNeeded(input.needs), ...input.waitingKinds])]
  const out: PendingItem[] = []
  for (const kind of kinds) {
    if (held.has(kind) && !waiting.has(kind)) continue
    if (waiting.has(kind) || input.onboarding === 'finished') out.push({ kind, state: 'preparing' })
    else if (input.onboarding === 'in_progress') out.push({ kind, state: 'finish_first' })
  }
  return out
}

// ── Comcast NOW plans ────────────────────────────────────────────────────────

export type InternetPlan = {
  id: string
  student_id: string
  provider: string
  account_number: string | null
  monthly_cost: number | null
  starts_on: string
  ends_on: string | null
  notes: string | null
  created_at: string
}

export type InternetPlanInput = {
  accountNumber: string
  monthlyCost: string
  startsOn: string
  endsOn: string
  notes: string
}

export function validateInternetPlanInput(input: InternetPlanInput): string | null {
  if (!isDateOnly(input.startsOn)) return 'Choose the date the plan started.'
  if (input.endsOn.trim() && !isDateOnly(input.endsOn.trim())) return 'The end date isn’t a date.'
  if (input.endsOn.trim() && input.endsOn.trim() < input.startsOn) return 'The end date is before the start date.'
  if (input.monthlyCost.trim()) {
    const cost = Number(input.monthlyCost.replace(/[$,\s]/g, ''))
    if (!Number.isFinite(cost) || cost < 0) return 'The monthly cost should be a number, like 30 or 30.00.'
  }
  return null
}

export function parseCost(text: string): number | null {
  const clean = text.replace(/[$,\s]/g, '')
  return clean ? Number(clean) : null
}

/** A plan that hasn't ended (one starting later still counts, so it shows up). */
export function isPlanCurrent(plan: Pick<InternetPlan, 'ends_on'>, today: string): boolean {
  return !plan.ends_on || plan.ends_on >= today
}

const pad = (n: number) => String(n).padStart(2, '0')

/** The plan's billing day in a given month, moved back to the last day of short months. */
export function monthlyDate(startsOn: string, year: number, month: number): string {
  const day = Number(startsOn.slice(8, 10))
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${pad(month)}-${pad(Math.min(day, lastDay))}`
}

/** True on each monthly anniversary of the start date (not the start date itself) while the plan runs. */
export function renewsToday(plan: Pick<InternetPlan, 'starts_on' | 'ends_on'>, today: string): boolean {
  if (today <= plan.starts_on || !isPlanCurrent(plan, today)) return false
  const [y, m] = today.split('-').map(Number)
  return monthlyDate(plan.starts_on, y, m) === today
}

/** The next billing date on or after `today`, or null once the plan has ended. */
export function nextRenewal(plan: Pick<InternetPlan, 'starts_on' | 'ends_on'>, today: string): string | null {
  if (!isPlanCurrent(plan, today)) return null
  let [y, m] = (today > plan.starts_on ? today : plan.starts_on).split('-').map(Number)
  for (let i = 0; i < 13; i++) {
    const d = monthlyDate(plan.starts_on, y, m)
    if (d > plan.starts_on && d >= today) return plan.ends_on && d > plan.ends_on ? null : d
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return null
}

/** hardware_alerts_sent key, so each month's reminder goes once. */
export function internetRenewalKey(planId: string, date: string): string {
  return `internet:${planId}:${date}`
}

export function ordinalDay(date: string): string {
  const d = Number(date.slice(8, 10))
  const suffix = d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'
  return `${d}${suffix}`
}

// ── Equipment status on the onboarding page ──────────────────────────────────

type HeldDevice = { id: string; kind: DeviceKind; asset_tag: string | null; status: string }

export type EquipmentState =
  /** They have it; `shipment` is the latest box it went out in (on its way while received_at is null) */
  | { kind: DeviceKind; state: 'held'; device: HeldDevice; shipment: Shipment | null }
  /** Needed and they've finished (or are waitlisted): staff should ship it */
  | { kind: DeviceKind; state: 'to_ship' }
  /** Needed, but they haven't finished Enrollment Readiness yet */
  | { kind: DeviceKind; state: 'after_finish' }
  | { kind: 'comcast_now'; state: 'set_up' | 'to_set_up' | 'after_finish' }

export function equipmentStatus(input: {
  needs: StudentNeeds
  held: HeldDevice[]
  waitingKinds: DeviceKind[]
  shipments: Shipment[]
  hasInternetPlan: boolean
  finished: boolean
}): EquipmentState[] {
  const out: EquipmentState[] = input.held.map(device => ({ kind: device.kind, state: 'held' as const, device, shipment: latestShipmentFor(device.id, input.shipments) }))
  const heldKinds = new Set(input.held.filter(d => d.status !== 'awaiting_return').map(d => d.kind))
  const waiting = new Set(input.waitingKinds)
  for (const kind of [...new Set([...deviceKindsNeeded(input.needs), ...input.waitingKinds])]) {
    if (heldKinds.has(kind)) continue
    out.push({ kind, state: input.finished || waiting.has(kind) ? 'to_ship' : 'after_finish' })
  }
  if (input.needs.wifi === 'comcast_now') {
    out.push({ kind: 'comcast_now', state: input.hasInternetPlan ? 'set_up' : input.finished ? 'to_set_up' : 'after_finish' })
  }
  return out
}

// ── Columns (shared by the loaders) ──────────────────────────────────────────

export const SHIPMENT_COLUMNS = 'id, student_id, device_ids, carrier, tracking_number, shipped_on, arriving_by, received_at, received_by, notes, created_at'
export const PLAN_COLUMNS = 'id, student_id, provider, account_number, monthly_cost, starts_on, ends_on, notes, created_at'

/** Days after shipping before a box nobody has confirmed shows on Needs attention. */
export const SHIPMENT_CHECK_DAYS = 7
/** How far ahead Needs attention lists Comcast NOW billing days. */
export const INTERNET_SOON_DAYS = 3

/** A box nobody has confirmed is only late once its expected arrival date, if it has one, has passed. */
export function arrivalOverdue(s: { arriving_by?: string | null }, today: string): boolean {
  return !s.arriving_by || s.arriving_by < today
}

/** Where a student's equipment is, for their congratulations card. */
export type ShippingStage = 'nothing' | 'to_ship' | 'on_the_way' | 'arrived'

export function shippingStage(input: {
  needs: StudentNeeds
  held: { id: string; kind: DeviceKind; status: string }[]
  shipments: Shipment[]
}): ShippingStage {
  const needed = deviceKindsNeeded(input.needs)
  const held = input.held.filter(d => d.status !== 'awaiting_return')
  if (needed.length === 0 && held.length === 0) return 'nothing'
  const heldKinds = new Set(held.map(d => d.kind))
  if (needed.some(k => !heldKinds.has(k))) return 'to_ship'
  if (held.some(d => { const s = latestShipmentFor(d.id, input.shipments); return !!s && !s.received_at })) return 'on_the_way'
  return 'arrived'
}

/** Shipping an in-stock device saves two history rows at once: the loan (with this note) and the box. */
export const SHIPPED_LOAN_NOTE = 'Shipped'

/** Shows that pair as one "Loaned and shipped" entry, with the tracking details. Any other entry is untouched. */
export function mergeShippedLoans(events: HardwareEvent[]): HardwareEvent[] {
  const merged = new Set<string>()
  const dropped = new Set<string>()
  for (const loan of events) {
    if (loan.type !== 'loaned' || loan.notes !== SHIPPED_LOAN_NOTE) continue
    const shipped = events.find(e => e.type === 'shipped' && !merged.has(e.id)
      && e.device_id === loan.device_id && e.student_id === loan.student_id
      && Math.abs(Date.parse(e.created_at) - Date.parse(loan.created_at)) < 60_000)
    if (!shipped) continue
    merged.add(shipped.id)
    dropped.add(loan.id)
  }
  return events.filter(e => !dropped.has(e.id)).map(e => (merged.has(e.id) ? { ...e, type: 'loaned_and_shipped' } : e))
}
