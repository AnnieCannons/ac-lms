import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import ConfidenceSkillsField from '@/components/ui/ConfidenceSkillsField'
import * as skillActions from '@/lib/skill-actions'
import type { ConfidenceSkill, SkillUsage } from '@/lib/skill-actions'

vi.mock('@/lib/skill-actions', () => ({
  listSkills: vi.fn(),
  createSkill: vi.fn(),
  renameSkill: vi.fn(),
  getSkillUsage: vi.fn(),
  deleteSkill: vi.fn(),
}))

const SKILLS: ConfidenceSkill[] = [
  { id: '1', name: 'JavaScript' },
  { id: '2', name: 'React' },
  { id: '3', name: 'SQL' },
]

const FREE: SkillUsage = { ratingCount: 0, studentCount: 0, inUse: false, assignments: [], trashedAssignments: 0 }

function Harness() {
  const [value, setValue] = useState<ConfidenceSkill[]>([])
  return <ConfidenceSkillsField value={value} onChange={setValue} />
}

async function openDeleteFor(name: string, typed = name.slice(0, 4)) {
  const user = userEvent.setup()
  render(<Harness />)
  const input = await screen.findByPlaceholderText('Type to search or create a skill…')
  await user.type(input, typed)
  await user.click(await screen.findByLabelText(`Delete ${name}`))
  return user
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(skillActions.listSkills).mockResolvedValue({ error: null, skills: SKILLS })
  vi.mocked(skillActions.getSkillUsage).mockResolvedValue({ error: null, usage: FREE })
  vi.mocked(skillActions.deleteSkill).mockResolvedValue({ error: null })
})

