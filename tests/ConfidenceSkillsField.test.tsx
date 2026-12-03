import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import ConfidenceSkillsField from '@/components/ui/ConfidenceSkillsField'
import type { ConfidenceSkill } from '@/lib/skill-actions'
import * as skillActions from '@/lib/skill-actions'

vi.mock('@/lib/skill-actions', () => ({
  listSkills: vi.fn(),
  createSkill: vi.fn(),
  renameSkill: vi.fn(),
}))

const EXISTING_SKILLS: ConfidenceSkill[] = [
  { id: '1', name: 'JavaScript' },
  { id: '2', name: 'React' },
]

function Harness({ initial = [] as ConfidenceSkill[] }) {
  const [value, setValue] = useState<ConfidenceSkill[]>(initial)
  return <ConfidenceSkillsField value={value} onChange={setValue} />
}

beforeEach(() => {
  vi.mocked(skillActions.listSkills).mockResolvedValue({ error: null, skills: EXISTING_SKILLS })
})

describe('ConfidenceSkillsField', () => {
  it('filters suggestions case-insensitively as the instructor types', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const input = await screen.findByPlaceholderText('Type to search or create a skill…')
    await user.type(input, 'java')
    expect(await screen.findByText('JavaScript')).toBeInTheDocument()
    expect(screen.queryByText('React')).not.toBeInTheDocument()
  })

  it('selecting an existing suggestion adds it as a tag without creating a duplicate', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const input = await screen.findByPlaceholderText('Type to search or create a skill…')
    await user.type(input, 'React')
    const suggestion = await screen.findByText('React')
    await user.click(suggestion)
    expect(skillActions.createSkill).not.toHaveBeenCalled()
    expect(await screen.findByLabelText('Remove React')).toBeInTheDocument()
  })

  it('pressing Enter on unmatched text creates a new skill and adds it as a tag', async () => {
    const newSkill: ConfidenceSkill = { id: '3', name: 'GraphQL' }
    vi.mocked(skillActions.createSkill).mockResolvedValue({ error: null, skill: newSkill })
    const user = userEvent.setup()
    render(<Harness />)
    const input = await screen.findByPlaceholderText('Type to search or create a skill…')
    await user.type(input, 'GraphQL{Enter}')
    await waitFor(() => expect(skillActions.createSkill).toHaveBeenCalledWith('GraphQL'))
    expect(await screen.findByLabelText('Remove GraphQL')).toBeInTheDocument()
  })

  it('removing a tag does not call createSkill or renameSkill', async () => {
    const user = userEvent.setup()
    render(<Harness initial={[EXISTING_SKILLS[0]]} />)
    const removeButton = await screen.findByLabelText('Remove JavaScript')
    await user.click(removeButton)
    expect(screen.queryByLabelText('Remove JavaScript')).not.toBeInTheDocument()
    expect(skillActions.createSkill).not.toHaveBeenCalled()
    expect(skillActions.renameSkill).not.toHaveBeenCalled()
  })

  it('renaming an already-tagged skill updates the displayed name', async () => {
    vi.mocked(skillActions.renameSkill).mockResolvedValue({ error: null })
    const user = userEvent.setup()
    render(<Harness initial={[EXISTING_SKILLS[0]]} />)
    const renameButton = await screen.findByLabelText('Rename JavaScript')
    await user.click(renameButton)
    const renameInput = screen.getByDisplayValue('JavaScript')
    await user.clear(renameInput)
    await user.type(renameInput, 'JS (ES2024){Enter}')
    await waitFor(() => expect(skillActions.renameSkill).toHaveBeenCalledWith('1', 'JS (ES2024)'))
    expect(await screen.findByText('JS (ES2024)')).toBeInTheDocument()
  })

  it('offers a rename affordance on a suggestion while still searching, before it is selected', async () => {
    vi.mocked(skillActions.renameSkill).mockResolvedValue({ error: null })
    const user = userEvent.setup()
    render(<Harness />)
    const input = await screen.findByPlaceholderText('Type to search or create a skill…')
    await user.type(input, 'java')
    const renameButton = await screen.findByLabelText('Rename JavaScript')
    await user.click(renameButton)
    const renameInput = screen.getByDisplayValue('JavaScript')
    await user.clear(renameInput)
    await user.type(renameInput, 'JS (ES2024){Enter}')
    await waitFor(() => expect(skillActions.renameSkill).toHaveBeenCalledWith('1', 'JS (ES2024)'))
    // Renaming from the dropdown must not select/tag the skill onto this assignment.
    expect(skillActions.createSkill).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Remove JS (ES2024)')).not.toBeInTheDocument()
  })

  describe('keyboard navigation of the suggestions', () => {
    const FOUR: ConfidenceSkill[] = [
      { id: '1', name: 'Alpha' }, { id: '2', name: 'Bravo' }, { id: '3', name: 'Charlie' }, { id: '4', name: 'Delta' },
    ]
    const highlighted = () =>
      screen.getAllByRole('listitem').map((li, i) => (li.className.includes('bg-teal-light') ? i : -1)).filter(i => i >= 0)

    it('the down arrow moves one suggestion at a time, not always to the second', async () => {
      vi.mocked(skillActions.listSkills).mockResolvedValue({ error: null, skills: FOUR })
      const user = userEvent.setup()
      render(<Harness />)
      const input = await screen.findByPlaceholderText('Type to search or create a skill…')
      await user.click(input)
      expect(highlighted()).toEqual([0])
      await user.keyboard('{ArrowDown}')
      expect(highlighted()).toEqual([1])
      await user.keyboard('{ArrowDown}')
      expect(highlighted()).toEqual([2])
      await user.keyboard('{ArrowDown}')
      expect(highlighted()).toEqual([3])
      // stops at the last one
      await user.keyboard('{ArrowDown}')
      expect(highlighted()).toEqual([3])
    })

    it('the up arrow moves back one at a time and stops at the first', async () => {
      vi.mocked(skillActions.listSkills).mockResolvedValue({ error: null, skills: FOUR })
      const user = userEvent.setup()
      render(<Harness />)
      const input = await screen.findByPlaceholderText('Type to search or create a skill…')
      await user.click(input)
      await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}')
      expect(highlighted()).toEqual([2])
      await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}')
      expect(highlighted()).toEqual([0])
    })

    it('Enter adds the suggestion that is highlighted, not the first or second', async () => {
      vi.mocked(skillActions.listSkills).mockResolvedValue({ error: null, skills: FOUR })
      const user = userEvent.setup()
      render(<Harness />)
      const input = await screen.findByPlaceholderText('Type to search or create a skill…')
      await user.click(input)
      await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
      expect(await screen.findByLabelText('Remove Charlie')).toBeInTheDocument()
    })

    it('opens the list with the first suggestion highlighted when the down arrow is pressed while it is closed', async () => {
      vi.mocked(skillActions.listSkills).mockResolvedValue({ error: null, skills: FOUR })
      const user = userEvent.setup()
      render(<Harness />)
      const input = await screen.findByPlaceholderText('Type to search or create a skill…')
      await user.click(input)
      await user.keyboard('{Escape}')
      expect(screen.queryAllByRole('listitem')).toHaveLength(0)
      await user.keyboard('{ArrowDown}')
      expect(highlighted()).toEqual([0])
    })
  })

  describe('creating a skill from the keyboard when other skills match what was typed', () => {
    const SKILLS: ConfidenceSkill[] = [{ id: '1', name: 'GitHub' }, { id: '2', name: 'Gitlab' }]
    const highlighted = () =>
      screen.getAllByRole('listitem').map((li, i) => (li.className.includes('bg-teal-light') ? i : -1)).filter(i => i >= 0)

    it('the down arrow reaches the Create row after the matching suggestions, and Enter creates the typed name', async () => {
      vi.mocked(skillActions.listSkills).mockResolvedValue({ error: null, skills: SKILLS })
      vi.mocked(skillActions.createSkill).mockResolvedValue({ error: null, skill: { id: '9', name: 'Git' } })
      const user = userEvent.setup()
      render(<Harness />)
      const input = await screen.findByPlaceholderText('Type to search or create a skill…')
      await user.type(input, 'Git')
      expect(screen.getAllByRole('listitem')).toHaveLength(3) // GitHub, Gitlab, + Create "Git"
      await user.keyboard('{ArrowDown}{ArrowDown}')
      expect(highlighted()).toEqual([2])
      await user.keyboard('{ArrowDown}') // stops on the Create row
      expect(highlighted()).toEqual([2])
      await user.keyboard('{Enter}')
      await waitFor(() => expect(skillActions.createSkill).toHaveBeenCalledWith('Git'))
      expect(await screen.findByLabelText('Remove Git')).toBeInTheDocument()
    })

    it('Enter without moving still adds the first matching suggestion, as before', async () => {
      vi.mocked(skillActions.listSkills).mockResolvedValue({ error: null, skills: SKILLS })
      const user = userEvent.setup()
      render(<Harness />)
      const input = await screen.findByPlaceholderText('Type to search or create a skill…')
      await user.type(input, 'Git{Enter}')
      expect(await screen.findByLabelText('Remove GitHub')).toBeInTheDocument()
      expect(skillActions.createSkill).not.toHaveBeenCalled()
    })
  })

  it('pressing the mouse down on a suggestion\'s rename pencil starts the rename without needing a click, and does not select the skill', async () => {
    // Safari and Firefox on a Mac do not focus a button on click, so the search box loses focus on mouse-down
    // and the list closes before a click can arrive. The pencil must act on mouse-down and keep the focus.
    const user = userEvent.setup()
    render(<Harness />)
    const input = await screen.findByPlaceholderText('Type to search or create a skill…')
    await user.type(input, 'java')
    const pencil = await screen.findByLabelText('Rename JavaScript')
    const notPrevented = fireEvent.mouseDown(pencil)
    expect(notPrevented).toBe(false) // default prevented: the search box keeps focus
    expect(await screen.findByDisplayValue('JavaScript')).toBeInTheDocument()
    expect(screen.queryByLabelText('Remove JavaScript')).not.toBeInTheDocument()
    expect(skillActions.renameSkill).not.toHaveBeenCalled()
  })
})
