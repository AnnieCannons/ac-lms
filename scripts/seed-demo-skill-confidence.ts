/**
 * Give a STAFF account demo Confidence Tracker history, so that Student View (and My Confidence Tracker and
 * Patterns in it) has something to show when presenting the tracker to a class.
 *
 * READ-ONLY BY DEFAULT. Without --execute it only prints the rows it would write.
 *
 * Usage:
 *   source .env.local && npx ts-node --esm scripts/seed-demo-skill-confidence.ts --account="Haniya"             # print the plan
 *   source .env.local && npx ts-node --esm scripts/seed-demo-skill-confidence.ts --account="Haniya" --execute   # write it
 *   source .env.local && npx ts-node --esm scripts/seed-demo-skill-confidence.ts --account="Haniya" --remove    # remove it again
 *
 * Options:
 *   --account="Name"   the staff account's name (exact match on users.name). Must be exactly one account whose
 *                      role is instructor, staff or admin. It refuses a student account, always.
 *   --user-id=<id>     use instead of --account when two accounts share a name (still must be staff)
 *   --course="..."     the course the demo assignments come from (default "Tech Career Foundations (Jan 2027)")
 *
 * What it writes for that account only (never anyone else's rows): ratings on four skills, attached to real
 * assignments (published ones first, then the preferred course) that are tagged with that skill; the matching progress rows (the database
 * trigger writes the goal history); and two "what helped" answers so the Patterns tab has content. It does NOT
 * write any submission, so the rating card on assignments keeps showing in Student View. It leaves the skill
 * "Notion" alone on purpose, so the demo assignment "Creating your Notion workspace" still shows a New skill.
 *
 * --remove deletes that account's rows on these four skills (outcomes, goal history, progress, ratings), nothing else.
 * It refuses to --execute if the account already has any Confidence Tracker rows.
 */

import { config } from 'dotenv'
import { resolve } from 'path'
config({ path: resolve(process.cwd(), '.env.local') })
import { createClient } from '@supabase/supabase-js'

