/**
 * Clean up the Confidence Tracker v2 test data: the `ZZ` demo skills, the coworker-testing
 * assignment, and the test student's submissions on assignments tagged with a `ZZ` skill.
 *
 * READ-ONLY BY DEFAULT. Without --execute it only prints exactly what it would remove and
 * changes nothing. Review the report first.
 *
 * Usage:
 *   source .env.local && npx ts-node --esm scripts/cleanup-confidence-test-data.ts            # report only
 *   source .env.local && npx ts-node --esm scripts/cleanup-confidence-test-data.ts --execute  # really delete
 *
 * Options:
 *   --student="zHaniyaStudent"          the test student's name (exact match on users.name)
 *   --skill-pattern="ZZ %"              ilike pattern for the test skills (every match must start with "ZZ")
 *   --assignment-title="ZZ Test Assignment"   the coworker-testing assignment (soft-deleted, like "Move to trash")
 *   --backup-dir=<dir>                  where the JSON backup of everything removed is written (default: OS temp dir)
 *   --max-rows=300                      refuse to --execute if any group of rows is larger than this
 *   --include-test-student-ratings      ALSO remove the test student's own ratings, progress and goal rows on skills that
 *                                       are NOT ZZ skills (for example a real skill like Notion). Off by default; the
 *                                       report always lists these rows so you can see what it would remove. It never
 *                                       touches any other student's rows.
 *
 * What --execute removes, in this order (the backup file is written first; step 2b only with --include-test-student-ratings):
 *   1. The test student's checklist ticks, submission history and submissions on assignments that carry a
 *      ZZ tag, and on the test assignment, plus any comments, checklist responses and grade history that hang
 *      off those submissions (removed first, so no database link can block the delete).
 *   2. Bell notifications of type confidence_goal_what_helped that mention a ZZ skill.
 *   2b. (optional) The test student's own ratings, progress and goal rows on non-ZZ skills.
 *   3. The ZZ skills. The database cascades this to their ratings, progress, goal history, skill events,
 *      goal outcomes and assignment tags (so real assignments simply lose their ZZ tags).
 *   4. The test assignment is moved to the trash (deleted_at), the same as the app's own delete.
 *
 * Safety: it refuses to run if the test student is not exactly one student account, if any matched skill
 * does not start with "ZZ", if any other student has submitted the test assignment, or if a group is
 * larger than --max-rows. It does not touch real students' own submissions, and it does not delete uploaded
 * files from storage (file submissions are listed so they can be removed by hand).
 * It is safe to run again: a second run finds nothing left.
 */

import { config } from 'dotenv'
import { resolve, join } from 'path'
import { writeFileSync } from 'fs'
import { tmpdir } from 'os'
config({ path: resolve(process.cwd(), '.env.local') })

import { createClient } from '@supabase/supabase-js'

type Row = Record<string, unknown>

const argv = process.argv.slice(2)
const flag = (name: string) => argv.includes(`--${name}`)
const opt = (name: string, fallback: string) => {
  const hit = argv.find(a => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3).replace(/^["']|["']$/g, '') : fallback
}

const EXECUTE = flag('execute')
const STUDENT_NAME = opt('student', 'zHaniyaStudent')
const SKILL_PATTERN = opt('skill-pattern', 'ZZ %')
const ASSIGNMENT_TITLE = opt('assignment-title', 'ZZ Test Assignment')
const BACKUP_DIR = opt('backup-dir', tmpdir())
const MAX_ROWS = Number(opt('max-rows', '300'))
const INCLUDE_TEST_STUDENT_RATINGS = flag('include-test-student-ratings')

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (run: source .env.local).')
  process.exit(1)
}
const sb = createClient(url, key)

function fail(message: string): never {
  console.error(`\nSTOPPED: ${message}`)
  process.exit(1)
}

async function q(label: string, p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const { data, error } = await p
  if (error) fail(`${label}: ${error.message}`)
  return (data as Row[] | null) ?? []
}

const chunks = <T,>(a: T[], n = 100): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

// Every row of a table where `col` is in `ids`, paged so nothing is cut off at 1000.
async function rowsIn(table: string, select: string, col: string, ids: string[]): Promise<Row[]> {
  const out: Row[] = []
  for (const part of chunks(ids)) {
    for (let from = 0; ; from += 1000) {
      const page = await q(`${table}`, sb.from(table).select(select).in(col, part).order('id').range(from, from + 999))
      out.push(...page)
      if (page.length < 1000) break
    }
  }
  return out
}

const preview = (s: unknown, n = 70) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n)
const host = (() => { try { return new URL(url).host } catch { return url } })()

