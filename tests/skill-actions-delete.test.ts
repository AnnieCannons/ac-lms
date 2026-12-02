import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServerSupabaseClient: vi.fn(), createServiceSupabaseClient: vi.fn() }))

import { deleteSkill, getSkillUsage } from '@/lib/skill-actions'
import { createServerSupabaseClient, createServiceSupabaseClient } from '@/lib/supabase/server'

// Every method returns the chain, and awaiting it resolves to `result`.
function chain(result: unknown) {
  const c: unknown = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve(result).then(res)
      return () => c
    },
  })
  return c as never
}

const SKILL = { id: 's1', name: 'Gmail' }

interface Opts {
  user?: { id: string } | null
  role?: string | null
  skill?: { id: string; name: string } | null
  replacement?: { id: string } | null
  // Rows per usage table (the `confidence_tracker_` prefix is dropped).
  counts?: Partial<Record<'ratings' | 'skill_progress' | 'goal_history' | 'skill_events' | 'goal_outcomes', number>>
  taggedAssignmentIds?: string[]
  assignments?: { id: string; title: string; deleted_at: string | null; module_day_id: string | null }[]
  upsertError?: { message: string } | null
  deleteError?: { message: string } | null
}

function setup(o: Opts = {}) {
  const { user = { id: 'staff1' }, role = 'instructor' } = o
  const skill = o.skill === undefined ? SKILL : o.skill
  const events: string[] = []
  const upserts: { rows: unknown; options: unknown }[] = []
  const deletes: { table: string; col: string; val: unknown }[] = []

  vi.mocked(createServerSupabaseClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user } }) },
    from: () => chain({ data: role ? { role } : null }),
  } as never)

  const service = {
    from: (table: string) => {
      const name = table.replace('confidence_tracker_', '')
      return {
        select: (_cols: string, opts?: { head?: boolean }) => {
          if (opts?.head) return chain({ count: (o.counts as Record<string, number> | undefined)?.[name] ?? 0, error: null })
          if (table === 'confidence_tracker_skills') {
            return {
              eq: (_c: string, val: unknown) => ({
                maybeSingle: async () => ({ data: val === 's1' ? skill : val === 'r1' ? (o.replacement === undefined ? { id: 'r1' } : o.replacement) : null, error: null }),
              }),
            }
          }
          if (table === 'confidence_tracker_assignment_skills') return chain({ data: (o.taggedAssignmentIds ?? []).map(id => ({ assignment_id: id })), error: null })
          if (table === 'assignments') return chain({ data: o.assignments ?? [], error: null })
          if (table === 'module_days') return chain({ data: [{ id: 'd1', module_id: 'm1' }], error: null })
          if (table === 'modules') return chain({ data: [{ id: 'm1', course_id: 'c1' }], error: null })
          if (table === 'courses') return chain({ data: [{ id: 'c1', name: 'Intro to Programming (May 2026)' }], error: null })
          return chain({ data: [], error: null })
        },
        upsert: (rows: unknown, options: unknown) => {
          events.push('upsert')
          upserts.push({ rows, options })
          return Promise.resolve({ error: o.upsertError ?? null })
        },
        delete: () => ({
          eq: (col: string, val: unknown) => {
            events.push('delete')
            deletes.push({ table, col, val })
            return Promise.resolve({ error: o.deleteError ?? null })
          },
        }),
      }
    },
  }
  vi.mocked(createServiceSupabaseClient).mockReturnValue(service as never)
  return { events, upserts, deletes }
}

beforeEach(() => vi.clearAllMocks())

describe('deleteSkill: who can delete', () => {
  it('rejects someone who is not signed in', async () => {
    const s = setup({ user: null })
    expect((await deleteSkill('s1')).error).toMatch(/Not authenticated/)
    expect(s.deletes).toHaveLength(0)
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })

  it('rejects a student, and anyone whose role is not admin, instructor or staff (a TA is a student role)', async () => {
    const s = setup({ role: 'student' })
    expect((await deleteSkill('s1')).error).toMatch(/Only instructors, staff, or admins/)
    expect(s.deletes).toHaveLength(0)
    expect(createServiceSupabaseClient).not.toHaveBeenCalled()
  })

  for (const role of ['admin', 'instructor', 'staff']) {
    it(`allows ${role}`, async () => {
      const s = setup({ role })
      expect((await deleteSkill('s1')).error).toBeNull()
      expect(s.deletes).toEqual([{ table: 'confidence_tracker_skills', col: 'id', val: 's1' }])
    })
  }
})

