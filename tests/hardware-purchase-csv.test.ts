import { describe, it, expect } from 'vitest'
import { parseCsv, parseCsvDate, readPurchaseCsv, splitModelAndYear } from '@/lib/hardware-purchase-csv'

const read = (text: string) => {
  const res = readPurchaseCsv(text)
  if (!res.ok) throw new Error(res.error)
  return res
}

describe('parseCsv', () => {
  it('handles quotes, a BOM, Windows line endings and blank rows', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""",2\r\n,\r\n')).toEqual([['a', 'b'], ['x, "y"', '2']])
  })
  it('reads tab separated files', () => {
    expect(parseCsv('a\tb\n1, 2\t3')).toEqual([['a', 'b'], ['1, 2', '3']])
  })
})

describe('splitModelAndYear', () => {
  it('takes a year off the end only', () => {
    expect(splitModelAndYear('MacBook Air M2, 2022')).toEqual({ makeModel: 'MacBook Air M2', modelYear: '2022' })
    expect(splitModelAndYear('MacBook Pro (2021)')).toEqual({ makeModel: 'MacBook Pro', modelYear: '2021' })
    expect(splitModelAndYear('Dell Latitude 5420')).toEqual({ makeModel: 'Dell Latitude 5420', modelYear: '' })
  })
})

describe('parseCsvDate', () => {
  it('accepts ISO and US dates and refuses impossible ones', () => {
    expect(parseCsvDate('2026-12-01')).toBe('2026-12-01')
    expect(parseCsvDate('12/1/2026')).toBe('2026-12-01')
    expect(parseCsvDate('12/1/26')).toBe('2026-12-01')
    expect(parseCsvDate('2/30/2026')).toBeNull()
    expect(parseCsvDate('Dec 1')).toBeNull()
  })
})

describe('readPurchaseCsv', () => {
  it('reads a file with a model number and a combined description', () => {
    const res = read('#,Serial number,Model,Description\n1,AAA111,A2681,"MacBook Air M2, 2022"\n2,BBB222,A2681,"MacBook Air M2, 2022"\n')
    expect(res.groups).toEqual([{
      label: 'MacBook Air M2, 2022', count: 2,
      values: { kind: 'laptop', makeModel: 'MacBook Air M2', modelYear: '2022', identifiers: 'AAA111\nBBB222' },
    }])
    expect(res.warnings).toEqual(['Not used: Model.'])
  })

  it('reads every template column', () => {
    const res = read('Serial number,Make and model,Year,Condition,Vendor,Purchase date,Cost,Warranty ends\nA1,MacBook Air M2,2022,Refurb,Back Market,12/1/2026,"$1,289.99",2027-12-01')
    expect(res.groups[0].values).toEqual({
      kind: 'laptop', makeModel: 'MacBook Air M2', modelYear: '2022', condition: 'refurbished', vendor: 'Back Market',
      purchasedOn: '2026-12-01', unitCost: '1289.99', warrantyEndsOn: '2027-12-01', identifiers: 'A1',
    })
    expect(res.warnings).toEqual([])
  })

  it('splits a file with several models, blanking details one group lacks', () => {
    const res = read('Serial,Make and model,Year\nA1,MacBook Air,2022\nB1,MacBook Pro,\nA2,macbook air,2022')
    expect(res.groups.map(g => [g.count, g.values.modelYear, g.values.identifiers])).toEqual([[2, '2022', 'A1\nA2'], [1, '', 'B1']])
  })

  it('treats a file with IMEIs as hotspots', () => {
    expect(read('IMEI,Model\n351234567890123,Franklin T10').groups[0].values).toMatchObject({ kind: 'hotspot', identifiers: '351234567890123' })
  })

  it('refuses IMEIs the spreadsheet shortened', () => {
    expect(readPurchaseCsv('IMEI\n3.51E+14')).toMatchObject({ ok: false })
  })

  it('reports skipped rows and values it cannot read', () => {
    expect(read('Serial number,Cost\nA1,free\n,20').warnings).toEqual([
      '1 row has no serial number and was skipped.', 'Could not read: free. Fill those in below.',
    ])
  })

  it('needs an identifier column and at least one device', () => {
    expect(readPurchaseCsv('Name,Year\nx,2022')).toMatchObject({ ok: false })
    expect(readPurchaseCsv('Serial number\n')).toMatchObject({ ok: false })
  })
})