const argv = process.argv.slice(2)
const flag = (n: string) => argv.includes(`--${n}`)
const opt = (n: string, d: string) => { const h = argv.find(a => a.startsWith(`--${n}=`)); return h ? h.slice(n.length + 3).replace(/^["']|["']$/g, '') : d }
const EXECUTE = flag('execute'), REMOVE = flag('remove')
const ACCOUNT = opt('account', '')
const USER_ID = opt('user-id', '')
const COURSE = opt('course', 'Tech Career Foundations (Jan 2027)')
if (!ACCOUNT && !USER_ID) { console.error('Pass --account="Name" (or --user-id=<id> when two accounts share a name)'); process.exit(1) }

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
const iso = (d: string) => `${d}T17:00:00Z`

interface Plan {
  skill: string
  ratings: { rating: number; date: string }[]
  goal?: { goal: number; target: string; plan: string[]; met?: { helped: string[]; answered: string } }
}
// Growing: Google Docs, Gmail, Google Calendar. Maintaining: Canva (latest rating 10).
const PLAN: Plan[] = [
  { skill: 'Google Docs', ratings: [{ rating: 3, date: '2026-11-10' }, { rating: 5, date: '2026-11-24' }, { rating: 7, date: '2026-12-04' }], goal: { goal: 9, target: '2027-01-15', plan: ['practice_alone', 'review_lessons'] } },
  { skill: 'Gmail', ratings: [{ rating: 4, date: '2026-11-12' }, { rating: 6, date: '2026-12-01' }], goal: { goal: 6, target: '2026-12-01', plan: ['flashcards'], met: { helped: ['practice_alone', 'flashcards'], answered: '2026-12-02' } } },
  { skill: 'Google Calendar', ratings: [{ rating: 2, date: '2026-11-17' }, { rating: 5, date: '2026-12-03' }] },
  { skill: 'Canva', ratings: [{ rating: 6, date: '2026-11-05' }, { rating: 8, date: '2026-11-19' }, { rating: 10, date: '2026-12-02' }], goal: { goal: 10, target: '2026-12-02', plan: ['ta_help', 'review_notes'], met: { helped: ['ta_help', 'review_notes'], answered: '2026-12-03' } } },
]

async function main() {
  console.log(`Seed demo Confidence Tracker — ${REMOVE ? 'REMOVE' : EXECUTE ? 'EXECUTE (will write)' : 'PLAN ONLY (nothing is written)'}`)
  console.log('Database:', new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host, '\n')

  const q = sb.from('users').select('id,name,role')
  const users = (await (USER_ID ? q.eq('id', USER_ID) : q.eq('name', ACCOUNT))).data ?? []
  if (users.length !== 1) throw new Error(`Expected exactly one account named "${ACCOUNT || USER_ID}", found ${users.length}. If two accounts share a name, pass --user-id=<id>`)
  const me = users[0]
  if (!['instructor', 'staff', 'admin'].includes(me.role)) throw new Error(`"${ACCOUNT}" has role ${me.role}; this only seeds staff accounts`)
  console.log(`Account: ${me.name} (${me.role}) ${me.id}`)

  const skills = (await sb.from('confidence_tracker_skills').select('id,name').in('name', PLAN.map(p => p.skill))).data ?? []
  if (skills.length !== PLAN.length) throw new Error(`Skills not all found: ${skills.map(s => s.name).join(', ')}`)
  const skillId = new Map(skills.map(s => [s.name, s.id]))
  const ids = [...skillId.values()]

  if (REMOVE) {
    const r = await sb.from('confidence_tracker_goal_outcomes').delete().eq('student_id', me.id).in('skill_id', ids).select('id')
    const h = await sb.from('confidence_tracker_goal_history').delete().eq('student_id', me.id).in('skill_id', ids).select('id')
    const p = await sb.from('confidence_tracker_skill_progress').delete().eq('student_id', me.id).in('skill_id', ids).select('id')
    const t = await sb.from('confidence_tracker_ratings').delete().eq('student_id', me.id).in('skill_id', ids).select('id')
    for (const x of [r, h, p, t]) if (x.error) throw x.error
    console.log(`Removed: outcomes ${r.data!.length}, goal history ${h.data!.length}, progress ${p.data!.length}, ratings ${t.data!.length}`)
    return
  }

  // The account must start clean, so this never mixes with real data.
  for (const t of ['confidence_tracker_ratings', 'confidence_tracker_skill_progress', 'confidence_tracker_goal_history', 'confidence_tracker_goal_outcomes']) {
    const c = (await sb.from(t).select('id', { count: 'exact', head: true }).eq('student_id', me.id)).count
    if (c) throw new Error(`${ACCOUNT} already has ${c} rows in ${t}; stopping`)
  }

  // Ratings only need a real, non-deleted assignment that is tagged with the skill. The Jan 2027 course is
  // mostly unpublished, so look across all courses and prefer published ones, then the preferred course.
  const tags = (await sb.from('confidence_tracker_assignment_skills').select('assignment_id,skill_id').in('skill_id', ids)).data ?? []
  const asg = (await sb.from('assignments').select('id,title,published,module_day_id').in('id', [...new Set(tags.map(t => t.assignment_id))]).is('deleted_at', null)).data ?? []
  const dayIds = [...new Set(asg.map(a => a.module_day_id))]
  const days = (await sb.from('module_days').select('id,module_id').in('id', dayIds)).data ?? []
  const mods = (await sb.from('modules').select('id,course_id').in('id', [...new Set(days.map(d => d.module_id))])).data ?? []
  const courses = (await sb.from('courses').select('id,name').in('id', [...new Set(mods.map(m => m.course_id))])).data ?? []
  const courseOf = new Map<string, string>()
  for (const a of asg) {
    const d = days.find(x => x.id === a.module_day_id); const m = mods.find(x => x.id === d?.module_id)
    courseOf.set(a.id, courses.find(c => c.id === m?.course_id)?.name ?? '?')
  }
  const title = new Map(asg.map(a => [a.id, `${a.title} [${courseOf.get(a.id)}${a.published ? '' : ', unpublished'}]`]))
  const rank = (id: string) => { const a = asg.find(x => x.id === id)!; return (a.published ? 0 : 2) + (courseOf.get(id) === COURSE ? 0 : 1) }

  const ratingRows: any[] = []
  const progressRows: any[] = []
  const outcomePlan: { skill: string; assignmentId: string; rating: number; helped: string[]; answered: string; goal: number }[] = []
  for (const p of PLAN) {
    const sid = skillId.get(p.skill)!
    const tagged = tags.filter(t => t.skill_id === sid).map(t => t.assignment_id).filter(id => asg.some(a => a.id === id)).sort((a, b) => rank(a) - rank(b) || String(title.get(a)).localeCompare(String(title.get(b))))
    if (tagged.length < p.ratings.length) throw new Error(`${p.skill}: needs ${p.ratings.length} tagged assignments, found ${tagged.length}`)
    p.ratings.forEach((r, i) => ratingRows.push({ student_id: me.id, assignment_id: tagged[i], skill_id: sid, rating: r.rating, created_at: iso(r.date) }))
    const last = p.ratings[p.ratings.length - 1]
    progressRows.push({
      student_id: me.id, skill_id: sid, is_new_pending: false,
      goal: p.goal?.goal ?? null, target_date: p.goal?.target ?? null, study_plan: p.goal?.plan ?? null,
      created_at: iso(p.ratings[0].date), updated_at: iso(last.date),
    })
    if (p.goal?.met) outcomePlan.push({ skill: p.skill, assignmentId: tagged[p.ratings.length - 1], rating: last.rating, helped: p.goal.met.helped, answered: p.goal.met.answered, goal: p.goal.goal })
  }

  console.log(`\nRatings (${ratingRows.length}):`)
  for (const r of ratingRows) console.log(`  ${skills.find(s => s.id === r.skill_id)!.name} = ${r.rating} on "${title.get(r.assignment_id)}" (${r.created_at.slice(0, 10)})`)
  console.log(`\nProgress rows (${progressRows.length}):`)
  for (const r of progressRows) console.log(`  ${skills.find(s => s.id === r.skill_id)!.name}: ${r.goal ? `goal ${r.goal} by ${r.target_date}, plan ${r.study_plan.join(' + ')}` : 'no goal'}`)
  console.log(`\n"What helped" answers (${outcomePlan.length}):`)
  for (const o of outcomePlan) console.log(`  ${o.skill}: goal ${o.goal} reached with ${o.rating}; helped: ${o.helped.join(' + ')}`)
  console.log('\nNo submissions are written. Notion is not touched.')

  if (!EXECUTE) { console.log('\nPLAN ONLY: nothing was written. Add --execute to write it.'); return }

  const a = await sb.from('confidence_tracker_ratings').insert(ratingRows).select('id'); if (a.error) throw a.error
  const b = await sb.from('confidence_tracker_skill_progress').insert(progressRows).select('id'); if (b.error) throw b.error
  console.log(`\nWrote ratings ${a.data!.length}, progress ${b.data!.length}`)
  for (const o of outcomePlan) {
    const sid = skillId.get(o.skill)!
    const h = (await sb.from('confidence_tracker_goal_history').select('id').eq('student_id', me.id).eq('skill_id', sid).eq('goal', o.goal).order('created_at', { ascending: false }).limit(1)).data ?? []
    if (!h[0]) throw new Error(`No goal history row for ${o.skill} (the database trigger should have written one)`)
    const r = await sb.from('confidence_tracker_goal_outcomes').insert({
      goal_history_id: h[0].id, student_id: me.id, skill_id: sid, met_at: iso(o.answered), met_rating: o.rating, met_assignment_id: o.assignmentId,
      what_helped: o.helped, answered_at: iso(o.answered),
    }).select('id'); if (r.error) throw r.error
    console.log(`Wrote outcome for ${o.skill}`)
  }
  console.log('\nDone. Open Student View on a TCF Jan 2027 assignment, then Tools, then Confidence Tracker.')
}
main().catch(e => { console.error('STOPPED:', e.message ?? e); process.exit(1) })
