'use server'

import { createServerSupabaseClient, createServiceSupabaseClient } from '@/lib/supabase/server'
import { normalizeSkillName } from '@/lib/skill-normalize'

export interface ConfidenceSkill {
  id: string
  name: string
}

async function requireConfidenceSkillAccess() {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' as const, supabase: null }

  const { data: profile } = await supabase
    .from('users')
    .select('role')
    .eq('id', user.id)
    .single()

  if (!profile?.role || !['admin', 'instructor', 'staff'].includes(profile.role)) {
    return { error: 'Only instructors, staff, or admins can manage confidence skills.' as const, supabase: null }
  }

  return { error: null, supabase }
}

export async function listSkills(): Promise<{ error: string | null; skills: ConfidenceSkill[] }> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from('confidence_tracker_skills')
    .select('id, name')
    .order('name')
  if (error) return { error: error.message, skills: [] }
  return { error: null, skills: data ?? [] }
}

export async function listAssignmentSkills(assignmentId: string): Promise<{ error: string | null; skills: ConfidenceSkill[] }> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from('confidence_tracker_assignment_skills')
    .select('confidence_tracker_skills (id, name)')
    .eq('assignment_id', assignmentId)
  if (error) return { error: error.message, skills: [] }
  // Without generated Supabase Database types, the client can't statically know
  // this embedded relation is many-to-one — handle both possible shapes at runtime.
  type EmbeddedRow = { confidence_tracker_skills: ConfidenceSkill | ConfidenceSkill[] | null }
  const skills = ((data ?? []) as unknown as EmbeddedRow[])
    .map(row => Array.isArray(row.confidence_tracker_skills) ? row.confidence_tracker_skills[0] : row.confidence_tracker_skills)
    .filter((s): s is ConfidenceSkill => s != null)
  return { error: null, skills }
}

export async function createSkill(name: string): Promise<{ error: string | null; skill: ConfidenceSkill | null }> {
  const trimmed = name.trim()
  if (!trimmed) return { error: 'Skill name cannot be empty.', skill: null }

  const { error: accessError, supabase } = await requireConfidenceSkillAccess()
  if (accessError || !supabase) return { error: accessError, skill: null }

  const normalized = normalizeSkillName(trimmed)
  if (!normalized) return { error: 'Skill name cannot be empty.', skill: null }

  const { data: existing } = await supabase
    .from('confidence_tracker_skills')
    .select('id, name')
    .eq('normalized_name', normalized)
    .maybeSingle()
  if (existing) return { error: null, skill: existing }

  const { data, error } = await supabase
    .from('confidence_tracker_skills')
    .insert({ name: trimmed, normalized_name: normalized })
    .select('id, name')
    .single()

  // Race: another instructor created the same normalized skill between our
  // check and insert — the UNIQUE constraint rejects it, so fetch theirs instead.
  if (error?.code === '23505') {
    const { data: raceWinner } = await supabase
      .from('confidence_tracker_skills')
      .select('id, name')
      .eq('normalized_name', normalized)
      .single()
    if (raceWinner) return { error: null, skill: raceWinner }
  }
  if (error) return { error: error.message, skill: null }
  return { error: null, skill: data }
}

export async function renameSkill(skillId: string, newName: string): Promise<{ error: string | null }> {
  const trimmed = newName.trim()
  if (!trimmed) return { error: 'Skill name cannot be empty.' }

  const { error: accessError, supabase } = await requireConfidenceSkillAccess()
  if (accessError || !supabase) return { error: accessError }

  const normalized = normalizeSkillName(trimmed)
  if (!normalized) return { error: 'Skill name cannot be empty.' }

  const { error } = await supabase
    .from('confidence_tracker_skills')
    .update({ name: trimmed, normalized_name: normalized })
    .eq('id', skillId)
  if (error?.code === '23505') return { error: 'Another skill already has this name.' }
  if (error) return { error: error.message }
  return { error: null }
}

