import { describe, it, expect } from 'vitest'
import {
  boxesFor, boxNotes, laptopGivenElsewhere, lineIsOpen, linkShipment, lineState, matchScan, repeatedTracking, sendsLaptop, currentWifi, stockCheck, toCsv, toTsv, trackingEmail, trackingList, wifiChoiceMoved, wifiKindToSend,
  type ClassShipmentLine, type LineDevice,
} from '@/lib/hardware-class-shipments'

const line = (over: Partial<ClassShipmentLine> = {}): ClassShipmentLine => ({
  id: 'l1', class_shipment_id: 'c1', student_id: 'st', send_laptop: true, laptop_device_id: 'lap', charger_included: true,
  wifi_kind: 'none', wifi_source: 'us', wifi_vendor: null, wifi_device_id: null, wifi_separate_box: false, notes: null,
  laptop_shipment_id: null, wifi_shipment_id: null, created_at: '2026-12-28T00:00:00Z', ...over,
})
const dev = (id: string, kind: LineDevice['kind'], over: Partial<LineDevice> = {}): [string, LineDevice] =>
  [id, { id, kind, asset_tag: id.toUpperCase(), status: 'in_stock', current_holder_id: null, ...over }]
const devices = new Map([dev('lap', 'laptop'), dev('hot', 'hotspot')])

describe('boxesFor', () => {
  it('puts a hotspot of ours in with the laptop by default', () => {
    expect(boxesFor(line({ wifi_kind: 'hotspot', wifi_device_id: 'hot' }))).toMatchObject([{ key: 'main', kinds: ['laptop', 'hotspot'], deviceIds: ['lap', 'hot'] }])
  })
  it('splits it out when it’s separate, from the vendor, or there’s no laptop', () => {
    const wifi = { wifi_kind: 'hotspot', wifi_device_id: 'hot' } as const
    expect(boxesFor(line({ ...wifi, wifi_separate_box: true })).map(b => b.key)).toEqual(['main', 'wifi'])
    expect(boxesFor(line({ wifi_kind: 'hotspot', wifi_source: 'vendor' }))).toMatchObject([{ key: 'main', kinds: ['laptop'] }, { key: 'wifi', vendor: true }])
    expect(boxesFor(line({ ...wifi, send_laptop: false }))).toMatchObject([{ key: 'wifi', kinds: ['hotspot'] }])
  })
  it('gives a hotspot added after the laptop shipped its own box, and keeps a shared box together', () => {
    const wifi = { wifi_kind: 'hotspot', wifi_device_id: 'hot', laptop_shipment_id: 'b1' } as const
    expect(boxesFor(line(wifi))).toMatchObject([{ key: 'main', shipmentId: 'b1' }, { key: 'wifi', shipmentId: null }])
    expect(boxesFor(line({ ...wifi, wifi_shipment_id: 'b1' }))).toMatchObject([{ key: 'main', kinds: ['laptop', 'hotspot'], shipmentId: 'b1' }])
  })
})

describe('lineState', () => {
  const state = (over: Partial<ClassShipmentLine>, d = devices) => lineState(line(over), d).state
  it('follows a student from to do to shipped', () => {
    expect(state({ wifi_kind: null })).toBe('to_do')
    expect(state({ laptop_device_id: null })).toBe('missing')
    expect(state({})).toBe('ready')
    expect(state({ laptop_shipment_id: 'b1' })).toBe('shipped')
    expect(state({ laptop_shipment_id: 'b1', wifi_kind: 'hotspot', wifi_source: 'vendor' })).toBe('waiting_vendor')
    expect(state({ send_laptop: false })).toBe('nothing')
  })
  it('flags a picked device that left stock, but not one already with this student', () => {
    expect(state({}, new Map([dev('lap', 'laptop', { status: 'needs_repair' })]))).toBe('missing')
    expect(state({}, new Map([dev('lap', 'laptop', { status: 'on_loan', current_holder_id: 'st' })]))).toBe('ready')
  })
  it('is open until every box has shipped', () => {
    expect(lineIsOpen(line({ laptop_shipment_id: 'b1' }))).toBe(false)
    expect(lineIsOpen(line({ laptop_shipment_id: 'b1', wifi_kind: 'booster', wifi_source: 'vendor' }))).toBe(true)
  })
})

