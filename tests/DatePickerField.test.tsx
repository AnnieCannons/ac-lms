import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { addDays } from 'date-fns'
import DatePickerField from '@/components/ui/DatePickerField'

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 14, 12) }))
afterEach(() => vi.useRealTimers())

function open(props: Partial<React.ComponentProps<typeof DatePickerField>> = {}) {
  render(<DatePickerField value="" onChange={() => {}} {...props} />)
  fireEvent.click(screen.getByRole('button'))
}

describe('DatePickerField: marking today', () => {
  it('rings today and keeps it at full strength when markToday is set, even though it cannot be picked', () => {
    open({ markToday: true, minDate: addDays(new Date(), 1) })
    const today = screen.getByRole('button', { name: /^Today, .*October 14th, 2026/ })
    expect(today.parentElement?.className).toMatch(/ring-2/)
    expect(today.parentElement?.className).toMatch(/!opacity-100/)
    // Not selectable: the earliest date is tomorrow.
    expect(today).toBeDisabled()
  })

  it('still tells assistive tech which day is today', () => {
    open({ markToday: true, minDate: addDays(new Date(), 1) })
    expect(screen.getByRole('button', { name: /^Today, .*October 14th, 2026/ })).toHaveAttribute('aria-label', expect.stringContaining('Today'))
  })

  it('leaves other date pickers as they were when markToday is not set', () => {
    open()
    const today = screen.getByRole('button', { name: /^Today, .*October 14th, 2026/ })
    expect(today.parentElement?.className).not.toMatch(/ring-2/)
  })
})
