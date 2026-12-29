import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/lib/hardware-actions', () => ({ checkHardwareBatch: vi.fn(), createHardwarePurchaseBatch: vi.fn() }))

import BatchForm from '@/components/hardware/BatchForm'

const upload = (text: string, name = 'order.csv') => {
  const file = new File([text], name, { type: 'text/csv' })
  file.text = async () => text
  fireEvent.change(screen.getByLabelText('Purchase CSV file'), { target: { files: [file] } })
}

describe('uploading a purchase CSV', () => {
  it('fills in the form and keeps what was already typed', async () => {
    render(<BatchForm />)
    fireEvent.change(screen.getByLabelText(/^Vendor/), { target: { value: 'Back Market' } })
    upload('#,Serial number,Model,Description\n1,AAA111,A2681,"MacBook Air M2, 2022"\n2,BBB222,A2681,"MacBook Air M2, 2022"')
    expect(await screen.findByText(/Filled in 2 laptops/)).toBeTruthy()
    expect((screen.getByLabelText(/^Make and model/) as HTMLInputElement).value).toBe('MacBook Air M2')
    expect((screen.getByLabelText(/^Year/) as HTMLInputElement).value).toBe('2022')
    expect((screen.getByLabelText(/^Serial numbers/) as HTMLTextAreaElement).value).toBe('AAA111\nBBB222')
    expect((screen.getByLabelText(/^Vendor/) as HTMLInputElement).value).toBe('Back Market')
  })

  it('asks which model to fill in when the file has several', async () => {
    render(<BatchForm />)
    upload('Serial number,Make and model,Year\nA1,MacBook Air,2022\nB1,MacBook Pro,2021')
    const pro = await screen.findByLabelText('MacBook Pro, 2021 (1 laptop)')
    expect((screen.getByLabelText(/^Serial numbers/) as HTMLTextAreaElement).value).toBe('')
    fireEvent.click(pro)
    expect((screen.getByLabelText(/^Serial numbers/) as HTMLTextAreaElement).value).toBe('B1')
  })

  it('explains what to do with an Excel file', async () => {
    render(<BatchForm />)
    upload('x', 'order.xlsx')
    expect((await screen.findByRole('alert')).textContent).toMatch(/as a CSV first/)
  })
})