describe('deleteSkill: what it will not delete', () => {
  it('deletes a skill nobody has rated and that is not tagged anywhere', async () => {
    const s = setup()
    expect(await deleteSkill('s1')).toEqual({ error: null })
    expect(s.deletes).toEqual([{ table: 'confidence_tracker_skills', col: 'id', val: 's1' }])
    expect(s.upserts).toHaveLength(0)
  })

  it('refuses when students have rated it, and says how many', async () => {
    const s = setup({ counts: { ratings: 9, skill_progress: 3 } })
    const result = await deleteSkill('s1')
    expect(result.error).toBe('3 students have rated "Gmail", so it can\'t be deleted. Deleting it would erase their ratings and goals.')
    expect(s.deletes).toHaveLength(0)
    expect(s.upserts).toHaveLength(0)
  })

  it('uses the singular for one student', async () => {
    setup({ counts: { ratings: 1, skill_progress: 1 } })
    expect((await deleteSkill('s1')).error).toMatch(/^1 student has rated "Gmail"/)
  })

  it('refuses when only goal history, events or answers are saved for it', async () => {
    for (const counts of [{ goal_history: 1 }, { skill_events: 2 }, { goal_outcomes: 1 }, { ratings: 1 }] as Opts['counts'][]) {
      const s = setup({ counts })
      expect((await deleteSkill('s1')).error).toMatch(/can't be deleted/)
      expect(s.deletes).toHaveLength(0)
    }
  })

  it('refuses even with a replacement chosen: nothing is moved when the skill is rated', async () => {
    const s = setup({ counts: { skill_progress: 2 }, taggedAssignmentIds: ['a1'] })
    expect((await deleteSkill('s1', 'r1')).error).toMatch(/can't be deleted/)
    expect(s.upserts).toHaveLength(0)
    expect(s.deletes).toHaveLength(0)
  })

  it('does nothing and reports no error if the skill is already gone', async () => {
    const s = setup({ skill: null })
    expect(await deleteSkill('s1')).toEqual({ error: null })
    expect(s.deletes).toHaveLength(0)
  })

  it('passes a database failure on to the caller', async () => {
    setup({ deleteError: { message: 'db down' } })
    expect(await deleteSkill('s1')).toEqual({ error: 'db down' })
  })

  it('rejects missing ids', async () => {
    const s = setup()
    expect((await deleteSkill('')).error).toBe('Missing skill.')
    expect((await deleteSkill('s1', '')).error).toBe('Missing replacement skill.')
    expect(s.deletes).toHaveLength(0)
  })
})

describe('deleteSkill: using another skill instead', () => {
  it('tags every assignment with the replacement first, then deletes, so no assignment is left untagged', async () => {
    const s = setup({ taggedAssignmentIds: ['a1', 'a2'] })
    expect(await deleteSkill('s1', 'r1')).toEqual({ error: null })
    expect(s.upserts).toEqual([{
      rows: [{ assignment_id: 'a1', skill_id: 'r1' }, { assignment_id: 'a2', skill_id: 'r1' }],
      // An assignment that already has the replacement keeps a single tag.
      options: { onConflict: 'assignment_id,skill_id', ignoreDuplicates: true },
    }])
    expect(s.events).toEqual(['upsert', 'delete'])
  })

  it('does not write any tags when the skill is not tagged anywhere', async () => {
    const s = setup({ taggedAssignmentIds: [] })
    expect(await deleteSkill('s1', 'r1')).toEqual({ error: null })
    expect(s.upserts).toHaveLength(0)
    expect(s.deletes).toHaveLength(1)
  })

  it('refuses to use the same skill as its own replacement', async () => {
    const s = setup({ taggedAssignmentIds: ['a1'] })
    expect((await deleteSkill('s1', 's1')).error).toBe('Choose a different skill to use instead.')
    expect(s.events).toEqual([])
  })

  it('refuses when the replacement no longer exists, and deletes nothing', async () => {
    const s = setup({ replacement: null, taggedAssignmentIds: ['a1'] })
    expect((await deleteSkill('s1', 'r1')).error).toMatch(/no longer exists/)
    expect(s.upserts).toHaveLength(0)
    expect(s.deletes).toHaveLength(0)
  })

  it('does not delete the skill if moving the tags fails', async () => {
    const s = setup({ taggedAssignmentIds: ['a1'], upsertError: { message: 'tag write failed' } })
    expect(await deleteSkill('s1', 'r1')).toEqual({ error: 'tag write failed' })
    expect(s.deletes).toHaveLength(0)
  })
})

describe('getSkillUsage', () => {
  it('is for admins, instructors and staff only', async () => {
    setup({ role: 'student' })
    expect((await getSkillUsage('s1')).error).toMatch(/Only instructors, staff, or admins/)
    setup({ user: null })
    expect((await getSkillUsage('s1')).error).toMatch(/Not authenticated/)
  })

  it('reports an unrated, untagged skill as free to delete', async () => {
    setup()
    expect(await getSkillUsage('s1')).toEqual({
      error: null,
      usage: { ratingCount: 0, studentCount: 0, inUse: false, assignments: [], trashedAssignments: 0 },
    })
  })

  it('counts ratings and students, and marks a rated skill as in use', async () => {
    setup({ counts: { ratings: 12, skill_progress: 4 } })
    const { usage } = await getSkillUsage('s1')
    expect(usage).toMatchObject({ ratingCount: 12, studentCount: 4, inUse: true })
  })

  it('lists the assignments it is tagged on, sorted, with their course, and counts trashed ones separately', async () => {
    setup({
      taggedAssignmentIds: ['a1', 'a2', 'a3'],
      assignments: [
        { id: 'a2', title: 'Zebra project', deleted_at: null, module_day_id: 'd1' },
        { id: 'a1', title: 'Apple project', deleted_at: null, module_day_id: 'd1' },
        { id: 'a3', title: 'Old one', deleted_at: '2026-01-01', module_day_id: 'd1' },
      ],
    })
    const { usage } = await getSkillUsage('s1')
    expect(usage?.assignments).toEqual([
      { id: 'a1', title: 'Apple project', courseName: 'Intro to Programming (May 2026)' },
      { id: 'a2', title: 'Zebra project', courseName: 'Intro to Programming (May 2026)' },
    ])
    expect(usage?.trashedAssignments).toBe(1)
    expect(usage?.inUse).toBe(false) // tags alone do not make a skill "in use": they can be removed or moved
  })
})
