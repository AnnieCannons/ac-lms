import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ usePathname: () => '/docs/student/getting-started' }))

import DocsLayout from '@/components/docs/DocsLayout'
import SkillConfidence from '@/components/docs/student/SkillConfidence'
import InstructorAssignments from '@/components/docs/instructor/Assignments'
import InstructorSkillConfidence from '@/components/docs/instructor/SkillConfidence'

const layout = (showSkillConfidence?: boolean) =>
  render(
    <DocsLayout guide="student" section="getting-started" isInstructor={false} backHref="/student/courses" showSkillConfidence={showSkillConfidence}>
      <p>content</p>
    </DocsLayout>
  )

describe('Confidence Tracker help docs', () => {
  it('lists the section in the student menu only when the feature is on', () => {
    const { unmount } = layout(true)
    expect(screen.getByRole('link', { name: 'Confidence Tracker' })).toHaveAttribute('href', '/docs/student/confidence-tracker')
    unmount()
    layout(false)
    expect(screen.queryByRole('link', { name: 'Confidence Tracker' })).not.toBeInTheDocument()
  })

  it('hides it by default, so a page that forgets the flag never leaks the entry', () => {
    layout()
    expect(screen.queryByRole('link', { name: 'Confidence Tracker' })).not.toBeInTheDocument()
  })

  it('does not hide the other student sections', () => {
    layout(false)
    expect(screen.getByRole('link', { name: 'Assignments' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Flashcard App' })).toBeInTheDocument()
  })

  it('the section explains rating, goals, growing vs maintaining, patterns and who can see it', () => {
    render(<SkillConfidence />)
    expect(screen.getByRole('heading', { level: 1, name: 'Confidence Tracker' })).toBeInTheDocument()
    for (const h of [
      /Rating Skills When You Turn In/, /Setting a Goal/, /Skills You Feel Confident On/,
      /My Confidence Tracker/, /Patterns/, /Who Can See Your Ratings/,
    ]) {
      expect(screen.getByRole('heading', { name: h })).toBeInTheDocument()
    }
    expect(screen.getByText(/Skills you.re growing/)).toBeInTheDocument()
    expect(screen.getByText(/Skills you.re maintaining/)).toBeInTheDocument()
  })

  it('says plainly that ratings and goals are not part of grades', () => {
    render(<SkillConfidence />)
    expect(screen.getByText(/not part of your grades/)).toBeInTheDocument()
  })

  it('explains that it helps students see how their studying relates to their confidence', () => {
    render(<SkillConfidence />)
    expect(screen.getByText(/how your studying shows up in your confidence/, { exact: false })).toBeInTheDocument()
  })

  it('has numbered how-to-rate steps in order', () => {
    const { container } = render(<SkillConfidence />)
    const h = screen.getByRole('heading', { name: 'How to rate a skill' })
    expect(h).toBeInTheDocument()
    // Only look after the heading: some phrases also appear earlier in the section.
    const all = container.textContent ?? ''
    const text = all.slice(all.indexOf('How to rate a skill'))
    const order = ['Open an assignment that has tagged skills', 'above the Submit button', 'pick a number from 1 to 10', 'set a goal for a skill you rated below 10', 'Click Submit']
    const positions = order.map(o => text.indexOf(o))
    expect(positions.every(p => p >= 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
  })

  it('uses no mastered or reactivate wording, which was removed from the feature', () => {
    const { container } = render(<SkillConfidence />)
    expect(container.textContent).not.toMatch(/mastered|reactivat/i)
  })
})

describe('Tagging Confidence Skills instructor docs', () => {
  it('is always shown in Assignments & Grading (tagging is live whatever the flag), with steps and a note that students see nothing yet', () => {
    render(<InstructorAssignments />)
    expect(screen.getByText('Tagging Confidence Skills')).toBeInTheDocument()
    expect(screen.getByText(/Students only see the rating prompt once Confidence Tracker is switched on/)).toBeInTheDocument()
    expect(screen.getByText(/to create a new skill with the name exactly as you typed it/)).toBeInTheDocument()
    expect(screen.getByText(/A rename applies everywhere that skill is used/)).toBeInTheDocument()
    expect(screen.getByText(/TAs cannot/)).toBeInTheDocument()
    expect(screen.getByText(/Click the trash icon beside a skill in the list to delete it/)).toBeInTheDocument()
    expect(screen.getByText(/can only be deleted if no student has rated it/, { exact: false })).toBeInTheDocument()
  })
})

describe('Instructor docs: the two kinds of skills and no-ratings wording', () => {
  it('Creating an Assignment does not call Skills tags optional, and explains the two kinds of skills', () => {
    const { container } = render(<InstructorAssignments />)
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/Optionally pick/)
    expect(text).toMatch(/There are two kinds of skills, and an assignment can have both/)
    expect(text).toMatch(/Changing one never changes the other/)
    expect(text).toMatch(/Open the assignment editor and add Confidence Skills/)
    expect(text).toMatch(/If you created the assignment from the Course Outline, open it and click Edit/)
    expect(text).toMatch(/Confidence Skills are only in the full assignment editor, not in the Create modal or the Course Outline.s add form/)
  })

  it('explains what No ratings yet can mean without implying anything about the student', () => {
    const { container } = render(<InstructorSkillConfidence />)
    const text = container.textContent ?? ''
    expect(text).toMatch(/have not turned in a tagged assignment yet, they turned it in before the skill was tagged, or they chose not to rate/)
    expect(text).toMatch(/It says nothing about how the student is doing/)
  })
})

describe('Confidence Tracker instructor docs', () => {
  const instructorLayout = (show?: boolean) =>
    render(
      <DocsLayout guide="instructor" section="getting-started" isInstructor backHref="/instructor/courses" showSkillConfidence={show}>
        <p>content</p>
      </DocsLayout>
    )

  it('lists the section in the instructor menu only when the feature is on', () => {
    const { unmount } = instructorLayout(true)
    expect(screen.getByRole('link', { name: 'Confidence Tracker' })).toHaveAttribute('href', '/docs/instructor/confidence-tracker')
    unmount()
    instructorLayout(false)
    expect(screen.queryByRole('link', { name: 'Confidence Tracker' })).not.toBeInTheDocument()
  })

  it('covers the three tabs, access, patterns care and Student View', () => {
    const { container } = render(<InstructorSkillConfidence />)
    for (const title of ['What the Confidence Tracker Is', 'Class Overview', 'By Student', 'Patterns', 'Using It Well']) {
      expect(screen.getByRole('button', { name: title })).toBeInTheDocument()
    }
    const text = container.textContent ?? ''
    expect(text).toMatch(/TAs cannot/)
    expect(text).toMatch(/read-only/)
    expect(text).toMatch(/never names students/)
    expect(text).toMatch(/Not answered yet/)
    expect(screen.getByRole('link', { name: 'Student View' })).toHaveAttribute('href', '/docs/instructor/student-preview')
  })

  it('uses no mastered or reactivate wording, which was removed from the feature', () => {
    const { container } = render(<InstructorSkillConfidence />)
    expect(container.textContent).not.toMatch(/mastered|reactivat/i)
  })
})
