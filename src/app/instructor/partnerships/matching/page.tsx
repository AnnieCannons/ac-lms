import { getApprenticeshipMatchingData } from '@/lib/apprenticeship-matching-actions'
import { parseTermKey, termOptions } from '@/lib/apprenticeship-matching'
import { todayIso, upcomingPlacementTerm } from '@/lib/sales-pipeline'
import ApprenticeshipMatchingView from '@/components/ui/ApprenticeshipMatchingView'

export default async function ApprenticeshipMatchingPage({ searchParams }: { searchParams: Promise<{ term?: string; view?: string }> }) {
  const { term, view } = await searchParams
  const today = todayIso()
  const selected = parseTermKey(term) ?? upcomingPlacementTerm(today)
  const { error, companies, matches, students, knownTerms } = await getApprenticeshipMatchingData(selected)

  return (
    <main className="px-6 py-10">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-dark-text">Apprenticeship Matching</h1>
        <p className="text-sm text-muted-text mt-1">
          Match students with the companies confirmed for each apprenticeship term, and track who was shared, interviewed and placed.
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-700">Couldn&apos;t load matching: {error}</p>
      ) : (
        <ApprenticeshipMatchingView
          key={`${selected.term}-${selected.year}`}
          selected={selected}
          terms={termOptions([...knownTerms, selected], today)}
          companies={companies}
          initialMatches={matches}
          students={students}
          initialView={view === 'students' ? 'students' : 'companies'}
        />
      )}
    </main>
  )
}