describe('starting choices', () => {
  it('doesn’t resend what they have', () => {
    expect(sendsLaptop({ laptop: 'needs', wifi: 'none' }, [])).toBe(true)
    expect(sendsLaptop({ laptop: 'needs', wifi: 'none' }, ['laptop'])).toBe(false)
    expect(wifiKindToSend('hotspot', ['hotspot'])).toBe('none')
    expect(wifiKindToSend('comcast_now', [])).toBe('none')
  })
  it('uses the waitlist when no wifi was chosen', () => {
    expect(currentWifi({ laptop: 'needs', wifi: 'none' }, ['laptop', 'booster'])).toBe('booster')
    expect(currentWifi({ laptop: 'needs', wifi: 'comcast_now' }, ['booster'])).toBe('comcast_now')
  })
  it('notices a wifi choice changed elsewhere', () => {
    expect(wifiChoiceMoved(line({ wifi_kind: 'hotspot' }), 'none', [])).toBe(true)
    expect(wifiChoiceMoved(line({ wifi_kind: 'hotspot' }), 'hotspot', [])).toBe(false)
    expect(wifiChoiceMoved(line(), 'hotspot', [])).toBe(true)
    expect(wifiChoiceMoved(line(), 'hotspot', ['hotspot'])).toBe(false)
    expect(wifiChoiceMoved(line(), 'comcast_now', [])).toBe(false)
  })
})

it('counts stock only for what still needs picking from us', () => {
  expect(stockCheck([
    { line: line({ laptop_device_id: null, wifi_kind: null }), expectedWifi: 'hotspot' },
    { line: line({ wifi_kind: 'hotspot', wifi_source: 'vendor' }), expectedWifi: 'hotspot' },
  ], [{ kind: 'laptop' }, { kind: 'laptop' }])).toEqual([{ kind: 'laptop', needed: 1, available: 2 }, { kind: 'hotspot', needed: 1, available: 0 }])
})

it('matches a scanned tag or serial, including Apple’s leading S', () => {
  const list = [{ asset_tag: 'LAP-001', serial_number: 'C02XK1234567', imei: null }]
  expect(matchScan(' lap-001 ', list)).toBe(list[0])
  expect(matchScan('SC02XK1234567', list)).toBe(list[0])
  expect(matchScan('C02', list)).toBeNull()
})

it('spots a tracking number used twice and writes the box note', () => {
  expect(repeatedTracking(['1Z 9', '1z9', '', ''])).toEqual(['1Z9'])
  expect(boxNotes(line({ notes: 'Blue sleeve' }), boxesFor(line())[0])).toBe('Charger included · Blue sleeve')
})

describe('tracking list', () => {
  const usps = { carrier: 'usps' as const, tracking_number: '9400111899223344556677' }
  const ups = { carrier: 'ups' as const, tracking_number: '1Z9' }
  it('puts each device’s tracking in its own column, the same number when they share a box', () => {
    expect(trackingList([
      { name: 'Ana', email: 'ana@x.org', boxes: [{ kinds: ['laptop', 'hotspot'], shipment: usps }] },
      { name: 'Bea', email: 'bea@x.org', boxes: [{ kinds: ['laptop'], shipment: usps }, { kinds: ['booster'], shipment: ups }] },
      { name: 'Cam', email: 'cam@x.org', boxes: [{ kinds: ['laptop'], shipment: null }] },
    ])).toEqual([
      ['Ana', 'ana@x.org', 'USPS 9400111899223344556677', 'USPS 9400111899223344556677', ''],
      ['Bea', 'bea@x.org', 'USPS 9400111899223344556677', '', 'UPS 1Z9'],
      ['Cam', 'cam@x.org', '', '', ''],
    ])
  })
  it('writes the email, one entry per box, only once something shipped', () => {
    expect(trackingEmail('Ana Lopez', [{ kinds: ['laptop', 'hotspot'], shipment: usps }, { kinds: ['booster'], shipment: null }])).toBe([
      'Hi Ana,', '', 'Here are your device tracking numbers:', '',
      'Laptop and hotspot: USPS 9400111899223344556677', 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223344556677',
    ].join('\n'))
    expect(trackingEmail(null, [{ kinds: ['booster'], shipment: { carrier: 'other', tracking_number: 'A1' } }])).toBe('Hi,\n\nHere are your device tracking numbers:\n\nWifi booster: Other A1')
    expect(trackingEmail('Cam', [{ kinds: ['laptop'], shipment: null }])).toBeNull()
  })
  it('says Shipped by Amazon when there is no number', () => {
    const boxes = [{ kinds: ['booster' as const], shipment: { carrier: 'amazon' as const, tracking_number: '' } }]
    expect(trackingList([{ name: 'Ana', email: 'a', boxes }])[0][4]).toBe('Shipped by Amazon')
    expect(trackingEmail('Ana', boxes)).toBe('Hi Ana,\n\nYour equipment is on the way:\n\nWifi booster: Shipped by Amazon')
    expect(trackingEmail('Ana', [{ kinds: ['booster'], shipment: { carrier: 'amazon', tracking_number: '', arriving_by: '2027-01-03' } }])).toContain('Wifi booster: Shipped by Amazon, arriving by Jan 3, 2027')
  })
  it('pastes and downloads safely', () => {
    expect(toTsv([['A\tb', 'x'], ['=HYPERLINK(1)', '']])).toBe("A b\tx\n'=HYPERLINK(1)\t")
    expect(toCsv([['Lee, "Jo"', '']])).toBe('"Lee, ""Jo""",""')
  })
})

