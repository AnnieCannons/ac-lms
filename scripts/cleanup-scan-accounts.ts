/**
 * Remove the auto-generated accounts left behind by a security scan (names like
 * shunt_<timestamp>_<hex>, hunt_..., hunter_rNN_..., on @gptmail.* addresses).
 *
 * READ-ONLY BY DEFAULT. Without --execute it only prints what it would delete.
 *
 * A user is a candidate only if ALL of these hold:
 *   - role is 'student'
 *   - email domain starts with "gptmail."
 *   - name or email local part matches /^(shunt|hunt|hunter)(_r\d+)?_\d+_[0-9a-f]+/i
 *
 * Usage:
 *   source .env.local && npx ts-node --esm scripts/cleanup-scan-accounts.ts            # report only
 *   source .env.local && npx ts-node --esm scripts/cleanup-scan-accounts.ts --execute  # really delete
 *
 * --execute deletes each account's enrollments/submissions/etc., then the users row, then the
 * auth account. An account whose users row can't be deleted (a foreign key still points at it)
 * is skipped and reported, never forced.
 */
import { createClient } from '@supabase/supabase-js'

const execute = process.argv.includes('--execute')

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
)

const NAME_RE = /^(shunt|hunt|hunter)(_r\d+)?_\d+_[0-9a-f]+/i

// Tables keyed by their own column for the user, mirroring removeStudentUser in people-actions.ts.
const USER_TABLES: [string, string][] = [
  ['course_enrollments', 'user_id'],
  ['submissions', 'student_id'],
  ['quiz_submissions', 'student_id'],
  ['checklist_responses', 'student_id'],
  ['accommodations', 'user_id'],
  ['resource_stars', 'user_id'],
  ['resource_completions', 'user_id'],
]

async function main() {
  const { data: users, error } = await supabase
    .from('users')
    .select('id, email, name, role, created_at')
    .ilike('email', '%@gptmail.%')
    .limit(5000)
  if (error) throw error

  const candidates = (users ?? []).filter(
    u =>
      u.role === 'student' &&
      (NAME_RE.test(u.name ?? '') || NAME_RE.test((u.email ?? '').split('@')[0])),
  )
  const skipped = (users ?? []).filter(u => !candidates.includes(u))

  console.log(`gptmail users found: ${users?.length ?? 0}`)
  console.log(`candidates to delete: ${candidates.length}`)
  if (skipped.length) {
    console.log(`\nSkipped (gptmail but not a student / name doesn't match):`)
    for (const u of skipped) console.log(`  ${u.id}  ${u.role}  ${u.name}  ${u.email}`)
  }

  console.log('\nCandidates:')
  for (const u of candidates) {
    const counts: string[] = []
    for (const [table, col] of USER_TABLES) {
      const { count } = await supabase.from(table).select('*', { count: 'exact', head: true }).eq(col, u.id)
      if (count) counts.push(`${table}=${count}`)
    }
    console.log(`  ${u.id}  ${u.name}  ${u.email}  ${counts.join(' ') || '(no related rows)'}`)
  }

  if (!execute) {
    console.log('\nDry run only. Re-run with --execute to delete.')
    return
  }

  let deleted = 0
  const failed: string[] = []
  for (const u of candidates) {
    for (const [table, col] of USER_TABLES) {
      await supabase.from(table).delete().eq(col, u.id)
    }
    const { error: rowErr } = await supabase.from('users').delete().eq('id', u.id)
    if (rowErr) {
      failed.push(`${u.name} (${u.id}): ${rowErr.message}`)
      continue
    }
    const { error: authErr } = await supabase.auth.admin.deleteUser(u.id)
    if (authErr) {
      failed.push(`${u.name} (${u.id}) auth: ${authErr.message}`)
      continue
    }
    deleted++
  }
  console.log(`\nDeleted ${deleted} of ${candidates.length}.`)
  if (failed.length) {
    console.log('Failed:')
    for (const f of failed) console.log(`  ${f}`)
  }
}

main().catch(e => {
  console.error(e)
  process.exit(1)
})