describe('deleting a skill from the tagging dropdown', () => {
  it('shows a delete button on each suggestion, and pressing the mouse down on it opens the dialog without tagging the skill', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const input = await screen.findByPlaceholderText('Type to search or create a skill…')
    await user.type(input, 'java')
    const trash = await screen.findByLabelText('Delete JavaScript')
    // Safari and Firefox on a Mac never send the click here (the list closes on blur), so it acts on mouse-down.
    expect(fireEvent.mouseDown(trash)).toBe(false) // default prevented: the search box keeps focus
    expect(await screen.findByRole('dialog', { name: 'Delete "JavaScript"?' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Remove JavaScript')).not.toBeInTheDocument()
    expect(skillActions.deleteSkill).not.toHaveBeenCalled()
  })

  it('closes the suggestion list when the dialog opens, so the list cannot cover the dialog\'s buttons', async () => {
    await openDeleteFor('JavaScript')
    await screen.findByRole('dialog', { name: 'Delete "JavaScript"?' })
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('asks the server where the skill is used before offering to delete it', async () => {
    await openDeleteFor('JavaScript')
    await waitFor(() => expect(skillActions.getSkillUsage).toHaveBeenCalledWith('1'))
  })

  describe('a skill nobody has rated and that is not tagged anywhere', () => {
    it('is deleted after confirming, and disappears from the list', async () => {
      const user = await openDeleteFor('JavaScript')
      expect(await screen.findByText(/isn.t tagged on any assignment and nobody has rated it/)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Delete skill' }))
      await waitFor(() => expect(skillActions.deleteSkill).toHaveBeenCalledWith('1', null))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(screen.queryByLabelText('Delete JavaScript')).not.toBeInTheDocument()
    })

    it('is left alone when the dialog is cancelled', async () => {
      const user = await openDeleteFor('JavaScript')
      await user.click(await screen.findByRole('button', { name: 'Cancel' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(skillActions.deleteSkill).not.toHaveBeenCalled()
    })
  })

  describe('a skill students have rated', () => {
    const RATED: SkillUsage = { ratingCount: 9, studentCount: 3, inUse: true, assignments: [], trashedAssignments: 0 }

    it('cannot be deleted: it says how many students rated it, offers rename, and has no delete button', async () => {
      vi.mocked(skillActions.getSkillUsage).mockResolvedValue({ error: null, usage: RATED })
      await openDeleteFor('JavaScript')
      expect(await screen.findByText(/3 students have rated this skill, so it can.t be deleted/)).toBeInTheDocument()
      expect(screen.getByText(/rename it instead/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Delete skill' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Got it' })).toBeInTheDocument()
      expect(skillActions.deleteSkill).not.toHaveBeenCalled()
    })

    it('uses the singular for one student', async () => {
      vi.mocked(skillActions.getSkillUsage).mockResolvedValue({ error: null, usage: { ...RATED, studentCount: 1, ratingCount: 1 } })
      await openDeleteFor('JavaScript')
      expect(await screen.findByText(/1 student has rated this skill/)).toBeInTheDocument()
    })
  })

  describe('a skill nobody has rated but that is tagged on assignments', () => {
    const TAGGED: SkillUsage = {
      ...FREE,
      assignments: [
        { id: 'a1', title: 'Box model assignment', courseName: 'Intro to Programming (May 2026)' },
        { id: 'a2', title: 'Practice quiz', courseName: null },
      ],
      trashedAssignments: 1,
    }

    it('lists the assignments, and by default just removes it from them', async () => {
      vi.mocked(skillActions.getSkillUsage).mockResolvedValue({ error: null, usage: TAGGED })
      const user = await openDeleteFor('JavaScript')
      expect(await screen.findByText(/tagged on 2 assignments, and on 1 assignment in the trash/)).toBeInTheDocument()
      expect(screen.getByText('Box model assignment (Intro to Programming (May 2026))')).toBeInTheDocument()
      expect(screen.getByText('Practice quiz')).toBeInTheDocument()
      expect(screen.getByRole('combobox', { name: /use this skill instead/i })).toHaveValue('')
      await user.click(screen.getByRole('button', { name: 'Delete skill' }))
      await waitFor(() => expect(skillActions.deleteSkill).toHaveBeenCalledWith('1', null))
    })

    it('offers every other skill, not the one being deleted, and swaps it on the assignments when one is chosen', async () => {
      vi.mocked(skillActions.getSkillUsage).mockResolvedValue({ error: null, usage: TAGGED })
      const user = await openDeleteFor('JavaScript')
      const select = await screen.findByRole('combobox', { name: /use this skill instead/i })
      const options = Array.from(select.querySelectorAll('option')).map(o => o.textContent)
      expect(options).toEqual(["None, just delete this skill", 'React', 'SQL'])
      await user.selectOptions(select, 'React')
      await user.click(screen.getByRole('button', { name: 'Delete skill' }))
      await waitFor(() => expect(skillActions.deleteSkill).toHaveBeenCalledWith('1', '2'))
    })

    it('shows the first eight assignments and counts the rest', async () => {
      const many = Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, title: `Assignment ${i + 1}`, courseName: null }))
      vi.mocked(skillActions.getSkillUsage).mockResolvedValue({ error: null, usage: { ...FREE, assignments: many } })
      await openDeleteFor('JavaScript')
      expect(await screen.findByText('Assignment 8')).toBeInTheDocument()
      expect(screen.queryByText('Assignment 9')).not.toBeInTheDocument()
      expect(screen.getByText('and 2 more assignments')).toBeInTheDocument()
    })
  })

  describe('when something goes wrong', () => {
    it('shows the server\'s refusal, keeps the dialog open and keeps the skill', async () => {
      vi.mocked(skillActions.deleteSkill).mockResolvedValue({ error: '2 students have rated "JavaScript", so it can\'t be deleted.' })
      const user = await openDeleteFor('JavaScript')
      await user.click(await screen.findByRole('button', { name: 'Delete skill' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('2 students have rated "JavaScript"')
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Delete skill' })).toBeEnabled()
    })

    it('says so when the usage could not be checked, and offers no delete button', async () => {
      vi.mocked(skillActions.getSkillUsage).mockResolvedValue({ error: 'Only instructors, staff, or admins can manage confidence skills.', usage: null })
      await openDeleteFor('JavaScript')
      expect(await screen.findByRole('alert')).toHaveTextContent('Only instructors, staff, or admins')
      expect(screen.queryByRole('button', { name: 'Delete skill' })).not.toBeInTheDocument()
      expect(skillActions.deleteSkill).not.toHaveBeenCalled()
    })
  })
})
