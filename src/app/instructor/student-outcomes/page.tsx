import { createServerSupabaseClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import InstructorTopNav from '@/components/ui/InstructorTopNav'
import { pacificToday } from '@/lib/hardware-reminders'
import { loadOutcomesData } from '@/lib/student-outcomes-server'
import {
  confidenceByGroup,
  countByCourse,
  courseworkByGroup,
  engagementByGroup,
  keyOfFor,
  matchingByGroup,
  outcomesAllTime,
  outcomesPerCohort,
  outcomesPerYear,
  placementsByGroup,
  progressionByGroup,
  supportByGroup,
  type OutcomeGroup,
  type OutcomeTab,
} from '@/lib/student-outcomes'
import { MetricSection, ProgressionSection, num, pct } from '@/components/student-outcomes/MetricSection'

const TABS: Record<OutcomeTab, { label: string; href: string }> = {
  'all-time': { label: 'All Time', href: '/instructor/student-outcomes' },
  cohort: { label: 'Per Cohort', href: '/instructor/student-outcomes?tab=cohort' },
  year: { label: 'Per Year', href: '/instructor/student-outcomes?tab=year' },
}

function GroupTable({ group, showHeading }: { group: OutcomeGroup; showHeading: boolean }) {
  return (
    <div>
      {showHeading && (
        <h3 className="font-semibold text-dark-text mb-2">
          {group.label}
          <span className="ml-2 text-sm font-normal text-muted-text">
            {group.completed} completed of {group.enrolled} enrolled ({pct(group.completed, group.enrolled)})
          </span>
        </h3>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-text border-b border-border">
              <th scope="col" className="py-2 pr-4 font-semibold">Class</th>
              <th scope="col" className="py-2 px-3 font-semibold text-right">Completed</th>
              <th scope="col" className="py-2 px-3 font-semibold text-right">Enrolled</th>
              <th scope="col" className="py-2 px-3 font-semibold text-right">Completion rate</th>
              <th scope="col" className="py-2 pl-3 font-semibold text-right">Runs</th>
            </tr>
          </thead>
          <tbody>
            {group.classes.map(c => (
              <tr key={c.className} className="border-b border-border last:border-0">
                <td className="py-2 pr-4 text-dark-text">{c.className}</td>
                <td className="py-2 px-3 text-right font-semibold text-dark-text tabular-nums">{c.completed}</td>
                <td className="py-2 px-3 text-right text-muted-text tabular-nums">{c.enrolled}</td>
                <td className="py-2 px-3 text-right text-muted-text tabular-nums">{pct(c.completed, c.enrolled)}</td>
                <td className="py-2 pl-3 text-right text-muted-text tabular-nums">{c.runs}</td>
              </tr>
            ))}
          </tbody>
          {!showHeading && (
            <tfoot>
              <tr className="border-t border-border">
                <th scope="row" className="py-2 pr-4 text-left font-semibold text-dark-text">Total</th>
                <td className="py-2 px-3 text-right font-semibold text-dark-text tabular-nums">{group.completed}</td>
                <td className="py-2 px-3 text-right text-muted-text tabular-nums">{group.enrolled}</td>
                <td className="py-2 px-3 text-right text-muted-text tabular-nums">{pct(group.completed, group.enrolled)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}

export default async function StudentOutcomesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>
}) {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('name, role')
    .eq('id', user.id)
    .single()

  // Admin-only: everyone else goes back to where they belong. This check also gates the
  // service-client loads below (and keeps Apprenticeship Matching data staff-only).
  if (profile?.role !== 'admin') {
    const isStaff = profile?.role === 'instructor' || profile?.role === 'staff'
    redirect(isStaff ? '/instructor' : '/student/courses')
  }

  const { tab: tabParam } = await searchParams
  const tab: OutcomeTab = tabParam && tabParam in TABS ? (tabParam as OutcomeTab) : 'all-time'
  const keyOf = keyOfFor(tab)

  const d = await loadOutcomesData()
  const completedByCourse = countByCourse(d.completions)
  const enrolledByCourse = countByCourse(d.enrollments)
  const classGroups =
    tab === 'cohort' ? outcomesPerCohort(d.courses, completedByCourse, enrolledByCourse)
    : tab === 'year' ? outcomesPerYear(d.courses, completedByCourse, enrolledByCourse)
    : outcomesAllTime(d.courses, completedByCourse, enrolledByCourse)

  return (
    <div className="min-h-screen bg-background">
      <InstructorTopNav name={profile?.name} role={profile?.role} />
      <main className="max-w-5xl mx-auto px-6 py-16 sm:py-24">
        <Link href="/instructor" className="text-sm text-muted-text hover:text-teal-primary">← Dashboard</Link>
        <h1 className="text-3xl font-bold text-dark-text mt-4 mb-2">Student Outcomes</h1>
        <p className="text-muted-text mb-8">Program impact across every class. Test and template courses are left out.</p>

        <nav aria-label="Student Outcomes" className="border-b border-border mb-6 flex gap-1 overflow-x-auto">
          {(Object.keys(TABS) as OutcomeTab[]).map(key => (
            <Link
              key={key}
              href={TABS[key].href}
              aria-current={tab === key ? 'page' : undefined}
              className={`whitespace-nowrap px-3 py-3 text-sm font-semibold border-b-2 -mb-px ${
                tab === key ? 'border-teal-primary text-teal-primary' : 'border-transparent text-muted-text hover:text-dark-text'
              }`}
            >
              {TABS[key].label}
            </Link>
          ))}
        </nav>

        {tab !== 'all-time' && (
          <p className="text-sm text-muted-text mb-6">
            Class work counts toward the cohort its class starts with: January (Nov–Feb starts), May (Mar–Jun) or September (Jul–Oct).
            Apprenticeships use their own term. Everything else uses the term its date falls in (Jan–Apr, May–Aug, Sep–Dec).
          </p>
        )}

        <div className="flex flex-col gap-6">
          <MetricSection
            title="Apprenticeships"
            note="From the Sales Pipeline: apprentices placed with partners each term, and how many were hired."
            data={placementsByGroup(d.placements, pacificToday(), keyOf)}
            columns={[
              { label: 'Apprentices placed', value: p => num(p.placed) },
              { label: 'Hired', value: p => num(p.hired) },
              { label: 'Hire rate', value: p => pct(p.finishedHired, p.finishedPlaced), hint: 'Only placements that have finished (4 months from the term start)' },
              { label: 'Partner companies', value: p => num(p.companies) },
            ]}
          />

          <MetricSection
            title="Apprenticeship Matching"
            note="Staff-only. Students are never shown or told about their matches."
            data={matchingByGroup(d.matches, keyOf)}
            columns={[
              { label: 'Students matched', value: m => num(m.students) },
              { label: 'Shared', value: m => num(m.shared) },
              { label: 'Interviewed', value: m => num(m.interviewed) },
              { label: 'Placed', value: m => num(m.placed) },
              { label: 'Companies', value: m => num(m.companies) },
            ]}
          />

          <ProgressionSection data={progressionByGroup(d.courses, d.enrollments, d.completions, keyOf)} />

          <MetricSection
            title="Coursework"
            note="Assignment submissions (drafts left out) and graded quizzes; practice quizzes are counted under Engagement."
            data={courseworkByGroup(d.submissions, d.assignments, d.quizScores, d.quizCourse, d.courseCohort, keyOf)}
            columns={[
              { label: 'Submissions', value: c => num(c.submitted) },
              { label: 'On time', value: c => pct(c.onTime, c.submitted), hint: 'Not marked late when turned in (by the student\u2019s own due date, in their timezone)' },
              { label: 'Graded complete', value: c => pct(c.complete, c.graded), hint: 'Of graded submissions' },
              { label: 'Quizzes taken', value: c => num(c.quizzes) },
              { label: 'Average quiz score', value: c => (c.quizzes ? `${Math.round(c.quizScoreTotal / c.quizzes)}%` : '—') },
            ]}
          />

          <MetricSection
            title="Skill confidence"
            note="Students' own 1–10 ratings: each skill's first rating compared with its latest, counted where the skill was first rated."
            data={confidenceByGroup(d.ratings, d.goalsMet, d.assignmentCourse, d.courseCohort, keyOf)}
            columns={[
              { label: 'Students rating', value: c => num(c.students) },
              { label: 'Skills rated', value: c => num(c.pairs), hint: 'One per student per skill' },
              { label: 'Average gain', value: c => (c.reRated ? `${c.gainTotal >= 0 ? '+' : ''}${(c.gainTotal / c.reRated).toFixed(1)}` : '—'), hint: 'Latest minus first rating, for skills rated more than once' },
              { label: 'Reached 10', value: c => num(c.reachedTen), hint: 'Skills now at 10 that started lower' },
              { label: 'Goals met', value: c => num(c.goalsMet) },
            ]}
          />

          <MetricSection
            title="Equipment and internet"
            note="From the Hardware tracker, by the date each laptop, hotspot or booster was loaned."
            data={supportByGroup(d.loans, d.transfers, d.internetPlans, keyOf)}
            columns={[
              { label: 'Students supported', value: s => num(s.students) },
              { label: 'Laptops loaned', value: s => num(s.laptops) },
              { label: 'Hotspots loaned', value: s => num(s.hotspots) },
              { label: 'Boosters loaned', value: s => num(s.boosters) },
              { label: 'Laptops now students’ own', value: s => num(s.laptopsOwned) },
              { label: 'Comcast NOW plans', value: s => num(s.internetPlans) },
            ]}
          />

          <MetricSection
            title="Engagement"
            note="Cutting Edge Talks by the talk's date; studying (flashcards and practice quizzes, students only) by the day it happened."
            data={engagementByGroup(d.talks, d.rsvps, d.sessions, d.practiceAttempts, id => d.studentIds.has(id), keyOf)}
            columns={[
              { label: 'Cutting Edge Talks', value: e => num(e.talks) },
              { label: 'RSVP yes', value: e => num(e.rsvpYes) },
              { label: 'Questions sent', value: e => num(e.questions) },
              { label: 'Thank-yous', value: e => num(e.thanks) },
              { label: 'Students studying', value: e => num(e.studiers) },
              { label: 'Flashcard sessions', value: e => num(e.flashcardSessions) },
              { label: 'Cards studied', value: e => num(e.cardsStudied) },
              { label: 'Practice quizzes', value: e => num(e.practiceQuizzes) },
            ]}
          />

          <section className="rounded-2xl border border-border bg-surface p-6">
            <h2 className="text-lg font-semibold text-dark-text">Completions by class</h2>
            <p className="text-sm text-muted-text mt-1">Students marked Completed on each class&apos;s Users page.</p>
            <div className="mt-4 flex flex-col gap-8">
              {classGroups.length === 0
                ? <p className="text-sm text-muted-text">No classes yet.</p>
                : classGroups.map(g => <GroupTable key={g.key} group={g} showHeading={tab !== 'all-time'} />)}
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}
