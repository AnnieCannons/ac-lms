"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { getInstructorUsers } from "@/lib/people-actions";
import Modal from "./Modal";
import DatePickerField from "./DatePickerField";
import ReadinessInstructorsPicker from "./ReadinessInstructorsPicker";
import ReadinessChannelSelect from "./ReadinessChannelSelect";

type Stats = {
  modules: number;
  days: number;
  assignments: number;
  resources: number;
  checklistItems: number;
  quizzes: number;
  datesShifted: boolean;
};

type InstructorOption = { id: string; name: string | null; email: string };

function deriveCode(code: string | null): string {
  if (!code) return "";
  const match = code.match(/^(.*)-(\d+)$/);
  return match ? `${match[1]}-${parseInt(match[2]) + 1}` : `${code}-2`;
}

export default function DuplicateCourseButton({
  courseId,
  courseName,
  courseCode,
  courseStartDate,
  currentUserId,
  readinessInstructorIds,
  readinessSlackChannel,
}: {
  courseId: string;
  courseName: string;
  courseCode: string | null;
  courseStartDate: string | null;
  currentUserId: string;
  readinessInstructorIds: string[];
  readinessSlackChannel: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [sourceStart, setSourceStart] = useState("");
  const [startDate, setStartDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);

  const [instructors, setInstructors] = useState<InstructorOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loadingInstructors, setLoadingInstructors] = useState(false);
  const [readinessIds, setReadinessIds] = useState<Set<string>>(new Set());
  const [readinessChannel, setReadinessChannel] = useState("");

  const handleOpen = async () => {
    setName(`Copy of ${courseName}`);
    setCode(deriveCode(courseCode));
    setSourceStart(courseStartDate ?? "");
    setStartDate("");
    setError(null);
    setStats(null);
    setReadinessIds(new Set(readinessInstructorIds));
    setReadinessChannel(readinessSlackChannel ?? "");
    setOpen(true);

    setLoadingInstructors(true);
    const list = await getInstructorUsers();
    setInstructors(list);
    setSelectedIds(new Set([currentUserId]));
    setLoadingInstructors(false);
  };

  const handleClose = () => {
    if (!submitting) setOpen(false);
  };

  const toggleInstructor = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const res = await fetch("/api/courses/duplicate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceCourseId: courseId,
        newName: name.trim(),
        newCode: code.trim(),
        sourceStartDate: sourceStart || null,
        newStartDate: startDate || null,
        instructorIds: Array.from(selectedIds),
        readinessInstructorIds: Array.from(readinessIds),
        readinessSlackChannel: readinessChannel || null,
      }),
    });

    const json = await res.json();

    if (!res.ok) {
      setError(json.error ?? "Something went wrong.");
      setSubmitting(false);
      return;
    }

    setStats(json.stats);
    setSubmitting(false);
    setTimeout(() => {
      router.push(`/instructor/courses/${json.newCourseId}`);
    }, 1800);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="text-xs text-muted-text hover:text-teal-primary transition-colors shrink-0"
      >
        Duplicate
      </button>

      {open && (
        <Modal title="Duplicate Course" onClose={handleClose} maxWidth="max-w-md">
          {stats ? (
            <div className="flex flex-col gap-3 text-center py-4">
              <div className="text-4xl">✓</div>
              <h3 className="text-lg font-bold text-dark-text">Course duplicated!</h3>
              <p className="text-sm text-muted-text">
                {stats.modules} modules · {stats.days} days · {stats.assignments} assignments
                <br />
                {stats.checklistItems} checklist items · {stats.resources} resources · {stats.quizzes} quizzes
              </p>
              {stats.datesShifted && (
                <p className="text-xs text-teal-primary font-medium">
                  Due dates shifted to match new start date.
                </p>
              )}
              <p className="text-sm text-muted-text mt-2">Redirecting to new course…</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-5">
              <div>
                <label className="block text-sm font-medium text-dark-text mb-1">Course Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full border border-border rounded-lg px-3 py-2.5 text-sm text-dark-text focus:outline-none focus:ring-2 focus:ring-teal-primary bg-background"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-dark-text mb-1">Course Code</label>
                <input
                  type="text"
                  required
                  value={code}
                  onChange={e => setCode(e.target.value)}
                  className="w-full border border-border rounded-lg px-3 py-2.5 text-sm text-dark-text focus:outline-none focus:ring-2 focus:ring-teal-primary bg-background"
                />
              </div>

              <div className="flex flex-col gap-4 bg-background rounded-xl border border-border p-4">
                <p className="text-xs font-semibold text-muted-text uppercase tracking-wide">Date Shifting <span className="normal-case font-normal">(required)</span></p>
                <div>
                  <DatePickerField label="Original Start Date *" value={sourceStart} onChange={setSourceStart} />
                  <p className="text-xs text-muted-text mt-1">When did the original course start?</p>
                </div>
                <div>
                  <DatePickerField label="New Start Date *" value={startDate} onChange={setStartDate} dropUp />
                  <p className="text-xs text-muted-text mt-1">
                    Every due date shifts by the difference between the two dates. Pick the same weekday as the original start so due dates keep their weekday.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-dark-text mb-2">Assign Instructors</label>
                {loadingInstructors ? (
                  <p className="text-sm text-muted-text">Loading…</p>
                ) : (
                  <div className="max-h-40 overflow-y-auto flex flex-col gap-1 border border-border rounded-lg p-2">
                    {instructors.map(inst => (
                      <label key={inst.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-border/20 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(inst.id)}
                          onChange={() => toggleInstructor(inst.id)}
                          className="accent-teal-primary"
                        />
                        <span className="text-sm text-dark-text">{inst.name ?? inst.email}</span>
                        {inst.name && <span className="text-xs text-muted-text">{inst.email}</span>}
                      </label>
                    ))}
                    {instructors.length === 0 && (
                      <p className="text-sm text-muted-text px-2 py-1">No instructors found.</p>
                    )}
                  </div>
                )}
                <p className="text-xs text-muted-text mt-1">Selected instructors will be enrolled in the new course.</p>
              </div>

              <ReadinessInstructorsPicker
                options={instructors}
                selected={readinessIds}
                onChange={setReadinessIds}
                loading={loadingInstructors}
              />

              <ReadinessChannelSelect value={readinessChannel} onChange={setReadinessChannel} />

              <p className="text-xs text-muted-text -mt-3">
                The weekly readiness score starts off on the new course. Turn it on in Edit Dates once the Airtable Course Name is set.
              </p>

              {error && (
                <div className="bg-red-50 text-red-600 text-sm rounded-lg px-4 py-3">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={submitting}
                  className="text-sm text-muted-text hover:text-dark-text transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !name.trim() || !code.trim() || !sourceStart || !startDate}
                  className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {submitting ? "Duplicating…" : "Duplicate Course →"}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
