import { it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import TrackingListTable from '@/components/hardware/TrackingListTable'

it('opens a student’s email, copies the edited text, and marks them copied', async () => {
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  render(<TrackingListTable fileName="x" rows={[['Ana', 'ana@x.org', 'USPS 1', '', ''], ['Bea', 'bea@x.org', '', '', '']]} emails={['Hi Ana,', null]} />)
  expect(screen.getAllByRole('button', { name: /Write email/ })).toHaveLength(1)
  expect(screen.getByText('Not shipped yet')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Write email to Ana' }))
  fireEvent.change(screen.getByLabelText('Email to Ana'), { target: { value: 'Hello Ana,' } })
  fireEvent.click(screen.getByRole('button', { name: 'Copy email' }))
  expect(writeText).toHaveBeenCalledWith('Hello Ana,')
  expect(await screen.findByText('Copied')).toBeTruthy()
})
