import { it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const { shipClassBox } = vi.hoisted(() => ({ shipClassBox: vi.fn(async () => ({ ok: true })) }))
vi.mock('@/lib/hardware-class-shipment-actions', () => ({ shipClassBox }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
import TrackingForm from '@/components/hardware/TrackingForm'

const box = (lineId: string, name: string) => ({ lineId, boxKey: 'main' as const, studentId: lineId, name, email: '', contents: 'LAP-1', needsDevice: null })
beforeEach(() => shipClassBox.mockClear())

it('choosing Amazon for every box ships only the ones filled in', async () => {
  render(<TrackingForm ours={[box('l1', 'Ana'), box('l2', 'Bea'), box('l3', 'Cam')]} vendor={[]} today="2026-12-28" recorded={[]} />)
  expect(screen.queryByRole('checkbox')).toBeNull()
  fireEvent.change(screen.getAllByLabelText('Carrier')[0], { target: { value: 'amazon' } })
  expect((screen.getByRole('button', { name: 'Mark shipped' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getAllByRole('checkbox')[0])
  fireEvent.change(screen.getByLabelText(/Arriving by for Bea/), { target: { value: '2027-01-03' } })
  fireEvent.click(screen.getByRole('button', { name: 'Mark 2 boxes shipped' }))
  expect(await screen.findByText('2 boxes marked shipped.')).toBeTruthy()
  expect(shipClassBox).toHaveBeenCalledWith('l2', 'main', expect.objectContaining({ carrier: 'amazon', arrivingBy: '2027-01-03' }))
  expect(shipClassBox).toHaveBeenCalledWith('l1', 'main', expect.objectContaining({ carrier: 'amazon', trackingNumber: '', arrivingBy: '' }))
  expect(shipClassBox).toHaveBeenCalledTimes(2)
})

it('fills in numbers from a Pirate Ship file and asks about names it does not know', async () => {
  render(<TrackingForm ours={[box('l1', 'Ana'), box('l2', 'Bea'), box('l3', 'Cam')]} vendor={[]} today="2026-12-30" recorded={['SAVED1']} />)
  fireEvent.change(screen.getByLabelText(/Tracking number for Cam/), { target: { value: 'TYPED1' } })
  const text = 'Recipient,Tracking Number,Status,Ship Date,Carrier\nAna Diaz,AAA1,Purchased,12/28/26,USPS\nAna Diaz,RET1,Return Pending,12/28/26,USPS\nZed Moss,1ZB2,Purchased,12/28/26,UPS\nOld Box,saved1,Purchased,12/28/26,USPS'
  const file = new File([text], 'labels.csv', { type: 'text/csv' })
  file.text = async () => text
  fireEvent.change(screen.getByLabelText('Pirate Ship file'), { target: { files: [file] } })

  expect(await screen.findByText(/Filled in 1 of 3 labels/)).toBeTruthy()
  expect(screen.getByText(/Matched by first name only/)).toBeTruthy()
  expect((screen.getByLabelText(/Tracking number for Cam/) as HTMLInputElement).value).toBe('TYPED1')
  expect((screen.getByLabelText('Shipped on') as HTMLInputElement).value).toBe('2026-12-28')
  expect(screen.queryByLabelText('Student for Old Box')).toBeNull()

  const pick = screen.getByLabelText('Student for Zed Moss') as HTMLSelectElement
  expect([...pick.options].map(o => o.text)).toEqual(['Not in this shipment', 'Bea (LAP-1)'])
  fireEvent.change(pick, { target: { value: 'l2:main' } })
  fireEvent.change(pick, { target: { value: '' } })
  expect((screen.getByLabelText(/Tracking number for Bea/) as HTMLInputElement).value).toBe('')
  fireEvent.change(pick, { target: { value: 'l2:main' } })

  expect(shipClassBox).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Mark 3 boxes shipped' }))
  expect(await screen.findByText('3 boxes marked shipped.')).toBeTruthy()
  expect(shipClassBox).toHaveBeenCalledWith('l1', 'main', expect.objectContaining({ carrier: 'usps', trackingNumber: 'AAA1', shippedOn: '2026-12-28' }))
  expect(shipClassBox).toHaveBeenCalledWith('l2', 'main', expect.objectContaining({ carrier: 'ups', trackingNumber: '1ZB2' }))
})