async function main() {
  console.log(`Confidence Tracker v2 test-data cleanup — ${EXECUTE ? 'EXECUTE (will delete)' : 'REPORT ONLY (nothing is changed)'}`)
  console.log(`Database: ${host}\n`)

  // 1. The test student
  const students = await q('users', sb.from('users').select('id,name,role').eq('name', STUDENT_NAME))
  if (students.length !== 1) fail(`expected exactly one user named "${STUDENT_NAME}", found ${students.length}.`)
  const student = students[0] as { id: string; name: string; role: string }
  if (student.role !== 'student') fail(`"${STUDENT_NAME}" has role "${student.role}", not student.`)
  console.log(`Test student: ${student.name} (${student.id})`)

  // 2. The ZZ skills
  const skills = await q('confidence_tracker_skills', sb.from('confidence_tracker_skills').select('id,name').ilike('name', SKILL_PATTERN).order('name')) as { id: string; name: string }[]
  const notZZ = skills.filter(s => !/^zz\b/i.test(s.name))
  if (notZZ.length) fail(`these matched the skill pattern but do not start with "ZZ": ${notZZ.map(s => s.name).join(', ')}`)
  const skillIds = skills.map(s => s.id)
  console.log(`\nZZ skills: ${skills.length}`)
  for (const s of skills) console.log(`  - ${s.name}`)

  // 3. Assignments that carry a ZZ tag (read BEFORE deleting skills: the tags cascade away)
  const tags = skillIds.length ? await rowsIn('confidence_tracker_assignment_skills', 'id,assignment_id,skill_id', 'skill_id', skillIds) : []
  const taggedIds = [...new Set(tags.map(t => String(t.assignment_id)))]
  const tagged = taggedIds.length ? await rowsIn('assignments', 'id,title,deleted_at', 'id', taggedIds) : []

  // 4. The coworker-testing assignment
  const testAssignments = await q('assignments', sb.from('assignments').select('id,title,published,deleted_at').eq('title', ASSIGNMENT_TITLE).is('deleted_at', null)) as { id: string; title: string; published: boolean }[]
  const testIds = testAssignments.map(a => a.id)
  console.log(`\nTest assignment "${ASSIGNMENT_TITLE}" (still active): ${testAssignments.length}`)
  for (const a of testAssignments) console.log(`  - ${a.id} (published: ${a.published}) -> will be moved to the trash`)

  const taggedReal = tagged.filter(a => !testIds.includes(String(a.id)))
  console.log(`\nOther assignments carrying a ZZ tag: ${taggedReal.length} (they stay; they only lose the ZZ tags)`)
  for (const a of taggedReal) console.log(`  - ${a.title}${a.deleted_at ? ' (in trash)' : ''}`)

  // Anyone else who submitted the test assignment? That is not test data: stop and look.
  if (testIds.length) {
    const others = (await rowsIn('submissions', 'id,student_id', 'assignment_id', testIds)).filter(r => r.student_id !== student.id)
    if (others.length) fail(`${others.length} submission(s) on "${ASSIGNMENT_TITLE}" are from students other than the test student. Review them before removing the assignment.`)
  }

  // 5. The test student's own rows on those assignments
  const scopeIds = [...new Set([...taggedIds, ...testIds])]
  const mine = (rows: Row[]) => rows.filter(r => r.student_id === student.id)
  const submissions = scopeIds.length ? mine(await rowsIn('submissions', 'id,student_id,assignment_id,status,submission_type,content,submitted_at', 'assignment_id', scopeIds)) : []
  const history = scopeIds.length ? mine(await rowsIn('submission_history', 'id,student_id,assignment_id,submission_type,content,submitted_at', 'assignment_id', scopeIds)) : []
  const checklistItems = scopeIds.length ? await rowsIn('checklist_items', 'id,assignment_id', 'assignment_id', scopeIds) : []
  const ticks = checklistItems.length ? mine(await rowsIn('student_checklist_progress', 'id,student_id,checklist_item_id,checked', 'checklist_item_id', checklistItems.map(c => String(c.id)))) : []

  // Things attached to those submissions (comments, graded checklist, grade history)
  const subIds = submissions.map(s => String(s.id))
  const comments = subIds.length ? await rowsIn('submission_comments', 'id,submission_id,author_id,content', 'submission_id', subIds) : []
  const responses = subIds.length ? await rowsIn('checklist_responses', 'id,submission_id', 'submission_id', subIds) : []
  const gradeHist = subIds.length ? await rowsIn('grade_history', 'id,submission_id', 'submission_id', subIds) : []

  console.log(`\nTest student's rows on those assignments (these are removed):`)
  console.log(`  submissions: ${submissions.length} | submission history entries: ${history.length} | checklist ticks: ${ticks.length}`)
  console.log(`  attached to those submissions: comments ${comments.length}, graded checklist responses ${responses.length}, grade history ${gradeHist.length}`)
  const title = Object.fromEntries([...tagged, ...testAssignments].map(a => [String(a.id), String(a.title)]))
  for (const s of submissions) console.log(`  - [${s.status}] ${title[String(s.assignment_id)] ?? s.assignment_id}: ${s.submission_type} "${preview(s.content)}"`)
  const files = [...submissions, ...history].filter(r => r.submission_type === 'file')
  if (files.length) {
    console.log(`\n  NOTE: ${files.length} file submission(s). Uploaded files are NOT deleted from storage by this script:`)
    for (const f of files) console.log(`    ${preview(f.content, 120)}`)
  }

  // 6. What the skill delete cascades to (counted, not listed by name)
  const ratings = skillIds.length ? await rowsIn('confidence_tracker_ratings', '*', 'skill_id', skillIds) : []
  const progress = skillIds.length ? await rowsIn('confidence_tracker_skill_progress', '*', 'skill_id', skillIds) : []
  const goalHistory = skillIds.length ? await rowsIn('confidence_tracker_goal_history', '*', 'skill_id', skillIds) : []
  const events = skillIds.length ? await rowsIn('confidence_tracker_skill_events', '*', 'skill_id', skillIds) : []
  const outcomes = skillIds.length ? await rowsIn('confidence_tracker_goal_outcomes', '*', 'skill_id', skillIds) : []
  const studentsTouched = new Set([...ratings, ...progress, ...goalHistory, ...outcomes].map(r => String(r.student_id)))
  console.log(`\nRemoved with the ZZ skills (database cascade): ratings ${ratings.length}, progress ${progress.length}, goal history ${goalHistory.length}, skill events ${events.length}, goal outcomes ${outcomes.length}, assignment tags ${tags.length}`)
  console.log(`  across ${studentsTouched.size} student account(s) (names not shown)`)

  // 6b. The test student's own rows on skills that are NOT ZZ skills (kept unless the option is passed)
  const zzSet = new Set(skillIds)
  const ownRows = async (table: string): Promise<Row[]> => {
    const out: Row[] = []
    for (let from = 0; ; from += 1000) {
      const page = await q(table, sb.from(table).select('*').eq('student_id', student.id).order('id').range(from, from + 999))
      out.push(...page)
      if (page.length < 1000) break
    }
    return out.filter(r => !zzSet.has(String(r.skill_id)))
  }
  const ownRatings = await ownRows('confidence_tracker_ratings')
  const ownProgress = await ownRows('confidence_tracker_skill_progress')
  const ownGoalHistory = await ownRows('confidence_tracker_goal_history')
  const ownEvents = await ownRows('confidence_tracker_skill_events')
  const ownOutcomes = await ownRows('confidence_tracker_goal_outcomes')
  const ownCount = ownRatings.length + ownProgress.length + ownGoalHistory.length + ownEvents.length + ownOutcomes.length
  const ownSkillIds = [...new Set([...ownRatings, ...ownProgress, ...ownGoalHistory, ...ownEvents, ...ownOutcomes].map(r => String(r.skill_id)))]
  const ownSkillNames = ownSkillIds.length ? (await rowsIn('confidence_tracker_skills', 'id,name', 'id', ownSkillIds)).map(r => String(r.name)).sort() : []
  console.log(`\nTest student's own rows on NON-ZZ skills: ratings ${ownRatings.length}, progress ${ownProgress.length}, goal history ${ownGoalHistory.length}, skill events ${ownEvents.length}, goal outcomes ${ownOutcomes.length}${ownSkillNames.length ? ` (skills: ${ownSkillNames.join(', ')})` : ''}`)
  if (ownCount) console.log(INCLUDE_TEST_STUDENT_RATINGS ? '  --include-test-student-ratings is ON: these will be removed.' : '  These are KEPT. Add --include-test-student-ratings to remove them too.')

  // 7. Bell reminders about ZZ skills
  const notes = await q('notifications', sb.from('notifications').select('id,user_id,type,message').eq('type', 'confidence_goal_what_helped').ilike('message', '%ZZ %'))
  console.log(`\nBell reminders that mention a ZZ skill: ${notes.length} (for ${new Set(notes.map(n => String(n.user_id))).size} account(s))`)

  // Sanity guard
  const groups: Record<string, number> = { ownRatings: INCLUDE_TEST_STUDENT_RATINGS ? ownRatings.length : 0, comments: comments.length, responses: responses.length, gradeHist: gradeHist.length, submissions: submissions.length, history: history.length, ticks: ticks.length, notifications: notes.length, ratings: ratings.length, progress: progress.length, goalHistory: goalHistory.length, outcomes: outcomes.length, skills: skills.length }
  const big = Object.entries(groups).filter(([, n]) => n > MAX_ROWS)
  if (big.length) {
    const msg = `these groups are larger than --max-rows=${MAX_ROWS}: ${big.map(([k, n]) => `${k}=${n}`).join(', ')}`
    if (EXECUTE) fail(`${msg}. Check the report, then raise --max-rows if it is right.`)
    console.log(`\nWARNING: ${msg}. --execute would refuse to run until you raise --max-rows.`)
  }

  const nothing = !skills.length && !testAssignments.length && !submissions.length && !history.length && !ticks.length && !notes.length && !(INCLUDE_TEST_STUDENT_RATINGS && ownCount)
  if (nothing) { console.log('\nNothing to clean up.'); return }

  if (!EXECUTE) {
    console.log('\nREPORT ONLY: nothing was changed. To delete everything above, run again with --execute.')
    return
  }

  // Backup first
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = join(BACKUP_DIR, `confidence-test-data-backup-${stamp}.json`)
  writeFileSync(backupPath, JSON.stringify({ takenAt: new Date().toISOString(), database: host, student, skills, tags, testAssignments, submissions, comments, responses, gradeHist, history, ticks, notifications: notes, ratings, progress, goalHistory, events, outcomes, testStudentNonZZ: INCLUDE_TEST_STUDENT_RATINGS ? { ownRatings, ownProgress, ownGoalHistory, ownEvents, ownOutcomes } : 'not included' }, null, 2))
  console.log(`\nBackup of everything below written to: ${backupPath}`)

  const del = async (label: string, table: string, ids: string[]) => {
    for (const part of chunks(ids)) {
      const { error } = await sb.from(table).delete().in('id', part)
      if (error) fail(`deleting ${label}: ${error.message}. Earlier steps already ran; re-run to finish.`)
    }
    console.log(`  deleted ${ids.length} ${label}`)
  }

  console.log('\nDeleting:')
  await del('checklist ticks', 'student_checklist_progress', ticks.map(r => String(r.id)))
  await del('submission comments', 'submission_comments', comments.map(r => String(r.id)))
  await del('graded checklist responses', 'checklist_responses', responses.map(r => String(r.id)))
  await del('grade history entries', 'grade_history', gradeHist.map(r => String(r.id)))
  await del('submission history entries', 'submission_history', history.map(r => String(r.id)))
  await del('submissions', 'submissions', submissions.map(r => String(r.id)))
  await del('bell reminders', 'notifications', notes.map(r => String(r.id)))
  if (INCLUDE_TEST_STUDENT_RATINGS) {
    // Children first: outcomes point at goal history.
    await del("test student's goal outcomes on non-ZZ skills", 'confidence_tracker_goal_outcomes', ownOutcomes.map(r => String(r.id)))
    await del("test student's goal history on non-ZZ skills", 'confidence_tracker_goal_history', ownGoalHistory.map(r => String(r.id)))
    await del("test student's skill events on non-ZZ skills", 'confidence_tracker_skill_events', ownEvents.map(r => String(r.id)))
    await del("test student's progress rows on non-ZZ skills", 'confidence_tracker_skill_progress', ownProgress.map(r => String(r.id)))
    await del("test student's ratings on non-ZZ skills", 'confidence_tracker_ratings', ownRatings.map(r => String(r.id)))
  }
  await del('ZZ skills (cascades to ratings, progress, history, outcomes, tags)', 'confidence_tracker_skills', skillIds)
  if (testIds.length) {
    const { error } = await sb.from('assignments').update({ deleted_at: new Date().toISOString() }).in('id', testIds)
    if (error) fail(`trashing the test assignment: ${error.message}`)
    console.log(`  moved ${testIds.length} test assignment(s) to the trash`)
  }

  // Verify
  const left = skillIds.length ? await rowsIn('confidence_tracker_skills', 'id', 'id', skillIds) : []
  const leftTags = skillIds.length ? await rowsIn('confidence_tracker_assignment_skills', 'id', 'skill_id', skillIds) : []
  const leftSkillsByName = await q('confidence_tracker_skills', sb.from('confidence_tracker_skills').select('id').ilike('name', SKILL_PATTERN))
  console.log(`\nVerified: ZZ skills left ${left.length + leftSkillsByName.length}, ZZ tags left ${leftTags.length}.`)
  console.log('Done. Keep the backup file until you are sure nothing was needed.')
}

main().catch(e => fail(String(e?.message ?? e)))