export async function setAssignmentSkills(assignmentId: string, skillIds: string[]): Promise<{ error: string | null }> {
  const { error: accessError, supabase } = await requireConfidenceSkillAccess()
  if (accessError || !supabase) return { error: accessError }

  const { data: current, error: fetchError } = await supabase
    .from('confidence_tracker_assignment_skills')
    .select('skill_id')
    .eq('assignment_id', assignmentId)
  if (fetchError) return { error: fetchError.message }

  const currentIds = new Set((current ?? []).map(r => r.skill_id))
  const nextIds = new Set(skillIds)

  const toAdd = skillIds.filter(id => !currentIds.has(id))
  const toRemove = [...currentIds].filter(id => !nextIds.has(id))

  if (toRemove.length > 0) {
    const { error } = await supabase
      .from('confidence_tracker_assignment_skills')
      .delete()
      .eq('assignment_id', assignmentId)
      .in('skill_id', toRemove)
    if (error) return { error: error.message }
  }

  if (toAdd.length > 0) {
    const { error } = await supabase
      .from('confidence_tracker_assignment_skills')
      .insert(toAdd.map(skill_id => ({ assignment_id: assignmentId, skill_id })))
    if (error) return { error: error.message }
  }

  return { error: null }
}

// ─── Deleting a skill ──────────────────────────────────────────────────────────────────────
// Every table that references a skill (ratings, progress, goal history, events, goal outcomes, assignment
// tags) is ON DELETE CASCADE, so a plain delete of a skill students have rated would silently erase their
// ratings, goals and answers. A skill can therefore only be deleted while nothing but assignment tags point
// at it; tags are removed with it, or moved to another skill first.

export interface SkillUsageAssignment {
  id: string
  title: string
  courseName: string | null
}

export interface SkillUsage {
  ratingCount: number
  // Students who have rated the skill (one progress row each).
  studentCount: number
  // True when anything other than assignment tags is saved for the skill: ratings, goals, history or answers.
  inUse: boolean
  // Non-trashed assignments the skill is tagged on.
  assignments: SkillUsageAssignment[]
  trashedAssignments: number
}

type ServiceClient = ReturnType<typeof createServiceSupabaseClient>

const USAGE_TABLES = [
  'confidence_tracker_ratings',
  'confidence_tracker_skill_progress',
  'confidence_tracker_goal_history',
  'confidence_tracker_skill_events',
  'confidence_tracker_goal_outcomes',
] as const

async function loadSkillUsage(service: ServiceClient, skillId: string): Promise<{ error: string | null; usage: SkillUsage | null }> {
  const counts: Record<string, number> = {}
  for (const table of USAGE_TABLES) {
    const { count, error } = await service.from(table).select('id', { count: 'exact', head: true }).eq('skill_id', skillId)
    if (error) return { error: error.message, usage: null }
    counts[table] = count ?? 0
  }

  const { data: tags, error: tagError } = await service
    .from('confidence_tracker_assignment_skills')
    .select('assignment_id')
    .eq('skill_id', skillId)
  if (tagError) return { error: tagError.message, usage: null }

  const assignmentIds = (tags ?? []).map(t => t.assignment_id as string)
  let assignments: SkillUsageAssignment[] = []
  let trashed = 0
  if (assignmentIds.length > 0) {
    const { data: rows, error } = await service
      .from('assignments')
      .select('id, title, deleted_at, module_day_id')
      .in('id', assignmentIds)
    if (error) return { error: error.message, usage: null }
    const live = (rows ?? []).filter(a => !a.deleted_at)
    trashed = (rows ?? []).length - live.length

    // title -> day -> module -> course, so the list can say where each assignment lives.
    const dayIds = [...new Set(live.map(a => a.module_day_id).filter(Boolean) as string[])]
    const courseByDay = new Map<string, string>()
    if (dayIds.length > 0) {
      const { data: days } = await service.from('module_days').select('id, module_id').in('id', dayIds)
      const moduleIds = [...new Set((days ?? []).map(d => d.module_id as string))]
      const { data: modules } = moduleIds.length > 0 ? await service.from('modules').select('id, course_id').in('id', moduleIds) : { data: [] }
      const courseIds = [...new Set((modules ?? []).map(m => m.course_id as string))]
      const { data: courses } = courseIds.length > 0 ? await service.from('courses').select('id, name').in('id', courseIds) : { data: [] }
      const courseName = new Map((courses ?? []).map(c => [c.id as string, c.name as string]))
      const moduleCourse = new Map((modules ?? []).map(m => [m.id as string, m.course_id as string]))
      for (const d of days ?? []) {
        const name = courseName.get(moduleCourse.get(d.module_id as string) ?? '')
        if (name) courseByDay.set(d.id as string, name)
      }
    }
    assignments = live
      .map(a => ({ id: a.id as string, title: (a.title as string) || 'Untitled assignment', courseName: courseByDay.get(a.module_day_id as string) ?? null }))
      .sort((a, b) => a.title.localeCompare(b.title))
  }

  const total = Object.values(counts).reduce((sum, n) => sum + n, 0)
  return {
    error: null,
    usage: {
      ratingCount: counts.confidence_tracker_ratings,
      studentCount: counts.confidence_tracker_skill_progress,
      inUse: total > 0,
      assignments,
      trashedAssignments: trashed,
    },
  }
}

