"use client";

import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import MarkdownContent, { PlainTextContent } from "@/components/ui/MarkdownContent";
import FileUpload from "@/components/ui/FileUpload";
import { toggleStudentChecklistItem } from "@/lib/checklist-actions";
import SubmissionComments, { type CommentEntry } from "@/components/ui/SubmissionComments";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { normalizeUrl } from "@/lib/url";
import { saveSubmission } from "@/lib/submission-actions";
import { parseFileUrls, serializeFileUrls, submissionFileHref, submissionFileName } from "@/lib/submission-files";
import { saveConfidenceRatings } from "@/lib/confidence-tracker-actions";
import ConfidenceRatingPrompt from "@/components/ui/ConfidenceRatingPrompt";
import ConfidenceKudos, { type KudosDisplayItem } from "@/components/ui/ConfidenceKudos";
import GoalMetCelebration, { type CelebrationDisplayItem } from "@/components/ui/GoalMetCelebration";
import type { ConfidenceSkillWithStatus } from "@/lib/confidence-tracker-actions";
import type { GoalState, StudyPlan, ConfidenceGoalInput } from "@/lib/confidence-tracker-validation";
import { isOptionalClosed } from "@/lib/date-utils";

const MAX_SUBMISSION_FILES = 10;

const noopSubscribe = () => () => {};



type SubmissionType = "text" | "link" | "file";
type SubmissionStatus = "draft" | "submitted" | "graded";
type Mode = "view" | "confirm-resubmit" | "edit";

type ChecklistItem = {
  id: string;
  text: string;
  description: string | null;
  required?: boolean;
};

type Submission = {
  id: string;
  submission_type: SubmissionType;
  content: string | null;
  status: SubmissionStatus;
  grade: 'complete' | 'incomplete' | null;
  submitted_at: string;
  student_comment?: string | null;
};

type HistoryEntry = {
  id: string;
  submission_type: SubmissionType;
  content: string | null;
  submitted_at: string;
};

function isImageUrl(url: string | null): boolean {
  if (!url) return false
  return /\.(png|jpe?g|gif|webp|svg|avif)(\?.*)?$/i.test(url)
}

// Stable default -- SubmissionComments resyncs whenever this prop's identity changes
const NO_COMMENTS: CommentEntry[] = [];

