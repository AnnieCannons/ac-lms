'use server'

// Staff-only and silent: students must never see their matches or be notified
// about them. Don't add notifications, Slack/email, or any student-facing read.

import { createServerSupabaseClient, createServiceSupabaseClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { isPlacementTerm } from '@/lib/sales-pipeline'
import {
  applyStepChange, MATCH_STEPS, MATCH_NOTES_MAX_LENGTH,
  type ApprenticeshipMatch, type MatchingCompany, type MatchingStudent, type MatchStep, type TermRef,
} from '@/lib/apprenticeship-matching'

const PAGE_PATH = '/instructor/partnerships/matching'

async function requireStaffOrAdmin() {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' as const, supabase: null, user: null }

  const { data: profile } = await supabase
    .from('users')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'staff' && profile?.role !== 'admin') {
    return { error: 'Not authorized' as const, supabase: null, user: null }
  }

  return { error: null, supabase, user }
}

function isTermRef(t: unknown): t is TermRef {
  if (!t || typeof t !== 'object') return false
  const { term, year } = t as Record<string, unknown>
  return isPlacementTerm(term) && Number.isInteger(year) && (year as number) >= 2000 && (year as number) <= 2100
}

interface MatchRow {
  id: string
  partner_id: string
  student_id: string
  term: string
  year: number
  shared: boolean
  interviewed: boolean
  placed: boolean
  notes: string | null
  student: { name: string | null; email: string } | { name: string | null; email: string }[] | null
}

const MATCH_SELECT = 'id, partner_id, student_id, term, year, shared, interviewed, placed, notes, student:users!apprenticeship_matches_student_id_fkey (name, email)'

function toMatch(row: MatchRow): ApprenticeshipMatch {
  const student = Array.isArray(row.student) ? row.student[0] : row.student
  return {
    id: row.id,
    partnerId: row.partner_id,
    studentId: row.student_id,
    studentName: student?.name || student?.email || 'Unknown student',
    studentEmail: student?.email ?? '',
    term: row.term as TermRef['term'],
    year: row.year,
    shared: row.shared,
    interviewed: row.interviewed,
    placed: row.placed,
    notes: row.notes,
  }
}

export async function getApprenticeshipMatchingData(selected: TermRef): Promise<{
  error: string | null
  companies: MatchingCompany[]
  matches: ApprenticeshipMatch[]
  students: MatchingStudent[]
  knownTerms: TermRef[]
}> {
  const empty = { companies: [], matches: [], students: [], knownTerms: [] }
  const { error } = await requireStaffOrAdmin()
  if (error) return { error, ...empty }
  if (!isTermRef(selected)) return { error: 'Invalid term', ...empty }

  // Service client: match rows embed other users' names, and the picker lists every student.
  const admin = createServiceSupabaseClient()

  const [placementsResult, matchesResult, studentsResult, allPlacementTerms, allMatchTerms] = await Promise.all([
    admin
      .from('partner_apprentice_placements')
      .select('partner_id, count, partner:partners (name)')
      .eq('term', selected.term)
      .eq('year', selected.year),
    admin
      .from('apprenticeship_matches')
      .select(MATCH_SELECT)
      .eq('term', selected.term)
      .eq('year', selected.year)
      .order('created_at'),
    admin
      .from('users')
      .select('id, name, email')
      .eq('role', 'student')
      .order('name'),
    admin.from('partner_apprentice_placements').select('term, year'),
    admin.from('apprenticeship_matches').select('term, year'),
  ])

  const failed = placementsResult.error ?? matchesResult.error ?? studentsResult.error
    ?? allPlacementTerms.error ?? allMatchTerms.error
  if (failed) return { error: failed.message, ...empty }

  const matches = ((matchesResult.data ?? []) as unknown as MatchRow[]).map(toMatch)

  const companies = new Map<string, MatchingCompany>()
  for (const row of (placementsResult.data ?? []) as unknown as {
    partner_id: string; count: number; partner: { name: string } | { name: string }[] | null
  }[]) {
    const partner = Array.isArray(row.partner) ? row.partner[0] : row.partner
    companies.set(row.partner_id, { partnerId: row.partner_id, partnerName: partner?.name ?? 'Unknown company', seats: row.count })
  }

  // Companies that hold matches but are no longer confirmed for this term still show, so no match is hidden.
  const orphanIds = [...new Set(matches.map(m => m.partnerId))].filter(id => !companies.has(id))
  if (orphanIds.length > 0) {
    const { data } = await admin.from('partners').select('id, name').in('id', orphanIds)
    for (const p of data ?? []) companies.set(p.id, { partnerId: p.id, partnerName: p.name, seats: null })
  }

  const knownTerms = [...(allPlacementTerms.data ?? []), ...(allMatchTerms.data ?? [])]
    .filter((t): t is TermRef => isTermRef(t))

  return {
    error: null,
    companies: [...companies.values()].sort((a, b) => a.partnerName.localeCompare(b.partnerName)),
    matches,
    students: (studentsResult.data ?? []).map(s => ({ id: s.id, name: s.name || s.email, email: s.email })),
    knownTerms,
  }
}

