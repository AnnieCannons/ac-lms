'use client'
import { useState, useRef, useEffect, useCallback } from 'react'
import Link from 'next/link'
import GradebookCell from './GradebookCell'
import { localDate, todayLocal } from '@/lib/date-utils'

export interface GradebookStudent { id: string; name: string }
export interface GradebookAssignment {
  id: string
  title: string
  due_date: string | null
  moduleId: string
  moduleTitle: string
  weekNumber: number | null
  graderId?: string | null
  submission_required?: boolean
  is_optional?: boolean
}
export interface GradebookSubmission {
  assignment_id: string
  student_id: string
  status: string
  grade: string | null
}
export interface GradebookOverride {
  assignment_id: string
  student_id: string
  due_date: string | null
  excused: boolean
}
export interface GradebookModule { id: string; title: string; week_number: number | null }

interface Props {
  courseId: string
  currentUserId: string
  students: GradebookStudent[]
  modules: GradebookModule[]
  assignments: GradebookAssignment[]
  submissions: GradebookSubmission[]
  overrides: GradebookOverride[]
  myGroupCourseLevel: string[]
  myGroupByModule: Record<string, string[]>
  modulesWithWeeklyGroups: string[]
  hasMyGroup: boolean
}

const DEFAULT_COL_WIDTH = 150
const MIN_COL_WIDTH = 60
const NAME_COL_WIDTH = 192
const ASSIGNMENT_ROW_COL_WIDTH = 240

type StatusFilter = 'complete' | 'needs_revision' | 'ungraded' | 'late_missing' | 'excused' | 'extended' | 'not_yet_due'

const STATUS_OPTIONS: { key: StatusFilter; icon: string; label: string; iconCls: string }[] = [
  { key: 'complete',       icon: '✓', label: 'Complete',       iconCls: 'status-complete-btn' },
  { key: 'needs_revision', icon: '✗', label: 'Needs Revision', iconCls: 'status-revision-btn' },
  { key: 'ungraded',       icon: '●', label: 'Ungraded',       iconCls: 'status-needs-grading-btn' },
  { key: 'late_missing',   icon: '–', label: 'Late / Missing', iconCls: 'status-late-badge' },
  { key: 'excused',        icon: 'EX', label: 'Excused',        iconCls: 'status-excused-badge !text-[9px]' },
  { key: 'extended',       icon: 'EXT', label: 'Extended',       iconCls: 'status-extended-card !text-[8px]' },
  { key: 'not_yet_due',    icon: ' ', label: 'Not Yet Due',    iconCls: 'border border-border' },
]