// What deleting a skill would touch, for the confirmation: who has rated it, and where it is tagged.
export async function getSkillUsage(skillId: string): Promise<{ error: string | null; usage: SkillUsage | null }> {
  if (typeof skillId !== 'string' || !skillId) return { error: 'Missing skill.', usage: null }
  const { error: accessError, supabase } = await requireConfidenceSkillAccess()
  if (accessError || !supabase) return { error: accessError, usage: null }
  return loadSkillUsage(createServiceSupabaseClient(), skillId)
}

function usageBlockedMessage(name: string, usage: SkillUsage): string {
  if (usage.studentCount > 0) {
    const n = usage.studentCount
    return `${n} student${n === 1 ? ' has' : 's have'} rated "${name}", so it can't be deleted. Deleting it would erase their ratings and goals.`
  }
  return `Ratings, goals or answers are saved for "${name}", so it can't be deleted.`
}

// Deletes a skill that no student has rated. Its assignment tags go with it, unless `replacementSkillId` is
// given, in which case every assignment tagged with it is tagged with the replacement first.
// The usage is checked again here, not trusted from the confirmation, because the delete cascades.
export async function deleteSkill(skillId: string, replacementSkillId?: string | null): Promise<{ error: string | null }> {
  if (typeof skillId !== 'string' || !skillId) return { error: 'Missing skill.' }
  if (replacementSkillId != null && (typeof replacementSkillId !== 'string' || !replacementSkillId)) return { error: 'Missing replacement skill.' }
  if (replacementSkillId && replacementSkillId === skillId) return { error: 'Choose a different skill to use instead.' }

  const { error: accessError, supabase } = await requireConfidenceSkillAccess()
  if (accessError || !supabase) return { error: accessError }

  // The skills table has no delete policy, so this runs with the service client, after the role check above.
  const service = createServiceSupabaseClient()

  const { data: skill, error: skillError } = await service.from('confidence_tracker_skills').select('id, name').eq('id', skillId).maybeSingle()
  if (skillError) return { error: skillError.message }
  if (!skill) return { error: null } // already gone

  const { error: usageError, usage } = await loadSkillUsage(service, skillId)
  if (usageError || !usage) return { error: usageError ?? "We couldn't check where this skill is used." }
  if (usage.inUse) return { error: usageBlockedMessage(skill.name as string, usage) }

  if (replacementSkillId) {
    const { data: replacement } = await service.from('confidence_tracker_skills').select('id').eq('id', replacementSkillId).maybeSingle()
    if (!replacement) return { error: "The skill you chose to use instead no longer exists." }

    const { data: tags, error: tagError } = await service.from('confidence_tracker_assignment_skills').select('assignment_id').eq('skill_id', skillId)
    if (tagError) return { error: tagError.message }
    if ((tags ?? []).length > 0) {
      // An assignment that already has the replacement keeps one tag, not two.
      const { error } = await service
        .from('confidence_tracker_assignment_skills')
        .upsert((tags ?? []).map(t => ({ assignment_id: t.assignment_id, skill_id: replacementSkillId })), { onConflict: 'assignment_id,skill_id', ignoreDuplicates: true })
      if (error) return { error: error.message }
    }
  }

  const { error } = await service.from('confidence_tracker_skills').delete().eq('id', skillId)
  if (error) return { error: error.message }
  return { error: null }
}