export async function addApprenticeshipMatch(input: TermRef & { partnerId: string; studentId: string }): Promise<{
  error: string | null
  match: ApprenticeshipMatch | null
}> {
  const { error, user } = await requireStaffOrAdmin()
  if (error || !user) return { error, match: null }
  if (!isTermRef(input) || typeof input.partnerId !== 'string' || typeof input.studentId !== 'string') {
    return { error: 'Invalid match', match: null }
  }

  const admin = createServiceSupabaseClient()

  const { data: student } = await admin.from('users').select('role').eq('id', input.studentId).single()
  if (student?.role !== 'student') return { error: 'Only students can be tagged', match: null }

  const { data, error: dbError } = await admin
    .from('apprenticeship_matches')
    .insert({
      partner_id: input.partnerId,
      student_id: input.studentId,
      term: input.term,
      year: input.year,
      created_by: user.id,
    })
    .select(MATCH_SELECT)
    .single()

  if (dbError) {
    if (dbError.code === '23505') return { error: 'That student is already tagged with this company for this term', match: null }
    return { error: dbError.message, match: null }
  }
  revalidatePath(PAGE_PATH)
  return { error: null, match: toMatch(data as unknown as MatchRow) }
}

/** Ticks or unticks one step; earlier steps are ticked / later steps unticked to keep them in order. */
export async function setApprenticeshipMatchStep(id: string, step: MatchStep, value: boolean): Promise<{
  error: string | null
  match: ApprenticeshipMatch | null
}> {
  const { error } = await requireStaffOrAdmin()
  if (error) return { error, match: null }
  if (!(MATCH_STEPS as readonly string[]).includes(step) || typeof value !== 'boolean') {
    return { error: 'Invalid step', match: null }
  }

  const admin = createServiceSupabaseClient()
  const { data: current, error: readError } = await admin
    .from('apprenticeship_matches')
    .select('shared, interviewed, placed')
    .eq('id', id)
    .single()
  if (readError || !current) return { error: readError?.message ?? 'Match not found', match: null }

  const next = applyStepChange(current, step, value)
  const { data, error: dbError } = await admin
    .from('apprenticeship_matches')
    .update({ ...next, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(MATCH_SELECT)
    .single()

  if (dbError) return { error: dbError.message, match: null }
  revalidatePath(PAGE_PATH)
  return { error: null, match: toMatch(data as unknown as MatchRow) }
}

export async function updateApprenticeshipMatchNotes(id: string, notes: string): Promise<{ error: string | null }> {
  const { error } = await requireStaffOrAdmin()
  if (error) return { error }
  if (typeof notes !== 'string') return { error: 'Invalid notes' }
  const trimmed = notes.trim()
  if (trimmed.length > MATCH_NOTES_MAX_LENGTH) return { error: `Notes can be at most ${MATCH_NOTES_MAX_LENGTH} characters` }

  const admin = createServiceSupabaseClient()
  const { error: dbError } = await admin
    .from('apprenticeship_matches')
    .update({ notes: trimmed || null, updated_at: new Date().toISOString() })
    .eq('id', id)

  if (dbError) return { error: dbError.message }
  revalidatePath(PAGE_PATH)
  return { error: null }
}

export async function deleteApprenticeshipMatch(id: string): Promise<{ error: string | null }> {
  const { error } = await requireStaffOrAdmin()
  if (error) return { error }

  const admin = createServiceSupabaseClient()
  const { error: dbError } = await admin.from('apprenticeship_matches').delete().eq('id', id)

  if (dbError) return { error: dbError.message }
  revalidatePath(PAGE_PATH)
  return { error: null }
}