function MultiSelectDropdown({
  label,
  allLabel,
  items,
  selected,
  onToggle,
  onClear,
  searchable,
  dropdownWidth = 224,
  specialOption,
}: {
  label: string
  allLabel: string
  items: { id: string; name: string }[]
  selected: Set<string>
  onToggle: (id: string) => void
  onClear: () => void
  searchable?: boolean
  dropdownWidth?: number
  specialOption?: { label: string; active: boolean; onClick: () => void }
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
        setSearch('')
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const visible = search.trim()
    ? items.filter(i => i.name.toLowerCase().includes(search.toLowerCase()))
    : items

  const buttonLabel = specialOption?.active
    ? specialOption.label
    : selected.size === 0
    ? allLabel
    : selected.size === 1
      ? items.find(i => selected.has(i.id))?.name ?? `1 selected`
      : `${selected.size} selected`

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-2 text-sm border border-border rounded-lg px-3 py-1.5 bg-surface text-dark-text hover:border-teal-primary/60 transition-colors max-w-48"
      >
        <span className="font-medium truncate">{buttonLabel}</span>
        {selected.size > 0 && (
          <span className="text-xs bg-teal-primary text-white rounded-full px-1.5 py-0.5 font-semibold leading-none shrink-0">
            {selected.size}
          </span>
        )}
        <span className="text-muted-text text-xs shrink-0">▾</span>
      </button>

      {open && (
        <div className="absolute top-full left-0 mt-1 z-50 bg-background border-2 border-border rounded-xl shadow-xl p-3 max-h-72 overflow-y-auto" style={{ width: dropdownWidth }}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-muted-text uppercase tracking-wide">{label}</span>
            {selected.size > 0 && (
              <button onClick={onClear} className="text-xs text-teal-primary hover:underline">Clear</button>
            )}
          </div>
          {searchable && (
            <input
              type="text"
              placeholder="Search…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="text-xs border border-border rounded-lg px-2 py-1 mb-2 bg-surface text-dark-text placeholder:text-muted-text/60 w-full"
              autoFocus
            />
          )}
          <div className="flex flex-col gap-0.5">
            <button
              onClick={onClear}
              className={`w-full text-left px-2 py-1.5 rounded-lg text-sm transition-colors ${selected.size === 0 && !specialOption?.active ? 'bg-teal-light text-teal-primary font-semibold' : 'text-dark-text hover:bg-surface'}`}
            >
              {allLabel}
            </button>
            {specialOption && (
              <button
                onClick={specialOption.onClick}
                className={`w-full text-left px-2 py-1.5 rounded-lg text-sm transition-colors ${specialOption.active ? 'bg-teal-light text-teal-primary font-semibold' : 'text-dark-text hover:bg-surface'}`}
              >
                {specialOption.label}
              </button>
            )}
            {visible.map(item => (
              <button
                key={item.id}
                onClick={() => onToggle(item.id)}
                className={`w-full text-left px-2 py-1.5 rounded-lg text-sm flex items-center gap-2 transition-colors ${selected.has(item.id) ? 'bg-teal-light text-teal-primary font-semibold' : 'text-dark-text hover:bg-surface'}`}
              >
                <span className={`w-4 h-4 rounded border flex items-center justify-center text-xs shrink-0 ${selected.has(item.id) ? 'bg-teal-primary border-teal-primary text-white' : 'border-border'}`}>
                  {selected.has(item.id) ? '✓' : ''}
                </span>
                <span className="truncate">{item.name}</span>
              </button>
            ))}
            {visible.length === 0 && (
              <p className="text-xs text-muted-text px-2 py-2">No matches</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function AssignmentFilterDropdown({
  assignments,
  selectedAssignments,
  onToggleAssignment,
  onClearAssignments,
  selectedStatuses,
  onToggleStatus,
  onClearStatuses,
  dropdownWidth = 600,
}: {
  assignments: { id: string; name: string }[]
  selectedAssignments: Set<string>
  onToggleAssignment: (id: string) => void
  onClearAssignments: () => void
  selectedStatuses: Set<StatusFilter>
  onToggleStatus: (s: StatusFilter) => void
  onClearStatuses: () => void
  dropdownWidth?: number
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
        setSearch('')
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const visibleAssignments = search.trim()
    ? assignments.filter(a => a.name.toLowerCase().includes(search.toLowerCase()))
    : assignments

  const hasFilter = selectedStatuses.size > 0 || selectedAssignments.size > 0

  let buttonLabel = 'All Assignments'
  if (selectedStatuses.size === 1 && selectedAssignments.size === 0) {
    buttonLabel = STATUS_OPTIONS.find(o => selectedStatuses.has(o.key))?.label ?? 'All Assignments'
  } else if (selectedStatuses.size > 1 && selectedAssignments.size === 0) {
    buttonLabel = `${selectedStatuses.size} statuses`
  } else if (selectedAssignments.size > 0 && selectedStatuses.size === 0) {
    buttonLabel = selectedAssignments.size === 1
      ? assignments.find(a => selectedAssignments.has(a.id))?.name ?? '1 selected'
      : `${selectedAssignments.size} selected`
  } else if (hasFilter) {
    buttonLabel = `Filtered`
  }

  function handleClearAll() {
    onClearAssignments()
    onClearStatuses()
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-2 text-sm border border-border rounded-lg px-3 py-1.5 bg-surface text-dark-text hover:border-teal-primary/60 transition-colors max-w-48"
      >
        <span className="font-medium truncate">{buttonLabel}</span>
        {hasFilter && (
          <span className="text-xs bg-teal-primary text-white rounded-full px-1.5 py-0.5 font-semibold leading-none shrink-0">
            {selectedStatuses.size + selectedAssignments.size}
          </span>
        )}
        <span className="text-muted-text text-xs shrink-0">▾</span>
      </button>

      {open && (
        <div
          className="absolute top-full left-0 mt-1 z-50 bg-background border-2 border-border rounded-xl shadow-xl p-3 overflow-y-auto"
          style={{ width: dropdownWidth, maxHeight: 420 }}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-muted-text uppercase tracking-wide">Filter by Assignment</span>
            {hasFilter && (
              <button onClick={handleClearAll} className="text-xs text-teal-primary hover:underline">Clear all</button>
            )}
          </div>

          {/* Status quick-filters */}
          <div className="flex flex-col gap-0.5 mb-2">
            <button
              onClick={handleClearAll}
              className={`w-full text-left px-2 py-1.5 rounded-lg text-sm transition-colors ${!hasFilter ? 'bg-teal-light text-teal-primary font-semibold' : 'text-dark-text hover:bg-surface'}`}
            >
              All Assignments
            </button>
            {STATUS_OPTIONS.map(({ key, icon, label, iconCls }) => {
              const active = selectedStatuses.has(key)
              return (
                <button
                  key={key}
                  onClick={() => { onClearAssignments(); onToggleStatus(key) }}
                  className={`w-full text-left px-2 py-1.5 rounded-lg text-sm flex items-center gap-2 transition-colors ${active && selectedAssignments.size === 0 ? 'bg-teal-light text-teal-primary font-semibold' : 'text-dark-text hover:bg-surface'}`}
                >
                  <span className={`inline-flex w-6 h-5 items-center justify-center text-xs font-bold rounded shrink-0 ${iconCls}`}>{icon}</span>
                  {label}
                </button>
              )
            })}
          </div>

          {/* Divider */}
          <div className="border-t border-border mb-2" />

          {/* Search specific assignment */}
          <input
            type="text"
            placeholder="Search for a specific assignment…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="text-xs border border-border rounded-lg px-2 py-1 mb-2 bg-surface text-dark-text placeholder:text-muted-text/60 w-full"
          />

          <div className="flex flex-col gap-0.5">
            {visibleAssignments.map(item => (
              <button
                key={item.id}
                onClick={() => { onClearStatuses(); onToggleAssignment(item.id) }}
                className={`w-full text-left px-2 py-1.5 rounded-lg text-sm flex items-center gap-2 transition-colors ${selectedAssignments.has(item.id) ? 'bg-teal-light text-teal-primary font-semibold' : 'text-dark-text hover:bg-surface'}`}
              >
                <span className={`w-4 h-4 rounded border flex items-center justify-center text-xs shrink-0 ${selectedAssignments.has(item.id) ? 'bg-teal-primary border-teal-primary text-white' : 'border-border'}`}>
                  {selectedAssignments.has(item.id) ? '✓' : ''}
                </span>
                <span className="truncate">{item.name}</span>
              </button>
            ))}
            {visibleAssignments.length === 0 && (
              <p className="text-xs text-muted-text px-2 py-2">No matches</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default function GradebookGrid({ courseId, currentUserId, students, modules, assignments, submissions, overrides, myGroupCourseLevel, myGroupByModule, modulesWithWeeklyGroups, hasMyGroup }: Props) {
  const modulesStorageKey = `gradebook-modules-${courseId}`
  const [selectedModules, setSelectedModules] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(modulesStorageKey)
      if (saved) return new Set(JSON.parse(saved) as string[])
    } catch {}
    return new Set()
  })
  const [selectedStudents, setSelectedStudents] = useState<Set<string>>(new Set())
  const [selectedAssignments, setSelectedAssignments] = useState<Set<string>>(new Set())
  const [myGroupActive, setMyGroupActive] = useState(false)
  const [colWidths, setColWidths] = useState<Map<string, number>>(new Map())
  const [transposed, setTransposed] = useState(false)

  const [selectedStatuses, setSelectedStatuses] = useState<Set<StatusFilter>>(new Set())
  const toggleStatus = (s: StatusFilter) => setSelectedStatuses(prev => {
    const next = new Set(prev); next.has(s) ? next.delete(s) : next.add(s); return next
  })
  function getCellStatus(sub: GradebookSubmission | null, dueDate: string | null, submissionRequired?: boolean, isOptional?: boolean, excused?: boolean, extended?: boolean): StatusFilter {
    const isPastDue = dueDate ? localDate(dueDate) < todayLocal() : false
    if (!sub || sub.status === 'draft') {
      if (excused && submissionRequired !== false) return 'excused'
      // Extension still waiting on a submission (same rule as the student's Extended count)
      if (extended && !isPastDue) return 'extended'
      if (submissionRequired === false || isOptional) return 'not_yet_due'
      return isPastDue ? 'late_missing' : 'not_yet_due'
    }
    if (sub.status === 'submitted') return 'ungraded'
    if (sub.status === 'graded') return sub.grade === 'complete' ? 'complete' : 'needs_revision'
    return 'not_yet_due'
  }

  useEffect(() => {
    try { localStorage.setItem(modulesStorageKey, JSON.stringify([...selectedModules])) } catch {}
  }, [selectedModules])

  const weeklyModuleSet = new Set(modulesWithWeeklyGroups)

  const toggleModule = (id: string) => setSelectedModules(prev => {
    const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next
  })
  const toggleStudent = (id: string) => setSelectedStudents(prev => {
    const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next
  })
  const toggleAssignment = (id: string) => setSelectedAssignments(prev => {
    const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next
  })

  const getColWidth = (id: string) => colWidths.get(id) ?? DEFAULT_COL_WIDTH

  const startResize = useCallback((assignmentId: string, e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = colWidths.get(assignmentId) ?? DEFAULT_COL_WIDTH

    const onMouseMove = (e: MouseEvent) => {
      const newWidth = Math.max(MIN_COL_WIDTH, startWidth + e.clientX - startX)
      setColWidths(prev => new Map(prev).set(assignmentId, newWidth))
    }
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [colWidths])

  // Resolve "My Grading Group" student IDs based on selected week
  const myGroupStudentIds: Set<string> | null = (() => {
    if (!myGroupActive) return null
    if (selectedModules.size === 1) {
      const [moduleId] = selectedModules
      if (weeklyModuleSet.has(moduleId) && myGroupByModule[moduleId]) {
        return new Set(myGroupByModule[moduleId])
      }
    }
    return new Set(myGroupCourseLevel)
  })()

  const filteredStudents = myGroupActive && myGroupStudentIds
    ? students.filter(s => myGroupStudentIds.has(s.id))
    : selectedStudents.size === 0
    ? students
    : students.filter(s => selectedStudents.has(s.id))

  const filteredAssignments = assignments
    .filter(a => selectedModules.size === 0 || selectedModules.has(a.moduleId))
    .filter(a => selectedAssignments.size === 0 || selectedAssignments.has(a.id))
    .filter(a => !myGroupActive || !a.graderId || a.graderId === currentUserId)

  const submissionMap = new Map<string, GradebookSubmission>()
  for (const sub of submissions) {
    submissionMap.set(`${sub.assignment_id}_${sub.student_id}`, sub)
  }

  const overrideMap = new Map<string, GradebookOverride>()
  for (const o of overrides) {
    overrideMap.set(`${o.assignment_id}_${o.student_id}`, o)
  }

  function effectiveDueDate(assignmentId: string, studentId: string, globalDueDate: string | null): string | null {
    const o = overrideMap.get(`${assignmentId}_${studentId}`)
    if (o?.excused) return null
    return o?.due_date ?? globalDueDate
  }

  function extendedTo(assignmentId: string, studentId: string): string | null {
    const o = overrideMap.get(`${assignmentId}_${studentId}`)
    return o && !o.excused ? o.due_date : null
  }

  function hasExtension(assignmentId: string, studentId: string): boolean {
    return !!extendedTo(assignmentId, studentId)
  }

  function isExcused(assignmentId: string, studentId: string): boolean {
    return overrideMap.get(`${assignmentId}_${studentId}`)?.excused ?? false
  }

  const statusFilteredStudents = selectedStatuses.size === 0
    ? filteredStudents
    : filteredStudents.filter(student =>
        filteredAssignments.some(a =>
          selectedStatuses.has(getCellStatus(submissionMap.get(`${a.id}_${student.id}`) ?? null, effectiveDueDate(a.id, student.id, a.due_date), a.submission_required, a.is_optional, isExcused(a.id, student.id), hasExtension(a.id, student.id)))
        )
      )

  const statusFilteredAssignments = selectedStatuses.size === 0
    ? filteredAssignments
    : filteredAssignments.filter(a =>
        filteredStudents.some(student =>
          selectedStatuses.has(getCellStatus(submissionMap.get(`${a.id}_${student.id}`) ?? null, effectiveDueDate(a.id, student.id, a.due_date), a.submission_required, a.is_optional, isExcused(a.id, student.id), hasExtension(a.id, student.id)))
        )
      )

  const modulesWithAssignments = new Set(assignments.map(a => a.moduleId))
  const moduleItems = modules
    .filter(m => m.title && m.title.trim() && modulesWithAssignments.has(m.id))
    .map(m => ({ id: m.id, name: m.title }))
  const studentItems = students.map(s => ({ id: s.id, name: s.name }))
  const assignmentItems = assignments.map(a => ({ id: a.id, name: a.title }))

  return (
    <div>
      {/* Toolbar */}
      <div className="mb-4 flex items-center gap-3 flex-wrap">
        <MultiSelectDropdown
          label="Filter by week"
          allLabel="All Weeks"
          items={moduleItems}
          selected={selectedModules}
          onToggle={toggleModule}
          onClear={() => setSelectedModules(new Set())}
          dropdownWidth={500}
        />

        <MultiSelectDropdown
          label="Filter by student"
          allLabel="All Students"
          items={studentItems}
          selected={selectedStudents}
          onToggle={id => { setMyGroupActive(false); toggleStudent(id) }}
          onClear={() => { setSelectedStudents(new Set()); setMyGroupActive(false) }}
          searchable
          specialOption={hasMyGroup ? {
            label: 'My Grading Group',
            active: myGroupActive,
            onClick: () => { setMyGroupActive(true); setSelectedStudents(new Set()) },
          } : undefined}
        />

        <AssignmentFilterDropdown
          assignments={assignmentItems}
          selectedAssignments={selectedAssignments}
          onToggleAssignment={toggleAssignment}
          onClearAssignments={() => setSelectedAssignments(new Set())}
          selectedStatuses={selectedStatuses}
          onToggleStatus={toggleStatus}
          onClearStatuses={() => setSelectedStatuses(new Set())}
          dropdownWidth={600}
        />

        <span className="text-xs text-muted-text">{filteredAssignments.length} assignments · {filteredStudents.length} students</span>
      </div>

      <div className="overflow-x-auto border border-border rounded-xl">
        {!transposed ? (
          /* ── Default: students as rows, assignments as columns ── */
          <table className="border-collapse text-sm" style={{ tableLayout: 'fixed' }}>
            <thead>
              <tr className="bg-surface">
                <th
                  className="sticky left-0 z-30 bg-surface border-b border-r border-border px-3 py-2 text-left align-middle"
                  style={{ width: NAME_COL_WIDTH, minWidth: NAME_COL_WIDTH }}
                >
                  <button
                    onClick={() => setTransposed(true)}
                    title="Switch to assignments-as-rows view"
                    className="text-xs font-semibold text-muted-text uppercase tracking-wide hover:text-teal-primary transition-colors flex items-center gap-1"
                  >
                    Student <span className="text-[10px] opacity-60">⇄</span>
                  </button>
                </th>
                {statusFilteredAssignments.map(a => {
                  const w = getColWidth(a.id)
                  return (
                    <th
                      key={a.id}
                      className="relative border-b border-r border-border/60 bg-surface text-left align-top"
                      style={{ width: w, minWidth: MIN_COL_WIDTH }}
                    >
                      <div className="px-2 pt-3 pb-2" style={{ width: w - 8 }}>
                        {a.weekNumber != null && (
                          <span className="text-[10px] text-muted-text/70 font-normal block leading-none mb-1">W{a.weekNumber}</span>
                        )}
                        <Link
                          href={`/instructor/courses/${courseId}/assignments/${a.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-normal tracking-tight text-dark-text block break-words hover:text-teal-primary hover:underline"
                          title={`${a.title}${a.is_optional ? ' · Optional' : ''}${a.due_date ? ` · Due ${new Date(a.due_date).toLocaleDateString()}` : ''} · Click to edit`}
                        >
                          {a.title}
                        </Link>
                        {a.is_optional && (
                          <span className="text-[10px] text-teal-primary font-semibold block leading-none mt-1">Optional</span>
                        )}
                      </div>
                      <div
                        onMouseDown={(e) => startResize(a.id, e)}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-teal-primary/30 transition-colors"
                      />
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {statusFilteredStudents.map((student, i) => (
                <tr key={student.id} className={i % 2 === 0 ? '' : 'bg-surface/30'}>
                  <td
                    className="sticky left-0 z-10 border-b border-r border-border px-3 py-2.5 text-sm truncate bg-background"
                    style={{ width: NAME_COL_WIDTH, minWidth: NAME_COL_WIDTH }}
                  >
                    <a
                      href={`/instructor/courses/${courseId}/roster/${student.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-teal-primary hover:underline font-medium"
                    >
                      {student.name}
                    </a>
                  </td>
                  {statusFilteredAssignments.map(a => (
                    <GradebookCell
                      key={a.id}
                      courseId={courseId}
                      assignmentId={a.id}
                      studentId={student.id}
                      submission={submissionMap.get(`${a.id}_${student.id}`) ?? null}
                      dueDate={effectiveDueDate(a.id, student.id, a.due_date)}
                      submissionRequired={a.submission_required}
                      isOptional={a.is_optional}
                      excused={isExcused(a.id, student.id)}
                      extendedTo={extendedTo(a.id, student.id)}
                      currentUserId={currentUserId}
                    />
                  ))}
                </tr>
              ))}
              {statusFilteredStudents.length === 0 && (
                <tr>
                  <td colSpan={statusFilteredAssignments.length + 1} className="px-6 py-10 text-center text-sm text-muted-text">
                    {students.length === 0 ? 'No students enrolled' : 'No students match your filter'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          /* ── Transposed: assignments as rows, students as columns ── */
          <table className="border-collapse text-sm" style={{ tableLayout: 'fixed' }}>
            <thead>
              <tr className="bg-surface">
                <th
                  className="sticky left-0 z-30 bg-surface border-b border-r border-border px-3 py-2 text-left align-middle"
                  style={{ width: ASSIGNMENT_ROW_COL_WIDTH, minWidth: ASSIGNMENT_ROW_COL_WIDTH }}
                >
                  <button
                    onClick={() => setTransposed(false)}
                    title="Switch to students-as-rows view"
                    className="text-xs font-semibold text-muted-text uppercase tracking-wide hover:text-teal-primary transition-colors flex items-center gap-1"
                  >
                    Assignment <span className="text-[10px] opacity-60">⇄</span>
                  </button>
                </th>
                {statusFilteredStudents.map(student => {
                  const w = getColWidth(`s_${student.id}`)
                  return (
                    <th
                      key={student.id}
                      className="relative border-b border-r border-border/60 bg-surface text-left align-bottom"
                      style={{ width: w, minWidth: MIN_COL_WIDTH }}
                    >
                      <div className="px-2 pt-2 pb-2" style={{ width: w - 8 }}>
                        <a
                          href={`/instructor/courses/${courseId}/roster/${student.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-teal-primary block truncate hover:underline"
                        >
                          {student.name}
                        </a>
                      </div>
                      <div
                        onMouseDown={(e) => startResize(`s_${student.id}`, e)}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-teal-primary/30 transition-colors"
                      />
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {statusFilteredAssignments.map((a, i) => (
                <tr key={a.id} className={i % 2 === 0 ? '' : 'bg-surface/30'}>
                  <td
                    className="sticky left-0 z-10 border-b border-r border-border px-3 py-2.5 bg-background"
                    style={{ width: ASSIGNMENT_ROW_COL_WIDTH, minWidth: ASSIGNMENT_ROW_COL_WIDTH }}
                  >
                    {a.weekNumber != null && (
                      <span className="text-[10px] text-muted-text/70 block leading-none mb-0.5">W{a.weekNumber}</span>
                    )}
                    <Link
                      href={`/instructor/courses/${courseId}/assignments/${a.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-dark-text break-words hover:text-teal-primary hover:underline"
                      title={`${a.title}${a.is_optional ? ' · Optional' : ''}${a.due_date ? ` · Due ${new Date(a.due_date).toLocaleDateString()}` : ''} · Click to edit`}
                    >
                      {a.title}
                    </Link>
                    {a.is_optional && (
                      <span className="text-[10px] text-teal-primary font-semibold block leading-none mt-0.5">Optional</span>
                    )}
                  </td>
                  {statusFilteredStudents.map(student => (
                    <GradebookCell
                      key={student.id}
                      courseId={courseId}
                      assignmentId={a.id}
                      studentId={student.id}
                      submission={submissionMap.get(`${a.id}_${student.id}`) ?? null}
                      dueDate={effectiveDueDate(a.id, student.id, a.due_date)}
                      submissionRequired={a.submission_required}
                      isOptional={a.is_optional}
                      excused={isExcused(a.id, student.id)}
                      extendedTo={extendedTo(a.id, student.id)}
                      currentUserId={currentUserId}
                    />
                  ))}
                </tr>
              ))}
              {statusFilteredAssignments.length === 0 && (
                <tr>
                  <td colSpan={statusFilteredStudents.length + 1} className="px-6 py-10 text-center text-sm text-muted-text">
                    No published assignments match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

    </div>
  )
}
