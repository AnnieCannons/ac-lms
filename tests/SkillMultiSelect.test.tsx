import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import SkillMultiSelect from '@/components/ui/SkillMultiSelect'

const OPTIONS = [{ id: '1', name: 'React' }, { id: '2', name: 'Git' }, { id: '3', name: 'CSS' }]

function Harness({ selectAll = true, options = OPTIONS }: { selectAll?: boolean; options?: typeof OPTIONS }) {
  const [ids, setIds] = useState<string[]>([])
  return <SkillMultiSelect label="Skills" placeholder="Search" options={options} selectedIds={ids} onChange={setIds} selectAll={selectAll} />
}

const chips = () => screen.queryAllByRole('button', { name: /^Remove / }).map(b => b.textContent?.replace('✕', '').trim())

describe('SkillMultiSelect select all', () => {
  it('ticks every skill, then becomes Clear all and clears them', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('combobox'))
    await user.click(screen.getByRole('option', { name: 'Select all' }))
    expect(chips()).toEqual(['React', 'Git', 'CSS'])
    await user.click(screen.getByRole('option', { name: 'Clear all' }))
    expect(chips()).toEqual([])
    expect(screen.getByRole('option', { name: 'Select all' })).toBeInTheDocument()
  })

  it('is reachable by keyboard: arrow to the first row and press Enter', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('combobox'))
    await user.keyboard('{Enter}')
    expect(chips()).toEqual(['React', 'Git', 'CSS'])
  })

  it('arrows move from Select all down to the skills', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('combobox'))
    await user.keyboard('{ArrowDown}{Enter}')
    expect(chips()).toEqual(['React'])
  })

  it('is hidden while searching, with one skill, or when not asked for', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<Harness />)
    await user.type(screen.getByRole('combobox'), 'gi')
    expect(screen.queryByRole('option', { name: 'Select all' })).not.toBeInTheDocument()
    unmount()

    const one = render(<Harness options={[OPTIONS[0]]} />)
    await user.click(screen.getByRole('combobox'))
    expect(screen.queryByRole('option', { name: 'Select all' })).not.toBeInTheDocument()
    one.unmount()

    render(<Harness selectAll={false} />)
    await user.click(screen.getByRole('combobox'))
    expect(screen.queryByRole('option', { name: 'Select all' })).not.toBeInTheDocument()
  })
})
