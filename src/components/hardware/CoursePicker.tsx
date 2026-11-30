'use client'

import { useRouter } from 'next/navigation'

/** Class dropdown on the Hardware Students tab; changing it reloads the list for that class. */
export default function CoursePicker({ courses, selected }: { courses: { id: string; name: string }[]; selected: string }) {
  const router = useRouter()
  return (
    <label className="text-xs font-semibold text-muted-text flex flex-col gap-1">
      Class
      <select
        value={selected}
        aria-label="Class"
        onChange={e => router.push(`/instructor/hardware?tab=students&course=${encodeURIComponent(e.target.value)}`)}
        className="px-3 py-2 rounded-lg border border-border bg-background text-dark-text text-sm focus:outline-none focus:border-teal-primary max-w-full"
      >
        {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
  )
}