export default function SubmissionForm({
  assignmentId,
  studentId,
  courseId,
  existingSubmission,
  initialHistory,
  confidenceSkills,
  checklistItems,
  initialChecked,
  instructorResponseMap,
  isObserver,
  isStudentPreview,
  viewingAs,
  initialComments = NO_COMMENTS,
  currentUserName = 'Student',
  currentUserRole = 'student',
  optionalClosesOn = null,
}: {
  assignmentId: string;
  studentId: string;
  courseId: string;
  existingSubmission: Submission | null;
  initialHistory: HistoryEntry[];
  confidenceSkills: ConfidenceSkillWithStatus[];
  checklistItems?: ChecklistItem[];
  initialChecked?: Record<string, boolean>;
  instructorResponseMap?: Map<string, boolean>;
  isObserver?: boolean;
  isStudentPreview?: boolean;
  /** Set while an admin views a student's pages: shows the student's work, read-only */
  viewingAs?: string;
  initialComments?: CommentEntry[];
  currentUserName?: string;
  currentUserRole?: string;
  /** Effective due date of an optional assignment; submissions close after it passes. */
  optionalClosesOn?: string | null;
}) {
  const [saved, setSaved] = useState<Submission | null>(existingSubmission);
  const [mode, setMode] = useState<Mode>(existingSubmission ? "view" : "edit");
  const [history, setHistory] = useState<HistoryEntry[]>(initialHistory);

  // Browser timezone on the client; null during SSR/hydration, where isOptionalClosed falls back
  // to the latest timezone on earth so the server never shows it closed early
  const browserTz = useSyncExternalStore(noopSubscribe, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => null);
  const closed = isOptionalClosed(optionalClosesOn, browserTz);
  const locked = !!isObserver || !!viewingAs || closed;

  const hasChecklist = !!checklistItems && checklistItems.length > 0;
  const [checked, setChecked] = useState<Record<string, boolean>>(initialChecked ?? {});
  const requiredItems = checklistItems?.filter(i => i.required !== false) ?? [];
  const allChecked = !hasChecklist || requiredItems.every(item => checked[item.id]);

  const toggleCheck = async (id: string) => {
    const next = !checked[id];
    setChecked(prev => ({ ...prev, [id]: next }));
    const result = await toggleStudentChecklistItem(id, studentId, next);
    if (result?.error) {
      setChecked(prev => ({ ...prev, [id]: !next }));
    }
  };

  // Form fields (only relevant in edit mode)
  const [tab, setTab] = useState<SubmissionType>(existingSubmission?.submission_type ?? "link");
  const [linkContent, setLinkContent] = useState("");
  const [textContent, setTextContent] = useState("");
  const [fileUrls, setFileUrls] = useState<string[]>([]);

  const [previewMd, setPreviewMd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showRatingPrompt = confidenceSkills.length > 0 && initialHistory.length === 0 && (!saved || saved.status === 'draft');
  const ratingStorageKey = `confidence-ratings:${studentId}:${assignmentId}`;
  const goalStorageKey = `confidence-goals:${studentId}:${assignmentId}`;
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [goals, setGoals] = useState<Record<string, GoalState>>({});
  const [ratingError, setRatingError] = useState<string | null>(null);
  // One-time Phase 5 kudos for this submission; component-local on purpose (never persisted).
  const [kudos, setKudos] = useState<KudosDisplayItem[]>([]);
  // One-time Phase 6 celebration (goal reached, or a skill rated 10); likewise component-local and never replayed.
  const [celebrations, setCelebrations] = useState<CelebrationDisplayItem[]>([]);

  // Hydrate from sessionStorage after mount, not during the initial render — reading it
  // in a lazy useState initializer would make the client's first render diverge from the
  // server-rendered HTML (which has no access to sessionStorage), causing a hydration
  // mismatch on whichever rating was previously selected.
  useEffect(() => {
    if (!showRatingPrompt) return;
    try {
      const stored = sessionStorage.getItem(ratingStorageKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing from an external system (sessionStorage) on mount, not deriving state from props
      if (stored) setRatings(JSON.parse(stored));
      const storedGoals = sessionStorage.getItem(goalStorageKey);
      if (storedGoals) setGoals(JSON.parse(storedGoals));
    } catch { /* sessionStorage unavailable — ratings/goals just won't survive navigation */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally mount-only
  }, []);

  const handleRatingChange = (skillId: string, rating: number | null) => {
    setRatings(prev => {
      const next = { ...prev };
      if (rating === null) {
        delete next[skillId];
      } else {
        next[skillId] = rating;
      }
      try { sessionStorage.setItem(ratingStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const handleGoalChange = (skillId: string, patch: Partial<GoalState> | null) => {
    setGoals(prev => {
      const next = { ...prev };
      if (patch === null) {
        delete next[skillId];
      } else {
        const defaults: GoalState = { goal: null, targetDate: '', studyPlan: [], studyPlanOther: '' };
        next[skillId] = { ...(next[skillId] ?? defaults), ...patch };
      }
      try { sessionStorage.setItem(goalStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  // The one place in this feature where something blocks Submit — every other
  // confidence-tracker input (Phase 2's ratings, a goal itself) is best-effort/optional,
  // but once a numeric goal is set, its target date + study plan are required alongside
  // it.
  const isGoalIncomplete = Object.values(goals).some(g =>
    g.goal != null &&
    (!g.targetDate || g.studyPlan.length === 0 || (g.studyPlan.includes('other') && !g.studyPlanOther.trim()))
  );

  const clearStoredConfidenceData = () => {
    try {
      sessionStorage.removeItem(ratingStorageKey);
      sessionStorage.removeItem(goalStorageKey);
    } catch { /* ignore */ }
  };

  const getContent = () => {
    if (tab === "link") return linkContent.trim();
    if (tab === "text") return textContent.trim();
    return fileUrls.length > 0 ? serializeFileUrls(fileUrls) : "";
  };

  const hasContent = tab === "link"
    ? linkContent.trim().length > 0
    : tab === "text"
      ? textContent.trim().length > 0
      : fileUrls.length > 0;

  const [commentText, setCommentText] = useState('');
  useUnsavedChanges((mode === 'edit' && hasContent) || commentText.trim().length > 0);

  const clearForm = () => {
    setLinkContent("");
    setTextContent("");
    setFileUrls([]);
    setError(null);
  };

  const editDraft = () => {
    const backup = saved?.status === "draft" ? readBackup() : null;
    if (backup) {
      setTab(backup.tab);
      setLinkContent(backup.link);
      setTextContent(backup.text);
    } else if (saved) {
      setTab(saved.submission_type)
      if (saved.submission_type === "link") setLinkContent(saved.content ?? "")
      else if (saved.submission_type === "text") setTextContent(saved.content ?? "")
      else setFileUrls(parseFileUrls(saved.content))
    }
    setError(null)
    setMode("edit")
  };

  // ── Auto-save ──
  // Typed link/text is (1) mirrored to localStorage on every change, so a refresh, closed tab or
  // failed request can't lose it, and (2) saved to the server as a draft ~2s after typing stops.
  // The server save only runs for a brand-new submission or an existing draft: autosaving over a
  // submitted/graded one would flip it back to "draft" while the student is just editing a resubmission.
  const backupKey = `submission-backup:${studentId}:${assignmentId}`;
  type Backup = { tab: SubmissionType; link: string; text: string };
  const readBackup = (): Backup | null => {
    try {
      const raw = localStorage.getItem(backupKey);
      if (!raw) return null;
      const b = JSON.parse(raw) as Backup;
      return b && (b.link || b.text) ? b : null;
    } catch { return null; }
  };
  const clearBackup = () => { try { localStorage.removeItem(backupKey); } catch { /* ignore */ } };

  const savedRef = useRef(saved);
  const contentRef = useRef("");
  const autosaveInFlight = useRef<Promise<void> | null>(null);
  const autosaveEpoch = useRef(0);
  const manualSaveActive = useRef(false);
  const [autosaveState, setAutosaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  useEffect(() => { savedRef.current = saved; }, [saved]);

  // Restore an unsaved backup into a fresh form (once, after mount — localStorage isn't available during SSR)
  useEffect(() => {
    if (mode !== "edit" || isStudentPreview) return;
    const b = readBackup();
    if (!b) return;
    /* eslint-disable react-hooks/set-state-in-effect -- syncing from an external system (localStorage) on mount */
    setTab(b.tab);
    setLinkContent(b.link);
    setTextContent(b.text);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally mount-only
  }, []);

  useEffect(() => {
    if (mode !== "edit" || isStudentPreview || locked || tab === "file") return;
    const content = tab === "link" ? linkContent.trim() : textContent.trim();
    contentRef.current = content;
    if (!content) { clearBackup(); return; }
    try { localStorage.setItem(backupKey, JSON.stringify({ tab, link: linkContent, text: textContent })); } catch { /* ignore */ }

    const current = savedRef.current;
    if (current && current.status !== "draft") return; // never autosave over a submitted/graded submission
    if (tab === "link" && !content.startsWith("http")) return;
    if (current?.content === content && current.submission_type === tab) return;

    const timer = setTimeout(() => {
      if (autosaveInFlight.current || manualSaveActive.current) return; // the next keystroke reschedules
      const epoch = autosaveEpoch.current;
      const base = savedRef.current;
      setAutosaveState("saving");
      const run = (async () => {
        try {
          const result = await saveSubmission(
            assignmentId, "draft", content, tab,
            base?.id ?? null, base?.submitted_at ?? null, null, true,
          );
          // A manual save/submit started meanwhile owns the state now
          if (epoch !== autosaveEpoch.current) return;
          if (result.error || !result.data) { setAutosaveState("failed"); return; }
          setSaved(result.data as Submission);
          savedRef.current = result.data as Submission;
          setAutosaveState("saved");
          if (contentRef.current === content) clearBackup();
        } catch {
          if (epoch === autosaveEpoch.current) setAutosaveState("failed");
        } finally {
          autosaveInFlight.current = null;
        }
      })();
      autosaveInFlight.current = run;
    }, 2000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reruns on content/tab/mode; the rest are stable or read via refs
  }, [mode, tab, linkContent, textContent, locked, isStudentPreview]);

  const doSave = async (status: "draft" | "submitted", content: string, type: SubmissionType): Promise<Submission | null> => {
    if (isStudentPreview) return null;
    if (!content) {
      setError("Please enter your submission before saving.");
      return null;
    }
    if (type === "link" && !content.startsWith("http")) {
      setError("Please enter a valid URL starting with http:// or https://");
      return null;
    }

    setError(null);
    setSubmitting(true);
    manualSaveActive.current = true; // a pending autosave timer must not fire alongside this save

    try {
      // Let any autosave finish first so it can't land after (and overwrite) this save
      autosaveEpoch.current++;
      await autosaveInFlight.current;
      const current = savedRef.current ?? saved;
      const result = await saveSubmission(
        assignmentId,
        status,
        content,
        type,
        current?.id ?? null,
        current?.submitted_at ?? null,
        status === 'submitted' ? (Intl.DateTimeFormat().resolvedOptions().timeZone ?? null) : null,
      );

      if (result.error) {
        setError(`Failed to save: ${result.error}`);
        return null;
      }

      const newSaved = result.data as Submission;
      setSaved(newSaved);
      savedRef.current = newSaved;
      clearBackup();
      setAutosaveState("idle");

      if (status === "submitted" && result.historyEntry) {
        setHistory(prev => [result.historyEntry as HistoryEntry, ...prev]);
      }

      return newSaved;
    } catch {
      setError("Failed to save: network error. Please check your connection and try again.");
      return null;
    } finally {
      manualSaveActive.current = false;
      setSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    const content = getContent();
    const newSaved = await doSave("submitted", content, tab);
    if (newSaved) {
      if (showRatingPrompt) {
        const entries = Object.entries(ratings).map(([skillId, rating]) => {
          const g = goals[skillId];
          const goal: ConfidenceGoalInput | undefined =
            g?.goal == null
              ? undefined
              : {
                  goal: g.goal,
                  targetDate: g.targetDate,
                  studyPlan: g.studyPlan as StudyPlan[],
                  studyPlanOther: g.studyPlan.includes('other') ? g.studyPlanOther : undefined,
                };
          return { skillId, rating, goal };
        });
        if (entries.length > 0) {
          const { error: ratingSaveError, kudos: kudosItems, celebrations: celebrationItems } = await saveConfidenceRatings(assignmentId, entries);
          if (ratingSaveError) {
            setRatingError("Your assignment was submitted, but we couldn't save your confidence rating(s) or goal due to an error — please let your instructor know.");
          } else {
            // A rise to 10 is celebrated instead (the server leaves it out of the kudos), so each skill gets one message.
            setKudos(
              (kudosItems ?? []).flatMap(k => {
                const skill = confidenceSkills.find(s => s.id === k.skillId);
                return skill ? [{ skillName: skill.name, from: k.from, to: k.to }] : [];
              })
            );
          }
          if (!ratingSaveError && celebrationItems && celebrationItems.length > 0) {
            setCelebrations(
              celebrationItems.flatMap(c => {
                const skill = confidenceSkills.find(s => s.id === c.skillId);
                return skill ? [{ ...c, skillName: skill.name }] : [];
              })
            );
          }
        }
        clearStoredConfidenceData();
      }
      clearForm();
      setMode("view");
    }
  };

  const handleDraft = async () => {
    const content = getContent();
    const result = await doSave("draft", content, tab);
    if (result) {
      clearForm();
      setMode("view");
    }
  };

  const handleResubmitSame = async () => {
    if (!saved?.content || !saved?.submission_type) return;
    const result = await doSave("submitted", saved.content, saved.submission_type);
    if (result) setMode("view");
  };

  const handleResubmitNew = () => {
    setTab(saved?.submission_type ?? "link");
    clearForm();
    setMode("edit");
  };

  const isGraded = saved?.status === "graded";
  const canResubmit = !isGraded || saved?.grade === "incomplete";

  return (
    <>
    {isStudentPreview && (
      <div className="status-late-badge border rounded-xl px-4 py-3 text-sm">
        Assignment submission is disabled in Student View.
      </div>
    )}
    {viewingAs && (
      <div className="bg-surface border border-border rounded-xl px-4 py-3 text-sm text-muted-text">
        Viewing as {viewingAs} — read-only. You&apos;re seeing their submission and comments exactly as they do.
      </div>
    )}
    {isObserver && !viewingAs && (
      <div className="status-late-badge border rounded-xl px-4 py-3 text-sm">
        You&apos;re currently on leave. Your submitted work is visible below, but submissions are paused.
      </div>
    )}
    {closed && !isObserver && !viewingAs && (
      <div className="bg-surface border border-border rounded-xl px-4 py-3 text-sm text-muted-text">
        This optional assignment is closed — the due date has passed{saved?.status === 'submitted' || saved?.status === 'graded' ? '' : ', so it no longer accepts submissions'}.
      </div>
    )}
    {hasChecklist && (
      <div className="bg-surface rounded-2xl border border-border p-4 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-xs font-semibold text-muted-text uppercase tracking-wide">Checklist</p>
            {instructorResponseMap && instructorResponseMap.size > 0 && (
              <p className="text-xs text-muted-text mt-0.5">Your self-check · Instructor review</p>
            )}
          </div>
          <span className="text-xs text-muted-text">
            {requiredItems.filter(i => checked[i.id]).length}/{requiredItems.length} required checked
          </span>
        </div>
        <ul className="flex flex-col gap-3">
          {checklistItems!.map(item => {
            const isBonus = item.required === false;
            const instructorValue = instructorResponseMap?.get(item.id);
            const instructorChecked = instructorValue === true;
            const instructorFailed = instructorValue === false;
            return (
              <li key={item.id}>
                <div className={`flex items-start gap-3 w-full ${instructorFailed ? 'status-missing-card rounded-xl px-3 py-2 -mx-1 border' : instructorChecked ? 'bg-teal-light/20 rounded-xl px-3 py-2 -mx-1' : ''}`}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={!!checked[item.id]}
                    onClick={() => !locked && toggleCheck(item.id)}
                    className={`flex items-start gap-3 flex-1 text-left group ${locked ? 'pointer-events-none opacity-60' : ''}`}
                  >
                    <span aria-hidden="true" className={`w-4 h-4 mt-0.5 rounded border shrink-0 flex items-center justify-center transition-colors ${
                      checked[item.id]
                        ? "bg-teal-primary border-teal-primary"
                        : "border-muted-text group-hover:border-teal-primary"
                    }`}>
                      {checked[item.id] && (
                        <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 10 8" fill="none">
                          <path d="M1 4l3 3 5-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </span>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className={`text-sm transition-colors ${checked[item.id] ? "text-muted-text line-through" : "text-dark-text"}`}>
                          {item.text}
                        </p>
                        {isBonus && (
                          <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-600 border border-amber-300">
                            Bonus
                          </span>
                        )}
                      </div>
                      {item.description && (
                        <p className="text-xs text-muted-text mt-0.5">{item.description}</p>
                      )}
                    </div>
                  </button>
                  {/* Instructor verdict badge */}
                  {instructorChecked && (
                    <span className="shrink-0 mt-0.5 flex items-center gap-1 text-xs font-semibold text-teal-primary">
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 12 12" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M2 6l3 3 5-5" />
                      </svg>
                      Approved
                    </span>
                  )}
                  {instructorFailed && (
                    <span className="shrink-0 mt-0.5 flex items-center gap-1 text-xs font-semibold text-red-500">
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 12 12" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M2 2l8 8M10 2l-8 8" />
                      </svg>
                      Revise
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted-text mt-4">
          Check off items as you complete them — your instructor will confirm each when grading.
        </p>
      </div>
    )}
    <div className="bg-surface rounded-2xl border border-border p-4 sm:p-6 flex flex-col gap-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-muted-text uppercase tracking-wide">Turn In</p>
        {saved && (
          <span aria-live="polite" className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
            saved.grade === "complete"   ? "status-complete-btn border" :
            saved.grade === "incomplete" ? "status-revision-btn border" :
            saved.status === "submitted" ? "bg-teal-light text-teal-primary border border-teal-primary" :
            saved.status === "graded"    ? "bg-purple-100 text-purple-primary" :
                                           "status-draft-badge"
          }`}>
            {saved.grade === "complete"   ? "Complete ✓" :
             saved.grade === "incomplete" ? "Needs Revision" :
             saved.status === "submitted" ? "Turned in" :
             saved.status === "graded"    ? "Graded" : "Draft saved"}
          </span>
        )}
      </div>

      {ratingError && (
        <p role="alert" aria-live="assertive" className="text-xs text-amber-700 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">
          {ratingError}
        </p>
      )}

      <GoalMetCelebration items={celebrations} onDismiss={() => setCelebrations([])} />

      <ConfidenceKudos items={kudos} onDismiss={() => setKudos([])} />

      {/* ── VIEW MODE: show submitted content ── */}
      {mode === "view" && saved && (
        <>
          <div className="bg-background rounded-xl border border-border p-4 flex flex-col gap-2">
            <p className="text-xs text-muted-text">
              {saved.status === "graded" ? "Graded" : saved.status === "submitted" ? "Submitted" : "Draft saved"}
              {" · "}
              {new Date(saved.submitted_at).toLocaleDateString("en-US", {
                month: "short", day: "numeric", year: "numeric",
                hour: "numeric", minute: "2-digit",
              })}
            </p>
            {!saved.content ? (
              <p className="text-sm text-muted-text italic">No submission content — graded by instructor.</p>
            ) : saved.submission_type === "file" ? (
              <div className="flex flex-wrap gap-2">
                {parseFileUrls(saved.content).map((url, i) => (
                  isImageUrl(url) ? (
                    <a key={i} href={submissionFileHref(url)} target="_blank" rel="noopener noreferrer" className="block w-fit">
                      <img
                        src={submissionFileHref(url)}
                        alt="Submitted file"
                        className="max-h-48 max-w-full rounded-lg border border-border object-contain hover:opacity-90 transition-opacity"
                      />
                    </a>
                  ) : (
                    <a
                      key={i}
                      href={submissionFileHref(url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-teal-primary underline break-all"
                    >
                      {submissionFileName(url)}
                    </a>
                  )
                ))}
              </div>
            ) : saved.submission_type === "link" ? (
              <a
                href={normalizeUrl(saved.content)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-teal-primary underline break-all"
              >
                {saved.content}
              </a>
            ) : (
              <PlainTextContent content={saved.content} />
            )}
          </div>

          {saved?.grade === "incomplete" && (
            <p className="text-sm text-red-500">
              Your instructor has requested revisions. Review their feedback and resubmit when ready.
            </p>
          )}
          {!locked && canResubmit && (
            <button
              type="button"
              onClick={() => saved?.status === 'draft' || saved?.submission_type !== 'link' ? editDraft() : setMode("confirm-resubmit")}
              className={saved?.status === 'draft'
                ? "text-sm text-muted-text hover:text-dark-text transition-colors w-fit"
                : "text-sm font-semibold px-4 py-2 rounded-full border border-border text-dark-text hover:border-teal-primary hover:text-teal-primary transition-colors w-fit"
              }
            >
              {saved?.status === 'draft' ? 'Edit' : 'Resubmit'}
            </button>
          )}
          {isGraded && saved?.grade === "complete" && (
            <p className="text-xs text-muted-text">This submission has been marked complete.</p>
          )}

          {/* Submission history */}
          {history.length > 1 && (
            <div className="flex flex-col gap-2 pt-2 border-t border-border">
              <p className="text-xs font-semibold text-muted-text uppercase tracking-wide">
                Past Submissions ({history.length - 1})
              </p>
              {history.slice(1).map((entry) => (
                <div key={entry.id} className="flex items-start gap-3 text-xs">
                  <span className="text-muted-text shrink-0 whitespace-nowrap mt-0.5">
                    {new Date(entry.submitted_at).toLocaleDateString("en-US", {
                      month: "short", day: "numeric",
                      hour: "numeric", minute: "2-digit",
                    })}
                  </span>
                  {entry.submission_type === "file" ? (
                    <div className="flex flex-wrap gap-2 flex-1">
                      {parseFileUrls(entry.content).map((url, i) => (
                        isImageUrl(url) ? (
                          <a key={i} href={submissionFileHref(url)} target="_blank" rel="noopener noreferrer">
                            <img
                              src={submissionFileHref(url)}
                              alt="Submitted file"
                              className="max-h-16 max-w-full rounded border border-border object-contain hover:opacity-90 transition-opacity"
                            />
                          </a>
                        ) : (
                          <a
                            key={i}
                            href={submissionFileHref(url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-teal-primary underline break-all"
                          >
                            {submissionFileName(url)}
                          </a>
                        )
                      ))}
                    </div>
                  ) : entry.submission_type === "link" ? (
                    <a
                      href={normalizeUrl(entry.content)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-teal-primary underline break-all flex-1"
                    >
                      {entry.content}
                    </a>
                  ) : (
                    <div className="flex-1 min-w-0 line-clamp-3"><MarkdownContent content={entry.content ?? ''} /></div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ── CONFIRM RESUBMIT MODE ── */}
      {!locked && mode === "confirm-resubmit" && saved && (
        <div className="bg-background rounded-xl border border-border p-4 flex flex-col gap-4">
          <p className="text-sm font-medium text-dark-text">
            Is your {saved.submission_type === "link" ? "link" : saved.submission_type === "file" ? "file" : "response"} the same as before?
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={handleResubmitSame}
              disabled={submitting}
              className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {submitting ? "Submitting…" : "Yes, resubmit same"}
            </button>
            <button
              type="button"
              onClick={handleResubmitNew}
              disabled={submitting}
              className="text-sm text-muted-text hover:text-dark-text border border-border px-4 py-2 rounded-full transition-colors disabled:opacity-50"
            >
              No, I'll enter a new one
            </button>
            <button
              type="button"
              onClick={() => setMode("view")}
              className="text-sm text-muted-text hover:text-dark-text transition-colors"
            >
              Cancel
            </button>
          </div>
          <p role="alert" aria-live="assertive" className="text-xs text-red-400 min-h-[1rem]">{error ?? ''}</p>
        </div>
      )}

      {/* ── EDIT MODE: submission form ── */}
      {mode === "edit" && !locked && (
        <>
          {/* Tab selector */}
          <div role="tablist" aria-label="Submission type" className="flex gap-1 bg-background rounded-lg p-1 border border-border w-fit">
            {(["link", "text", "file"] as SubmissionType[]).map(t => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => { setTab(t); setError(null); }}
                className={`text-xs font-medium px-3 py-1.5 rounded-md capitalize transition-colors ${
                  tab === t
                    ? "bg-teal-primary text-white"
                    : "text-muted-text hover:text-dark-text"
                }`}
              >
                {t === "link" ? "Link (URL)" : t === "text" ? "Text" : "File upload"}
              </button>
            ))}
          </div>

          {tab === "link" && (
            <input
              type="url"
              placeholder="https://github.com/your-username/your-repo"
              value={linkContent}
              onChange={e => setLinkContent(e.target.value)}
              className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-dark-text focus:outline-none focus:ring-2 focus:ring-teal-primary"
            />
          )}

          {tab === "text" && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-text">Supports **bold**, *italic*, `code`, lists, and links</p>
                <button
                  type="button"
                  onClick={() => setPreviewMd(p => !p)}
                  className="text-xs font-medium text-teal-primary hover:underline"
                >
                  {previewMd ? "Edit" : "Preview"}
                </button>
              </div>
              {previewMd ? (
                <div className="min-h-[9rem] bg-background border border-border rounded-lg px-3 py-2">
                  {textContent.trim() ? (
                    <MarkdownContent content={textContent} />
                  ) : (
                    <p className="text-sm text-muted-text italic">Nothing to preview.</p>
                  )}
                </div>
              ) : (
                <textarea
                  placeholder="Write your response here…"
                  value={textContent}
                  onChange={e => setTextContent(e.target.value)}
                  rows={6}
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-dark-text focus:outline-none focus:ring-2 focus:ring-teal-primary resize-y font-mono"
                />
              )}
            </div>
          )}

          {tab === "file" && (
            <div className="flex flex-col gap-2">
              <FileUpload
                bucket="lms-submissions"
                path={`${assignmentId}/${studentId}/`}
                multiple
                dropzone
                onUpload={(_url, _name, path) => {
                  setError(null);
                  // Store the storage path, not a URL — the bucket is private
                  setFileUrls(prev => {
                    if (prev.includes(path)) return prev;
                    if (prev.length >= MAX_SUBMISSION_FILES) {
                      setError(`You can attach up to ${MAX_SUBMISSION_FILES} files per submission.`);
                      return prev;
                    }
                    return [...prev, path];
                  });
                }}
                onError={setError}
              />
              {fileUrls.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {fileUrls.map((url, i) => (
                    <li key={url} className="flex items-center gap-2 text-xs">
                      {isImageUrl(url) ? (
                        <img src={submissionFileHref(url)} alt="" className="h-10 w-10 rounded border border-border object-cover shrink-0" />
                      ) : null}
                      <a href={submissionFileHref(url)} target="_blank" rel="noopener noreferrer" className="text-teal-primary truncate hover:underline flex-1">
                        {submissionFileName(url)}
                      </a>
                      <button
                        type="button"
                        onClick={() => setFileUrls(prev => prev.filter((_, idx) => idx !== i))}
                        className="text-muted-text hover:text-red-400 transition-colors shrink-0"
                        aria-label={`Remove ${submissionFileName(url)}`}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </div>

    {/* Confidence check — its own section, separate from Turn In, still appears
        before the Submit button below. */}
    {mode === "edit" && showRatingPrompt && (
      <div className="bg-surface rounded-2xl border border-border p-4 sm:p-6 flex flex-col gap-4">
        <p className="text-xs font-semibold text-muted-text uppercase tracking-wide">Confidence Check (Optional)</p>
        <ConfidenceRatingPrompt
          skills={confidenceSkills}
          value={ratings}
          onChange={handleRatingChange}
          goals={goals}
          onGoalChange={handleGoalChange}
          // Student View can rate and set goals to see the real experience; it still can't submit or save
          // (Submit is disabled and doSave returns early in preview). Observers stay read-only.
          disabled={isObserver}
        />
        {isGoalIncomplete && (
          <p className="text-xs text-muted-text">
            Finish setting your skill goal(s) above before submitting.
          </p>
        )}
      </div>
    )}

    {mode === "edit" && !locked && (
      <div className="bg-surface rounded-2xl border border-border p-4 sm:p-6 flex flex-col gap-3">
        <p role="alert" aria-live="assertive" className="text-xs text-red-400 min-h-[1rem]">{error ?? ''}</p>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || !allChecked || !hasContent || !!isStudentPreview || (showRatingPrompt && isGoalIncomplete)}
            className="bg-teal-primary text-white text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
          >
            {submitting ? "Submitting…" : "Submit"}
          </button>
          {(!allChecked || !hasContent) && (
            <p className="text-xs text-amber-700">
              {!hasContent && !allChecked
                ? "Add your submission and complete all checklist items to submit."
                : !hasContent
                  ? "Add your submission to submit."
                  : "Complete all checklist items to submit."}
            </p>
          )}
          <button
            type="button"
            onClick={handleDraft}
            disabled={submitting}
            className="text-sm text-muted-text hover:text-dark-text disabled:opacity-50 transition-colors"
          >
            Save draft
          </button>
          {autosaveState !== "idle" && (
            <span aria-live="polite" className={`text-xs ${autosaveState === "failed" ? "text-amber-700" : "text-muted-text"}`}>
              {autosaveState === "saving" ? "Saving…" : autosaveState === "saved" ? "Draft auto-saved" : "Auto-save failed — your text is kept on this device, use Save draft"}
            </span>
          )}
          {saved && (
            <button
              type="button"
              onClick={() => { clearForm(); setMode("view"); }}
              className="text-sm text-muted-text hover:text-dark-text transition-colors"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    )}

    {/* Threaded comments — always visible below the form (student and instructor can message back and forth) */}
    {!isStudentPreview && (
      <SubmissionComments
        submissionId={saved?.id ?? null}
        initialComments={initialComments}
        currentUserId={studentId}
        currentUserName={currentUserName}
        currentUserRole={currentUserRole}
        isObserver={isObserver}
        readOnly={!!viewingAs}
        text={commentText}
        onTextChange={setCommentText}
      />
    )}
    </>
  );
}
