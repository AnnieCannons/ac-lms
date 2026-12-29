import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { matchTracking, readTrackingRows, type MatchBox, type TrackingFileRow } from '@/lib/hardware-tracking-file'
import { readXlsx } from '@/lib/read-xlsx'

const head = ['Recipient', 'Email', 'Tracking Number', 'Status', 'Ship Date', 'Address Line 1', 'Carrier']
const read = (...rows: string[][]) => {
  const res = readTrackingRows([[head, ...rows]])
  if (!res.ok) throw new Error(res.error)
  return res
}
const row = (recipient: string, email = ''): TrackingFileRow => ({ recipient, email, carrier: 'usps', tracking: recipient })
const box = (name: string, email = 'x@example.com', key = name): MatchBox => ({ key, studentId: name + email, name, email })
const match = (rows: TrackingFileRow[], boxes: MatchBox[]) => matchTracking(rows, boxes).map(m => [rows[m.row].recipient, m.key, m.firstNameOnly])

describe('readXlsx', () => {
  it.each([true, false])('reads shared strings, gaps and numbers (compressed: %s)', async compression => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Name', null, 'Número & co'], ['Ana', null, 12]]), 'One')
    const data = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression, bookSST: true }) as ArrayBuffer
    expect(await readXlsx(data)).toEqual([[['Name', '', 'Número & co'], ['Ana', '', '12']]])
  })
  it('refuses something that is not a spreadsheet', async () => {
    await expect(readXlsx(new TextEncoder().encode('hello').buffer as ArrayBuffer)).rejects.toThrow()
  })
})

describe('readTrackingRows', () => {
  it('keeps outgoing boxes, skips return labels and never picks up addresses', () => {
    const res = read(
      ['Ana Diaz', '', '9334 6110', 'Purchased', '12/28/26', '1 Main St', 'USPS'],
      ['Ana Diaz', '', '9301', 'Return Pending', '12/28/26', '1 Main St', 'USPS'],
      ['Bo Lee', '', '1Z27', 'Purchased', '12/28/26', '2 Main St', 'UPS'],
    )
    expect(res).toEqual({
      ok: true, shippedOn: '2026-12-28', mixedDates: false, skipped: 1,
      rows: [{ recipient: 'Ana Diaz', email: '', carrier: 'usps', tracking: '93346110' }, { recipient: 'Bo Lee', email: '', carrier: 'ups', tracking: '1Z27' }],
    })
  })
  it('reads Excel day numbers and notices different ship dates', () => {
    expect(read(['A', '', '1', '', '46384', '', 'USPS']).shippedOn).toBe('2026-12-28')
    expect(read(['A', '', '1', '', '12/28/26', '', ''], ['B', '', '2', '', '12/29/26', '', ''])).toMatchObject({ shippedOn: null, mixedDates: true })
  })
  it('refuses shortened numbers, other files and files with only returns', () => {
    expect(readTrackingRows([[head, ['A', '', '9.33E+21', '', '', '', '']]])).toMatchObject({ ok: false })
    expect(readTrackingRows([[['Serial number'], ['x']]])).toMatchObject({ ok: false })
    expect(readTrackingRows([[head, ['A', '', '1', 'Return Pending', '', '', '']]])).toMatchObject({ ok: false })
  })
})

describe('matchTracking', () => {
  it('matches by email, full name, surname in the email, then first name only', () => {
    expect(match(
      [row('Someone Else', 'ana@example.com'), row('bo LEE'), row('Cy Young'), row('Di Fox')],
      [box('Ana', 'ana@example.com'), box('Bo Lee'), box('Cy', 'young.cy@example.com'), box('Di')],
    )).toEqual([['Someone Else', 'Ana', false], ['bo LEE', 'Bo Lee', false], ['Cy Young', 'Cy', false], ['Di Fox', 'Di', true]])
  })
  it('does not guess between two people, a different surname or two boxes', () => {
    expect(match([row('Ana Diaz')], [box('Ana', 'a@x.co', '1'), box('Ana', 'b@x.co', '2')])).toEqual([])
    expect(match([row('Ana Diaz'), row('Ana Ruiz')], [box('Ana')])).toEqual([])
    expect(match([row('Ana Diaz')], [box('Ana Ruiz')])).toEqual([])
    expect(match([row('Ana Diaz')], [box('Ana Diaz', 'a@x.co', 'main'), box('Ana Diaz', 'a@x.co', 'wifi')])).toEqual([])
  })
})