describe('linkShipment', () => {
  const lap = { id: 'lap2', kind: 'laptop' as const }
  const hot = { id: 'hot', kind: 'hotspot' as const }
  const link = (over: Partial<ClassShipmentLine>, devs: Parameters<typeof linkShipment>[2], need: Parameters<typeof linkShipment>[3] = 'none') => {
    const l = line(over)
    const change = linkShipment(l, 'b1', devs, need)
    return { change, state: lineState({ ...l, ...change }, devices).state }
  }
  it('marks the laptop shipped, swapping out the one picked', () => {
    expect(link({}, [lap])).toEqual({ change: { laptop_device_id: 'lap2', laptop_shipment_id: 'b1' }, state: 'shipped' })
  })
  it('settles a student nobody had gone through, unless they still need wifi', () => {
    expect(link({ wifi_kind: null, laptop_device_id: null }, [lap]).state).toBe('shipped')
    expect(link({ wifi_kind: null, laptop_device_id: null }, [lap], 'hotspot')).toMatchObject({ change: { laptop_shipment_id: 'b1' }, state: 'to_do' })
    expect(link({ wifi_kind: null, laptop_device_id: null }, [lap, hot], 'none').state).toBe('shipped')
  })
  it('keeps waiting for a vendor’s hotspot, and closes it when ours ships instead', () => {
    const vendor = { wifi_kind: 'hotspot', wifi_source: 'vendor' } as const
    expect(link(vendor, [lap]).state).toBe('waiting_vendor')
    expect(link({ ...vendor, laptop_shipment_id: 'b0' }, [hot])).toMatchObject({ change: { wifi_shipment_id: 'b1', wifi_source: 'us' }, state: 'shipped' })
    expect(link({ ...vendor, wifi_device_id: 'hot' }, [hot]).change).not.toHaveProperty('wifi_source')
  })
  it('ignores a box with nothing this row is waiting for', () => {
    expect(link({}, [hot]).change).toBeNull()
    expect(link({ laptop_shipment_id: 'b0' }, [lap]).change).toBeNull()
  })
})

describe('laptopGivenElsewhere', () => {
  it('stops sending one, but leaves the picked laptop waiting for tracking', () => {
    expect(laptopGivenElsewhere(line(), 'lap2', 'none')).toEqual({ send_laptop: false, laptop_device_id: null })
    expect(laptopGivenElsewhere(line({ wifi_kind: null }), 'lap2', 'none')).toMatchObject({ wifi_kind: 'none' })
    expect(laptopGivenElsewhere(line({ wifi_kind: null }), 'lap2', 'hotspot')).not.toHaveProperty('wifi_kind')
    expect(laptopGivenElsewhere(line(), 'lap', 'none')).toBeNull()
    expect(laptopGivenElsewhere(line({ laptop_shipment_id: 'b0' }), 'lap2', 'none')).toBeNull()
  })
})
