import { it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const { shipClassBox } = vi.hoisted(() => ({ shipClassBox: vi.fn(async () => ({ ok: true })) }))
vi.mock('@/lib/hardware-class-shipment-actions', () => ({ shipClassBox }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
import TrackingForm from '@/components/hardware/TrackingForm'

const box = (lineId: string, name: string) => ({ lineId, boxKey: 'main' as const, name, contents: 'LAP-1', needsDevice: null })
beforeEach(() => shipClassBox.mockClear())

it('choosing Amazon for every box ships only the ones filled in', async () => {
  render(<TrackingForm ours={[box('l1', 'Ana'), box('l2', 'Bea'), box('l3', 'Cam')]} vendor={[]} today="2026-12-28" />)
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
