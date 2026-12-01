import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/lib/grade-actions', () => ({ markCompleteNoSubmission: vi.fn() }))

import GradebookCell from '@/components/ui/GradebookCell'

const base = { courseId: 'c1', assignmentId: 'a1', studentId: 's1' }
const renderCell = (props: Partial<React.ComponentProps<typeof GradebookCell>>) =>
  render(<table><tbody><tr><GradebookCell {...base} submission={null} dueDate={null} {...props} /></tr></tbody></table>)

const future = '2099-01-01T12:00:00Z'

describe('GradebookCell extended', () => {
  it('shows EXT for an extension that has not passed and nothing is submitted', () => {
    renderCell({ dueDate: future, extendedTo: future })
    expect(screen.getByLabelText(/^Extended to/)).toHaveTextContent('EXT')
  })

  it('an extension that has passed with no submission is missing, and says so', () => {
    renderCell({ dueDate: '2026-01-01', extendedTo: '2026-01-01' })
    expect(screen.getByLabelText(/^Missing — extended to/)).toHaveTextContent('–')
  })

  it('a turned-in grade still wins, with a small EXT note', () => {
    renderCell({ dueDate: future, extendedTo: future, submission: { status: 'graded', grade: 'complete' } })
    expect(screen.getByLabelText(/^Complete \(extended to/)).toHaveTextContent('✓')
    expect(screen.getByText('EXT')).toBeInTheDocument()
  })
})
