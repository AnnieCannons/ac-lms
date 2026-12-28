# AC-LMS Database Schema

Built on Supabase (PostgreSQL). All IDs are UUIDs. Timestamps are `timestamptz`.

---

## Enums

| Enum | Values |
|------|--------|
| `user_role` | `admin`, `instructor`, `student` — note: `ta` is NOT a user_role; it is stored as `course_enrollments.role` (plain text, per-course) |
| `resource_type` | `video`, `reading`, `link`, `file` |
| `submission_type` | `text`, `file`, `link` |
| `submission_status` | `draft`, `submitted`, `graded` |
| `partner_status` | `prospect`, `active`, `inactive`, `in_onboarding` |
| `partner_type` | `service_provider`, `corporate`, `funder`, `advisory`, `mentorship`, `media` |

---

## Tables

### users
All user accounts in the system.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `email` | text | Unique, required |
| `role` | user_role | `admin`, `instructor`, or `student` |
| `name` | text | Display name |
| `created_at` | timestamptz | Default: now() |

---

### courses
A course offered on the platform.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `name` | text | Required |
| `code` | text | Short course code (e.g. `FE-Jan-2026`) |
| `syllabus_content` | text | Legacy plain-text syllabus |
| `start_date` | date | |
| `end_date` | date | |
| `is_template` | boolean | Default: false |
| `paid_learners` | boolean | Default: false — enables Benefits & PTO sidebar |
| `airtable_course_name` | text | Nullable — Airtable course name (e.g. `May 2026 - Advanced Frontend`); used to scope attendance lookups by enrollment |
| `readiness_instructor_ids` | uuid[] | Default: `{}` — the course's actual instructors ("Accountability Instructors"), set in course setup / Edit Course Settings; readiness step 3 group DMs and 48h check-in reminders go to them, not to every `role='instructor'` enrollment |
| `readiness_slack_channel` | text | Nullable — Slack channel id for this course's readiness posts (step 1/2 started, check-in completed, 48h overdue, process completed); options in `src/lib/readiness-channels.ts`. Null skips those posts |
| `is_enrollment_readiness` | boolean | Default false — an Enrollment Readiness (prework) course for New Student Onboarding: shorter student sidebar, finishing tracked, left out of Cutting Edge audiences and check-ins. Copied on duplicate |
| `onboarding_next_course_id` | uuid | Nullable, FK → courses (SET NULL) — the course an Enrollment Readiness cohort moves on to (usually Tech Career Foundations). Reset on duplicate |
| `created_at` | timestamptz | Default: now() |

---

### course_enrollments
Links users to courses with a role.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `course_id` | uuid | FK → courses |
| `user_id` | uuid | FK → users |
| `role` | text | `student`, `instructor`, `observer`, or `ta` (TA = course-scoped read-only instructor access with grading) |

Unique constraint on `(course_id, user_id)`.

---

### modules
A module represents a week or unit within a course.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `course_id` | uuid | FK → courses |
| `title` | text | Required |
| `week_number` | int | Optional week label |
| `order` | int | Display order within the course |
| `category` | text | `syllabus`, `career`, `level_up`, etc. |
| `published` | boolean | Default: true |
| `publish_at` | timestamptz | Nullable. Scheduled publishing: live when `published` OR `publish_at <= now()`; read through `src/lib/publish-schedule.ts` (`isLive` / `livePostgrestFilter`). Manual publish/unpublish clears it |
| `skill_tags` | text[] | Default: `{}` — skill tags for Level Up modules (e.g. `['HTML','CSS']`) |
| `deleted_at` | timestamptz | Nullable — soft-deleted modules (in trash); `IS NULL` = active |

---

### module_days
A specific day within a module (e.g. Monday, Assignments).

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `module_id` | uuid | FK → modules |
| `day_name` | text | e.g. `Monday`, `Assignments` |
| `order` | int | Display order within the module |
| `deleted_at` | timestamptz | Nullable — soft-deleted days; `IS NULL` = active |

---

### resources
Learning materials attached to a module day.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `module_day_id` | uuid | FK → module_days |
| `linked_day_id` | uuid | FK → module_days, nullable — cross-posts this resource to a coding day card |
| `type` | resource_type | `video`, `reading`, `link`, `file` |
| `title` | text | Required |
| `content` | text | URL or content body |
| `description` | text | Optional subtitle/description |
| `order` | int | Display order within the day |
| `published` | boolean | Default: true — false = hidden from students |
| `instructor_only` | boolean | Default: false — true = visible to instructors/admins/TAs only, never students |
| `deleted_at` | timestamptz | Nullable — soft-deleted items (in trash); `IS NULL` = active |

---

### assignments
An assignment attached to a module day.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `module_day_id` | uuid | FK → module_days |
| `linked_day_id` | uuid | FK → module_days, nullable — cross-posts this assignment to a coding day card |
| `title` | text | Required |
| `description` | text | Rich HTML instructions |
| `how_to_turn_in` | text | Rich HTML — how to submit |
| `due_date` | timestamptz | |
| `published` | boolean | Default: true — controls student visibility |
| `publish_at` | timestamptz | Nullable. Scheduled publishing: live when `published` OR `publish_at <= now()`; read through `src/lib/publish-schedule.ts` (`isLive` / `livePostgrestFilter`). Manual publish/unpublish clears it |
| `submission_required` | boolean | Default: true — false = instructor check-off only |
| `answer_key_url` | text | Instructor-only answer key link |
| `order` | int | Display order within the day |
| `skill_tags` | text[] | Default: `{}` — skill tags shown to students (e.g. `['HTML','React']`) |
| `is_bonus` | boolean | Default: false — bonus assignments appear only in Level Up, not in the main Assignments list or grades unless completed |
| `grader_id` | uuid | FK → users, nullable — overrides the grader for this assignment; if null, falls back to the student's grading group assignment |
| `deleted_at` | timestamptz | Nullable — soft-deleted items (in trash); `IS NULL` = active |
| `series_id` | uuid | Nullable — links the weekly copies of a repeating assignment (no FK; a series is just its members). Each copy keeps its own due date and grades |
| `goal_checkoff_label` | text | Nullable — when set, students see an "I met my goal" checkbox with this label (see `assignment_goal_claims`) |
| `counts_toward_onboarding` | boolean | Default true — in an Enrollment Readiness course, whether it must be marked Complete for the student to finish (the editor's "Counts toward finishing") |

---

### assignment_goal_claims
A student's "I met my goal" check on an assignment, and the grader's confirmation. Confirming excuses the student (via `assignment_overrides.excused`) from every later assignment in the same series.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `assignment_id` | uuid | FK → assignments, CASCADE DELETE |
| `student_id` | uuid | FK → users, CASCADE DELETE |
| `claimed_at` | timestamptz | Default: now() |
| `confirmed_at` | timestamptz | Nullable — set when a grader confirms |
| `confirmed_by` | uuid | FK → users, nullable |
| `excused_assignment_ids` | uuid[] | The later weeks this confirmation excused, so undo removes only those |

Unique constraint on `(assignment_id, student_id)`. Students can read their own rows; writes go through server actions.

---

### quizzes
Quizzes for a course (synced from data folder). Students see only published quizzes.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `course_id` | uuid | FK → courses |
| `identifier` | text | Unique per course (from JSON) |
| `title` | text | Required |
| `due_at` | timestamptz | |
| `module_title` | text | e.g. "Week 1: Intro" — used to match to a module in the Course Editor |
| `day_title` | text | e.g. `Monday` — pins the quiz to a specific day within its module |
| `linked_day_id` | uuid | FK → module_days, nullable — cross-posts this quiz to a coding day card |
| `published` | boolean | Default: false |
| `max_attempts` | int | Nullable — maximum retake attempts allowed (null = unlimited) |
| `questions` | jsonb | Array of question objects with choices and correct_response_ident |
| `created_at` | timestamptz | Default: now() |
| `updated_at` | timestamptz | Default: now() |
| `deleted_at` | timestamptz | Nullable — soft-deleted quizzes; `IS NULL` = active |

Unique on `(course_id, identifier)`.

---

### quiz_submissions
A student's submitted quiz attempt (one per student per quiz).

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `quiz_id` | uuid | FK → quizzes |
| `student_id` | uuid | FK → users |
| `submitted_at` | timestamptz | Default: now() |
| `answers` | jsonb | Array of `{ question_ident, choice_ident }` |
| `score_percent` | numeric(5,2) | Optional 0–100 |
| `attempt_count` | int | Default: 1 — tracks how many times the student has submitted |
| `attempt_history` | jsonb | Default: `[]` — array of per-attempt timing data |

Unique on `(quiz_id, student_id)`.

---

### checklist_items
Grading criteria for an assignment. Instructors check these off when grading.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `assignment_id` | uuid | FK → assignments |
| `text` | text | Required — the criterion label |
| `description` | text | Optional explanation |
| `order` | int | Display order |
| `required` | boolean | Default: true — false = bonus item |

---

### submissions
A student's submission for an assignment.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `assignment_id` | uuid | FK → assignments |
| `student_id` | uuid | FK → users |
| `submission_type` | submission_type | `text`, `file`, `link` |
| `content` | text | Submission body or URL |
| `submitted_at` | timestamptz | Default: now() |
| `status` | submission_status | `draft`, `submitted`, `graded` |
| `grade` | text | `complete` or `incomplete` |
| `graded_at` | timestamptz | |
| `graded_by` | uuid | FK → users (instructor who graded) |
| `student_comment` | text | Nullable — note the student attached when submitting; shown to instructor as "Note from student" |

---

### grade_history
Records every time a submission is graded, enabling a grade change log.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `submission_id` | uuid | FK → submissions, CASCADE DELETE |
| `grade` | text | `complete` or `incomplete` |
| `graded_at` | timestamptz | Default: now() |

---

### submission_history
Stores prior versions when a student resubmits.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `assignment_id` | uuid | FK → assignments |
| `student_id` | uuid | FK → users |
| `submission_type` | submission_type | |
| `content` | text | |
| `submitted_at` | timestamptz | |

---

### submission_comments
Threaded comments on a submission between student and instructor.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `submission_id` | uuid | FK → submissions |
| `author_id` | uuid | FK → users |
| `content` | text | Comment body |
| `created_at` | timestamptz | Default: now() |

---

### checklist_responses
Instructor's graded responses to each checklist item on a submission.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `submission_id` | uuid | FK → submissions |
| `checklist_item_id` | uuid | FK → checklist_items |
| `checked` | boolean | Default: false |
| `graded_by` | uuid | FK → users (instructor) |

Unique constraint on `(submission_id, checklist_item_id)`.

---

### student_checklist_progress
Student's own self-tracked checklist progress (separate from instructor grading).

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `student_id` | uuid | FK → users |
| `checklist_item_id` | uuid | FK → checklist_items |
| `checked` | boolean | Default: false |

Unique constraint on `(student_id, checklist_item_id)`.

---

### course_sections
Typed content sections that make up a course's General Info page.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `course_id` | uuid | FK → courses |
| `title` | text | Section heading |
| `type` | text | See section types below |
| `content` | text | JSON or HTML depending on type |
| `order` | int | Display order |
| `published` | boolean | Default: true |

**Section types:**

| type | Rendered as |
|------|-------------|
| `text` | Rich HTML content |
| `daily_schedule` | Auto-generated daily schedule |
| `course_outline` | Weekly topic table (JSON: `{ rows: [{week, topics, description}] }`) |
| `yearly_schedule` | Live cohort + holiday calendar (pulled from calendar tables) |
| `computer_wifi` | Global computer & wifi content |
| `policies_procedures` | Global policies content |
| `global:<slug>` | Any other global_content by slug |

---

### global_content
Shared rich-text content reused across courses. Edited once at `/instructor/globals/`.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `slug` | text | Unique identifier (e.g. `computer-wifi`, `benefits-healthcare`) |
| `title` | text | Display name |
| `content` | text | Rich HTML |
| `updated_at` | timestamptz | |

**Known slugs:**

| Slug | Used by |
|------|---------|
| `computer-wifi` | General Info → Computer and Wifi section |
| `policies` | General Info → Policies and Procedures section |
| `launch-tasks` | Launch Setup modal |
| `benefits-healthcare` | Student Benefits page |
| `benefits-vision` | Student Benefits page |
| `benefits-dental` | Student Benefits page |

---

### calendar_cohorts
Named cohort sessions with date ranges, shown in the yearly schedule.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `name` | text | `Winter`, `Summer`, or `Fall` |
| `start_date` | date | |
| `end_date` | date | |
| `order` | int | Display order |

---

### calendar_breaks
Multi-day school breaks (Thanksgiving week, Winter break, etc.).

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `label` | text | e.g. `Thanksgiving Week`, `Winter/Holiday Break` |
| `start_date` | date | |
| `end_date` | date | |

---

### calendar_holidays
Holidays per year. Single-day or multi-day (e.g. Thanksgiving Week).

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `label` | text | e.g. `Labor Day` |
| `date_display` | text | Human-friendly string e.g. `Mon, Sep 7` |
| `date` | date | Start date (used for sorting and calendar highlight) |
| `end_date` | date | Optional end date — enables range highlight on calendar |
| `year` | int | Scoped per year — supports copy-to-next-year |

---

### accommodations
Per-student accommodations tracked per user (global, not per-course).

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `user_id` | uuid | FK → users, unique |
| `camera_off` | boolean | Default: false — student has camera-off accommodation |
| `camera_off_start` | date | Optional start date for camera-off period |
| `camera_off_end` | date | Optional end date for camera-off period |
| `notes` | text | Free-text accommodation notes |
| `updated_at` | timestamptz | When the accommodation was last updated |
| `updated_by` | uuid | FK → users — who made the last update |

Unique constraint on `user_id`.

---

### resource_stars
Students bookmarking/starring resources.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `user_id` | uuid | FK → users |
| `resource_id` | uuid | FK → resources |

Unique constraint on `(user_id, resource_id)`.

---

### resource_completions
Students marking resources as complete.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `user_id` | uuid | FK → users |
| `resource_id` | uuid | FK → resources |

Unique constraint on `(user_id, resource_id)`.

---

## Relationships Diagram

```
courses
  ├── course_enrollments (users ↔ courses)
  ├── course_sections
  └── modules
        └── module_days
              ├── resources
              │     ├── resource_stars (users ↔ resources)
              │     └── resource_completions (users ↔ resources)
              └── assignments
                    ├── checklist_items
                    │     └── student_checklist_progress (users ↔ checklist_items)
                    ├── submissions
                    │     ├── checklist_responses (checklist_items ↔ submissions)
                    │     ├── submission_comments (users ↔ submissions)
                    │     └── submission_history
                    └── ...
  └── quizzes
        └── quiz_submissions

accommodations (users → one row per student)

global_content (shared across all courses)

calendar_cohorts
calendar_breaks
calendar_holidays
```

### invitations
Pending email invitations to join a course.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `course_id` | uuid | FK → courses(id), CASCADE DELETE |
| `email` | text | Invitee email |
| `role` | user_role | `student` or `instructor` |
| `invited_by` | uuid | FK → users(id) |
| `invited_at` | timestamptz | Default: now() |
| `resent_at` | timestamptz | Nullable, set on resend |
| `status` | text | `pending` or `accepted` |

RLS: Instructors/admins can manage invitations for their own courses.

---

### grading_groups
Maps each student to a grader (instructor or TA) for a course. Used by the Grading Groups page.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `course_id` | uuid | FK → courses, CASCADE DELETE |
| `student_id` | uuid | FK → users, CASCADE DELETE |
| `grader_id` | uuid | FK → users, nullable — SET NULL on delete |
| `module_id` | uuid | FK → modules, nullable — if set, this row is a week-specific override; null = course-level default |
| `created_at` | timestamptz | Default: now() |

Two unique constraints (partial indexes): `(course_id, student_id) WHERE module_id IS NULL` for course-level rows, and `(course_id, module_id, student_id) WHERE module_id IS NOT NULL` for week-specific rows.

RLS: Instructors/admins can manage. Per-assignment overrides use `assignments.grader_id` — if set, that grader grades the assignment for all students regardless of their group.

**`course_enrollments.role` values for grading:**
- `instructor` — globally has access to all courses; must be explicitly enrolled per course (via Users → Instructors) to appear in grading groups
- `ta` — course-scoped; enrolled via Users → Add People

---

### extension_requests
Student requests for a due date extension on a specific assignment.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `assignment_id` | uuid | FK → assignments, CASCADE DELETE |
| `student_id` | uuid | FK → users, CASCADE DELETE |
| `course_id` | uuid | FK → courses, CASCADE DELETE |
| `reason` | text | Selected reason key: `not_enough_time`, `bug`, `dont_understand`, `other` |
| `reason_other` | text | Nullable — filled when `reason = 'other'` |
| `plan` | text[] | Selected action keys: `calendar`, `ask_help`, `other` |
| `plan_other` | text | Nullable — filled when `plan` includes `'other'` |
| `requested_due_date` | timestamptz | Student's proposed new due date/time |
| `notes` | text | Nullable — any additional context |
| `status` | text | `pending`, `approved`, or `denied` |
| `instructor_comment` | text | Nullable — instructor's note to student |
| `reviewed_by` | uuid | FK → users, nullable — instructor who reviewed |
| `reviewed_at` | timestamptz | Nullable |
| `created_at` | timestamptz | Default: now() |

Partial unique index on `(assignment_id, student_id) WHERE status <> 'denied'` — at most one pending or approved request per student per assignment. Denied requests are kept as history, so a student who was denied can request again (`20261009000000_extension_rerequest.sql`).

---

### assignment_overrides
Per-student due date or excusal overrides for a specific assignment.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `assignment_id` | uuid | FK → assignments, CASCADE DELETE |
| `student_id` | uuid | FK → users, CASCADE DELETE |
| `due_date` | date | Nullable — overrides the assignment's due_date for this student |
| `excused` | boolean | Default: false — if true, assignment is excused for this student |
| `created_at` | timestamptz | Default: now() |

Unique constraint on `(assignment_id, student_id)`.

---

### notifications
In-app notifications for students and instructors.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `user_id` | uuid | FK → users, CASCADE DELETE |
| `type` | text | e.g. `extension_request`, `extension_approved`, `extension_denied`, `submission_comment`, `confidence_goal_what_helped` (Phase 6 reminder — bell only, never in the digest email), `readiness_note_shared` (a readiness note was shared with the student — bell only, links to `/student/readiness?course=`; removed when the note is unshared or deleted), `readiness_note_student_reply` (to the note's author when the student replies — bell only, links to `/instructor/students/[studentId]`), `readiness_note_staff_reply` (to the student when staff reply — bell only, links to `/student/readiness?course=`; removed when the note is unshared), `hardware_checkin` (equipment check-in sent or reminded — links to `/student/equipment-check-in`; cleared when the student answers), `hardware_return_reminder` (to a student asked to return equipment — links to `/account#equipment`), `hardware_renewal` and `hardware_ticket` (to `HARDWARE_ALERT_EMAILS` staff — link to Hardware → Needs attention). All hardware types are bell only |
| `course_id` | uuid | FK → courses, nullable |
| `assignment_id` | uuid | FK → assignments, nullable |
| `extension_request_id` | uuid | FK → extension_requests, nullable |
| `message` | text | Human-readable notification text |
| `read` | boolean | Default: false |
| `created_at` | timestamptz | Default: now() |
| `emailed_at` | timestamptz | Nullable — set when included in a daily digest email; prevents re-sending |
| `cleared_at` | timestamptz | Nullable — set when the user clears the notification; it is then hidden from the bell but the row stays (so the digest email is unaffected) |
| `cutting_edge_event_id` | uuid | FK → cutting_edge_events, nullable — set on `cutting_edge_new_event` / `cutting_edge_question_reminder` / `cutting_edge_thanks_reminder` (bell only, never in the digest email) |
| `readiness_note_id` | uuid | FK → readiness_notes, CASCADE DELETE, nullable — set on `readiness_note_shared` and both reply types; the student's are deleted when the note is unshared |
| `readiness_note_reply_id` | uuid | FK → readiness_note_replies, CASCADE DELETE, nullable — set on both reply types |

---

### readiness_note_replies
Back-and-forth replies under a readiness note shared with the student (`readiness_notes.visible_to_student`). The student and staff (instructor/staff/admin) can reply only while the note is shared; authors edit/delete their own, admins can delete any. No RLS policies — only the service client in `src/lib/readiness-notes-actions.ts`, after a role / ownership check.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `note_id` | uuid | FK → readiness_notes, CASCADE DELETE |
| `author_id` | uuid | FK → users, SET NULL on delete |
| `body` | text | Non-empty |
| `created_at` / `updated_at` | timestamptz | Default: now() |

---

### cutting_edge_events
Global Cutting Edge Talks (guest speakers), shared by every course. Each event owns its two checkbox assignments as columns — they are not rows in `assignments` and never touch gradebooks, missing/late or readiness. Written only by server actions (`src/lib/cutting-edge-actions.ts`) with the service client.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `title` | text | Required |
| `speaker` | text | Nullable |
| `starts_at` | timestamptz | Entered in the creator's timezone, shown in each viewer's local timezone (bell/Slack text and due-date/reminder logic use Pacific) |
| `location_text` / `location_url` | text | Usually the Focus Friday Zoom; never a physical address |
| `about_html` | text | Rich HTML (sanitized on render) |
| `audience_all` | boolean | true = students in every course active at the event (or now, while upcoming); false = only `cutting_edge_event_courses` |
| `block` | text | Nullable — `A`/`B`/`C`/`D`, the part of the day; a label only |
| `status` | text | `draft` / `published` — students only see published; publishing can skip the RSVP notification ("publish quietly") |
| `first_published_at` | timestamptz | Set on first publish; the "new event" RSVP prompt is sent only then |
| `question_due_date` / `thanks_due_date` | date | Pacific calendar dates; default 7 days before / after the event |
| `question_html` / `thanks_html` | text | Assignment instructions |
| `question_padlet_url` / `thanks_padlet_url` | text | Per-event Padlet links; nullable (can be added later) |
| `created_by` | uuid | FK → users |
| `created_at` / `updated_at` / `deleted_at` | timestamptz | Soft-deletable |

### cutting_edge_event_courses
Course limits for events with `audience_all = false`. PK `(event_id, course_id)`.

### cutting_edge_rsvps
One row per student per event. PK `(event_id, user_id)`.

| Column | Type | Notes |
|--------|------|-------|
| `response` | text | `yes` / `no` / null — changeable until `starts_at` |
| `question_done_at` | timestamptz | Submit Your Question checked off (required only for yes) |
| `thanks_done_at` | timestamptz | Say Thank You checked off (required only for yes, after the event) |
| `missed_at` | timestamptz | "I did not make it" — excuses the thank-you; mutually exclusive with `thanks_done_at` |
| `updated_by` | uuid | Unused (staff overrides were dropped before launch) |

### cutting_edge_notifications_sent
Sent-log making each notification once per student per event. PK `(event_id, user_id, kind)`; `kind` is `new_event` / `question_reminder` / `thanks_reminder`; `slack_sent` records whether the Slack DM went through.

---

### confidence_tracker_skills
Canonical, shared skill taxonomy for Confidence Tracker v2 (Phase 1: assignment tagging). Deliberately separate from `assignments.skill_tags`/`modules.skill_tags` (the unrelated "Level Up Your Skills" preset+free-text tags).

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `name` | text | Display name, preserves the instructor's original casing |
| `normalized_name` | text | Unique — lowercased with whitespace/punctuation stripped, so "JS", "js", and "J.S." all resolve to the same row |
| `created_at` | timestamptz | Default: now() |

---

### confidence_tracker_assignment_skills
Join table: which confidence-tracker skills are tagged on which assignment.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `assignment_id` | uuid | FK → assignments, CASCADE DELETE |
| `skill_id` | uuid | FK → confidence_tracker_skills, CASCADE DELETE |
| `created_at` | timestamptz | Default: now() |

Unique on `(assignment_id, skill_id)`. Removing a tag deletes only this join row — never the underlying skill.

---

### confidence_tracker_ratings
Confidence Tracker v2, Phase 2: a student's self-rating on a tagged skill, captured once per student/assignment on their first-ever submission. Fully separate from `assignments.skill_tags`/`modules.skill_tags`.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `student_id` | uuid | FK → users, CASCADE DELETE |
| `assignment_id` | uuid | FK → assignments, CASCADE DELETE |
| `skill_id` | uuid | FK → confidence_tracker_skills, CASCADE DELETE |
| `rating` | int | 1–10 self-rating |
| `created_at` | timestamptz | Default: now() |

Unique on `(student_id, assignment_id, skill_id)`. RLS: a student can read/insert only their own rows; staff/instructor/admin can read all (TAs excluded, matching Phase 1). No UPDATE/DELETE policy — ratings aren't edited or removed in this phase.

---

### confidence_tracker_skill_progress
Confidence Tracker v2, Phase 3: one row per student/skill, tracking goal/target-date/study-plan for a skill. **Growing and Maintaining skills:** `ten_rating_count`, `is_mastered`, `mastered_at`, `reactivated_at`, `goal_is_maintain` and (for new skills) `is_new_pending` are no longer read or written — a skill is Maintaining when its latest rating is 10, worked out from `confidence_tracker_ratings`, and an old `goal_is_maintain` row is treated as no goal. The columns and `confidence_tracker_skill_events` stay in place, unused. Deliberately a separate, mutable table from the append-only, immutable `confidence_tracker_ratings` audit trail (which has no UPDATE/DELETE policy) — a later "reactivate" action needs a plain UPDATE to reset mastery state, which an insert-only table can't support.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `student_id` | uuid | FK → users, CASCADE DELETE |
| `skill_id` | uuid | FK → confidence_tracker_skills, CASCADE DELETE |
| `is_new_pending` | boolean | Default: true — false once this skill's first rating is captured; a later reactivate action flips it back to true |
| `goal` | int | Nullable, 2–10 — the current numeric goal. Set with a rating on any occasion while none exists yet, or later by the student (after a goal is met, or for a skill that never had one). Kept after it is met; a new goal replaces it here (the old one stays in `confidence_tracker_goal_history`) |
| `goal_is_maintain` | boolean | Default: false — true when the rating that set the goal was already 10 (no numeric goal possible above the scale max) |
| `target_date` | date | Nullable — required whenever `goal` is set, must be null when `goal_is_maintain` is true (maintaining isn't working toward anything). "Strictly in the future, any date" is enforced in application code when a goal is set, not by a CHECK (a CHECK failed every later rating once the date had passed) |
| `study_plan` | text[] | Nullable — one or more of `practice_alone`, `review_lessons`, `ta_help`, `outside_tutorials`, `flashcards`, `review_notes`, `other` (a student may pick more than one); required (non-empty) whenever `goal` is set, must be null when `goal_is_maintain` is true |
| `study_plan_other` | text | Nullable — free text, required (non-blank) iff `study_plan` includes `'other'`, otherwise must be null |
| `ten_rating_count` | int | Default: 0 — count of ratings of exactly 10 recorded for this student/skill, across every assignment |
| `is_mastered` | boolean | Default: false — true once `ten_rating_count` reaches 2; a mastered skill is excluded from future rating prompts |
| `mastered_at` | timestamptz | Nullable — set when `is_mastered` first becomes true |
| `reactivated_at` | timestamptz | Nullable — set when the student reactivates a mastered skill (latest only; every event is kept in `confidence_tracker_skill_events`) |
| `created_at` | timestamptz | Default: now() |
| `updated_at` | timestamptz | Auto-updated via trigger |

Unique on `(student_id, skill_id)`. RLS: a student can read/insert/update only their own row; staff/instructor/admin can read all (TAs excluded, matching Phase 1/2). CHECK constraints enforce the "goal set → target date + study plan required" rule, the `study_plan_other` iff `study_plan` includes `'other'` rule, and a coarse bound on `goal` (the relative `goal ≥ rating + 1` rule and the future target date are enforced in application code, since `rating` lives on a different table and a date CHECK breaks once the date passes).

---

### confidence_tracker_goal_history
Confidence Tracker v2, Phase 4: append-only history of every goal a student has captured for a skill, so a later goal (e.g. after a reactivation) never overwrites an earlier one. Written only by the `record_confidence_tracker_history` trigger on `confidence_tracker_skill_progress` (a `SECURITY DEFINER` function) — there are no insert/update/delete policies. The "current" goal is still the one on `confidence_tracker_skill_progress`; this table is the record of all of them.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `student_id` | uuid | FK → users, CASCADE DELETE |
| `skill_id` | uuid | FK → confidence_tracker_skills, CASCADE DELETE |
| `goal` | int | Nullable, 2–10 — null when `goal_is_maintain` is true |
| `goal_is_maintain` | boolean | Default: false — true for a "maintaining this rating" snapshot |
| `target_date` | date | Nullable — no future-date CHECK here (snapshots are historical; the date is expected to pass) |
| `study_plan` | text[] | Nullable — same allowed values as `confidence_tracker_skill_progress.study_plan` |
| `study_plan_other` | text | Nullable — free text for the "other" study-plan choice |
| `created_at` | timestamptz | Default: now() — when the goal was captured |

RLS: a student can read only their own rows; staff/instructor/admin can read all (TAs excluded, matching Phases 1–3).

---

### confidence_tracker_skill_events
Confidence Tracker v2, Phase 4: append-only log of each time a student's skill was mastered or reactivated, so a skill that goes through more than one cycle keeps every dated event (`mastered_at`/`reactivated_at` on `confidence_tracker_skill_progress` only hold the latest). Written only by the same trigger as `confidence_tracker_goal_history`.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `student_id` | uuid | FK → users, CASCADE DELETE |
| `skill_id` | uuid | FK → confidence_tracker_skills, CASCADE DELETE |
| `event_type` | text | `mastered` or `reactivated` |
| `created_at` | timestamptz | Default: now() — the mastery/reactivation time |

RLS: same read rules as `confidence_tracker_goal_history`; no insert/update/delete policies.

---

### confidence_tracker_goal_outcomes
Confidence Tracker v2, Phase 6: one row per goal a student has **met** (rating at or above a numeric goal), or per time they got back to 10 with no goal to meet (Growing and Maintaining skills; `goal_history_id` is null then), holding the optional "what helped" answer and a link to its reminder in the bell. Hangs off `confidence_tracker_goal_history` so that table stays append-only; `UNIQUE (goal_history_id)` guarantees a goal is met at most once (it still allows any number of null rows), and goals met before Phase 6 shipped simply have no row. Written only by server actions using the service-role client (there are no insert/update/delete policies): `saveConfidenceRatings` inserts the row and creates its bell reminder, and `answerWhatHelped` fills the answer (add-only) and clears the reminder. A first-ever 10 is celebrated but is not stored here.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `goal_history_id` | uuid | FK → confidence_tracker_goal_history, CASCADE DELETE, UNIQUE, nullable — the goal that was met; null for a return to 10 with no goal (made nullable by `20261005000000_confidence_tracker_goal_outcomes_standalone.sql`) |
| `student_id` | uuid | FK → users, CASCADE DELETE |
| `skill_id` | uuid | FK → confidence_tracker_skills, CASCADE DELETE |
| `met_at` | timestamptz | Default: now() |
| `met_rating` | int | 1–10 — the rating that met the goal (10 for a return to 10) |
| `met_assignment_id` | uuid | FK → assignments, SET NULL on delete, nullable |
| `what_helped` | text[] | Nullable — one or more of `practice_alone`, `review_lessons`, `ta_help`, `outside_tutorials`, `flashcards`, `review_notes`, `own_plan` (the student's own study-plan "Other" text for that goal), `other`; null until answered |
| `what_helped_other` | text | Nullable — write-in, required (non-blank, at most 200 characters) iff `what_helped` includes `'other'` |
| `answered_at` | timestamptz | Nullable — set with `what_helped` (null together); once set the answer is never changed |
| `reminder_notification_id` | uuid | FK → notifications, SET NULL on delete, nullable — the reminder in the bell, created the moment the goal is reached; cleared (hidden from the bell) when the question is answered |
| `created_at` | timestamptz | Default: now() |

RLS: a student can read only their own rows; staff/instructor/admin can read all (TAs excluded, matching Phases 1–4).

---

### partners
Partner organizations (employers, funders, advisors, etc.).

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `name` | text | Required |
| `city` | text | Nullable |
| `state` | text | Nullable |
| `multi_city` | boolean | Default: false |
| `how_we_met` | text | Nullable |
| `services_focus_area` | text | Nullable |
| `status` | partner_status | `prospect`, `active`, `inactive`, `in_onboarding` |
| `last_interaction_date` | date | Nullable |
| `meeting_notes` | text | Nullable |
| `tags` | text[] | Default: `{}` |
| `internal_owner_id` | uuid | FK → users, nullable — AC staff owner |
| `referred_by` | text | Nullable |
| `created_at` | timestamptz | Default: now() |
| `updated_at` | timestamptz | Auto-updated via trigger |

RLS: staff and admin only.

---

### partner_type_assignments
Junction table — a partner can have multiple types.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `partner_id` | uuid | FK → partners, CASCADE DELETE |
| `partner_type` | partner_type | `service_provider`, `corporate`, `funder`, `advisory`, `mentorship`, `apprenticeship`, `media`, `admissions_referral`, `venture_capital`, `private_equity` |

Unique on `(partner_id, partner_type)`.

---

### partner_contacts
Contacts (people) associated with a partner organization.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `partner_id` | uuid | FK → partners, CASCADE DELETE |
| `name` | text | Required |
| `title` | text | Nullable |
| `email` | text | Nullable |
| `phone` | text | Nullable |
| `is_primary` | boolean | Default: false |
| `notes` | text | Nullable |
| `created_at` | timestamptz | Default: now() |

---

### partner_sales_deals
Sales pipeline deal for an Apprenticeship partner (one per partner; the page lists partners with the `apprenticeship` type). Apprenticeship partners with no row are shown in the `lead` stage; a row is created the first time one is moved or edited on the Sales Pipeline page.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `partner_id` | uuid | FK → partners, CASCADE DELETE, unique |
| `stage` | text | `lead`, `contacted`, `meeting_held`, `proposal_sent`, `negotiation` (shown as "MOU Signed"), `closed_won` (shown as "Apprentice Placed"), `closed_lost` (shown as "Referral Fee Paid"). Default: `lead` |
| `engagement_types` | text[] | **No longer used by the app** (kept to preserve data). Any of `mentorship`, `guest_speaking`, `cutting_edge_talks`. Default: `{}` |
| `hosts_apprentice` | boolean | **No longer used by the app** (kept to preserve data); placements replace it. Default: false |
| `funds_ac` | boolean | **No longer used by the app** (kept to preserve data). Default: false |
| `company_segment` | text | Nullable. `growth_stage`, `enterprise` (shown as "Company size"); counts toward `partner_outreach_targets` |
| `referral_source` | text | Nullable. `vc_pe`, `client_referral`, `funding_partner`, `board_advisor`, `personal_network`, `event`, `inbound` (shown under "Introduced by") |
| `referral_detail` | text | Nullable. Typed-in client or funding partner name; only set for `client_referral`/`funding_partner` |
| `introduced_by_partner_id` | uuid | FK → partners (a VC/PE firm), SET NULL on delete, nullable. Only set when `referral_source` is `vc_pe` (CHECK). Can't be the deal's own partner |
| `introduced_on` | date | Referral date, for any source. Nullable |
| `started_on` | date | When the partner entered the pipeline. Default: current date; the app sends the user's local date on first save |
| `closed_on` | date | Set by trigger when `stage` becomes `closed_won`/`closed_lost` without one (the app normally sends the local date), except on historical deals, which keep whatever they were given; cleared by the same trigger when a deal is reopened |
| `is_historical` | boolean | Imported past deal (`scripts/import-pipeline-history.ts`): counts toward the funnel, placements and fees but is left out of all sales-cycle timing. Toggled in the deal dialog. Default: false |
| `expected_close_date` | date | Nullable |
| `notes` | text | Nullable |
| `updated_by` | uuid | FK → users, nullable |
| `created_at` | timestamptz | Default: now() |
| `updated_at` | timestamptz | Auto-updated via trigger |

The pipeline tracks hiring partners; its KPIs come from `partner_apprentice_placements`. Sales cycle is `started_on` → `closed_on`; introduction to close is `introduced_on` → `closed_on`, overall and per `referral_source` (both computed in `src/lib/sales-pipeline.ts`, nothing stored, historical deals excluded). Because `partners` now has two FKs from this table, embeds from `partners` must name the constraint (`partner_sales_deals!partner_sales_deals_partner_id_fkey`).

RLS: staff and admin only.

---

### partner_apprentice_placements
Apprentices placed with an Apprenticeship partner, by term. Edited from the deal dialog on the Sales Pipeline page, which replaces all of a partner's rows on save.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `partner_id` | uuid | FK → partners, CASCADE DELETE |
| `term` | text | `january`, `may`, `september` (shown as Jan, May, September) |
| `year` | integer | 2000–2100 |
| `count` | integer | Number of apprentices placed that term, > 0 |
| `converted_count` | integer | How many of them converted to a hire, 0 to `count`. Default: 0 |
| `fee_amount` | numeric(12,2) | Placement fee for the term in USD, nullable, ≥ 0 |
| `fee_status` | text | `not_invoiced`, `invoiced`, `paid`. Default: `not_invoiced` |
| `created_by` | uuid | FK → users, nullable |
| `created_at` | timestamptz | Default: now() |

Unique on `(partner_id, term, year)`. RLS: staff and admin only.

A placement runs 4 months from the 1st of its term's month (Jan → May 1, May → Sep 1, September → Jan 1). The pipeline's conversion rate only counts terms that have finished; nothing about this is stored (`placementPhase` in `src/lib/sales-pipeline.ts`).

---

### apprenticeship_matches
Students tagged with an apprenticeship company for a term, on the Apprenticeship Matching page (`/instructor/partnerships/matching`). The companies offered for a term are those with a `partner_apprentice_placements` row for it (their `count` is shown as seats); a match isn't linked to that row, so it survives the row being edited or removed (the company is then shown as no longer confirmed).

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `partner_id` | uuid | FK → partners, CASCADE DELETE |
| `student_id` | uuid | FK → users, CASCADE DELETE (students only, checked in the action) |
| `term` | text | `january`, `may`, `september` |
| `year` | integer | 2000–2100 |
| `shared` | boolean | Student's profile shared with the company. Default: false |
| `interviewed` | boolean | Default: false |
| `placed` | boolean | Default: false |
| `notes` | text | Nullable, up to 1000 characters |
| `created_by` | uuid | FK → users, nullable |
| `created_at` / `updated_at` | timestamptz | Default: now() |

Unique on `(partner_id, student_id, term, year)`. RLS: staff and admin only. The steps are kept in order by the app (`applyStepChange` in `src/lib/apprenticeship-matching.ts`): ticking Placed also ticks Shared and Interviewed; unticking Shared unticks the rest. Because `users` has two FKs from this table, embeds must name `apprenticeship_matches_student_id_fkey`.

---

### partner_outreach_targets
How many companies of each size to add to the Sales Pipeline over a period, edited from the Outreach targets panel at the top of the pipeline tab.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `segment` | text | `growth_stage`, `enterprise` |
| `target_count` | integer | 1–10000 |
| `start_date` | date | Inclusive |
| `end_date` | date | Inclusive, ≥ `start_date` |
| `created_by` | uuid | FK → users, nullable |
| `created_at` | timestamptz | Default: now() |
| `updated_at` | timestamptz | Auto-updated via trigger |

A company counts toward a target when its deal's `company_segment` matches and its `started_on` is within the dates; progress and on-pace status are computed in `src/lib/sales-pipeline.ts`, nothing stored. RLS: staff and admin only.

---

### partner_investor_firms
LP strategy tracking for VC/PE partners (one per partner). Firms with no row are shown as `not_discussed`. The portfolio companies a firm introduced are the deals whose `introduced_by_partner_id` points at it.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `partner_id` | uuid | FK → partners, CASCADE DELETE, unique |
| `lp_status` | text | `not_discussed`, `introduced`, `in_discussion`, `engaged`, `declined`. Default: `not_discussed` |
| `lp_notes` | text | Nullable |
| `updated_by` | uuid | FK → users, nullable |
| `created_at` | timestamptz | Default: now() |
| `updated_at` | timestamptz | Auto-updated via trigger |

RLS: staff and admin only.
### course_completions
An instructor/staff/admin marked a student as having completed a course (the **Completed** checkbox on the course Users page). One row per student per course, PK `(course_id, user_id)`. In an Enrollment Readiness course the row is also written automatically when the student finishes (every counted assignment marked Complete). Completing a "Tech Career Foundations …" **and** an "Intro to Programming …" course puts a loaned laptop on the hardware tracker's Ready to transfer list. Staff read all; students read their own; writes only via `setCourseCompleted` (service client).

| Column | Type | Notes |
|--------|------|-------|
| `course_id` | uuid | FK → courses, CASCADE |
| `user_id` | uuid | FK → users, CASCADE |
| `completed_at` | timestamptz | Default now() |
| `marked_by` | uuid | FK → users, SET NULL |

---

## Hardware tracker

Loaner MacBooks, Franklin hotspots (Mission Telecom) and wifi boosters, at `/instructor/hardware`. See `_plans/hardware-tracker-roadmap.md`. All tables have RLS enabled with staff (`instructor`/`staff`/`admin`) `SELECT` policies only (survey recipients/responses also let a student read their own); every write goes through role-checked server actions, the `CRON_SECRET` cron, or the secret-checked Airtable webhook, using the service-role client. **No shipping addresses are stored anywhere.**

### hardware_purchase_batches
One row per purchase (bulk add): `kind`, `purchased_on`, `vendor`, `make_model`, `model_year`, `condition` (`new`/`refurbished`/`used`), `unit_cost`, `warranty_ends_on`, `notes`, `created_by`.

### hardware_devices
One row per physical device.

| Column | Type | Notes |
|--------|------|-------|
| `kind` | text | `laptop` / `hotspot` / `booster` |
| `asset_tag` | text | Unique. Set by a BEFORE INSERT trigger from per-kind sequences (`hardware_laptop_tag_seq` → `LAP-001`, `HOT-`, `BOOST-`); never reused |
| `serial_number`, `imei`, `iccid`, `phone_number` | text | Serial unique ignoring case/space; IMEI unique |
| `make_model`, `model_year`, `condition` | | Copied from the batch so one device can be corrected |
| `purchase_batch_id` | uuid | FK → hardware_purchase_batches, SET NULL |
| `status` | text | `in_stock`, `on_loan`, `owned_by_student`, `awaiting_return`, `received`, `needs_prep`, `needs_repair`, `lost`, `retired` |
| `current_holder_id` | uuid | FK → users, SET NULL — the student who has it |

### hardware_events
Append-only history shown on device and student pages. `device_id` and/or `student_id` (at least one), `type` (labels in `EVENT_LABELS`, `src/lib/hardware.ts`), `notes`, `actor_id`, `created_at`.

### hardware_return_requests
One open row per device being chased back (unique on `device_id` where `closed_at` is null): `student_id`, `requested_at` (days waiting / 60-day likely lost), `next_reminder_at` (48h after asking, then +5 days, then weekly), `reminder_count`, `closed_at`, `closed_reason` (`received`/`lost`/`cancelled`).

### hardware_replacements
One laptop and one charger per student: `student_id`, `kind` (`laptop`/`charger`), `old_device_id`, `new_device_id`, `old_coming_back`, `write_off_reason` (required when not coming back), `override_note` (a second replacement), `notes`.

### hardware_waitlist
Staff-only waitlist: `student_id`, `kind`, `note`, `added_at`, `fulfilled_at` / `fulfilled_device_id` (set when that type is loaned to them), `removed_at`. One open entry per student per kind.

### hardware_surveys / hardware_survey_recipients / hardware_survey_responses
The equipment check-in. A survey (`title`, `closed_at`); recipients PK `(survey_id, user_id)` with `course_id` they came from and `last_nudged_at`; one response per student per survey (`has_laptop`, `laptop_serial`, `has_hotspot`, `hotspot_imei`, `hotspot_phone`, `has_booster`, `laptop_replaced`, `charger_replaced`, `notes`, `review_status` `pending`/`approved`/`dismissed`, `review_note`).

### hardware_subscriptions
Hotspot plan periods: `device_id`, `carrier` (default `Mission Telecom`), `plan`, `starts_on`, `ends_on`, `cost`, `account_number`, `line_number`, `notes`. Renewing adds a row; the current plan is the one ending last.

### hardware_alerts_sent
Sent-log for the daily job (`key` PK, e.g. `renewal:<subscription id>`, `likely-lost:<request id>`, `graduates:<break start>`, `internet:<plan id>:<billing date>`), so each alert goes once. Also `onboarding-finished:<course id>:<student id>`: the New Student Onboarding finish steps (waitlist add, #student-hardware post) ran for that student.

### hardware_student_needs
What a student needs (New Student Onboarding), set by staff. PK `student_id` (FK → users, CASCADE). No row = needs a laptop, wifi None.

| Column | Type | Notes |
|--------|------|-------|
| `laptop` | text | `needs` (default) / `own` |
| `wifi` | text | `none` (default) / `comcast_now` / `booster` / `hotspot` |
| `updated_by` | uuid | FK → users, SET NULL |
| `updated_at` | timestamptz | |

### hardware_shipments
One box sent to a student (the Ship step): `student_id`, `device_ids` (uuid[], GIN-indexed), `carrier` (`usps`/`ups`/`fedex`/`amazon`/`other`), `tracking_number` (spaces removed; `''` for Amazon), `arriving_by` (date, Amazon only, nullable), `shipped_on` (date), `received_at` / `received_by` (the student's **I got it**, or staff Mark arrived), `notes`, `created_by`. Still no addresses.

### hardware_class_shipments
One group shipment ("Start a class shipment"): `name`, `course_id` (the Enrollment Readiness course, nullable), `created_by`. Whether it's done is worked out from its rows, not stored.

### hardware_class_shipment_students
One row per student in a class shipment (unique per shipment + student): `send_laptop`, `laptop_device_id`, `charger_included`, `wifi_kind` (`none`/`hotspot`/`booster`; null = not gone through yet), `wifi_source` (`us`/`vendor`), `wifi_vendor`, `wifi_device_id`, `wifi_separate_box`, `notes`, and `laptop_shipment_id` / `wifi_shipment_id` → `hardware_shipments` (the same box when they travel together). A device on a row whose box hasn't shipped is **reserved** for that student: partial unique indexes stop it being picked twice, and its own status stays `in_stock`.

### hardware_internet_plans
Comcast NOW plans AnnieCannons pays for monthly: `student_id`, `provider` (default `Comcast NOW`), `account_number`, `monthly_cost`, `starts_on` (its day of month is the billing day), `ends_on`, `notes`, `created_by`. The daily job posts a receipt reminder in #student-hardware on each monthly billing day.

### hardware_tickets
Equipment Support Form submissions from the Airtable webhook: `airtable_record_id` (unique) and `airtable_url` (the address lives there), `submitted_email`, `submitted_name`, `equipment_type`, `issue`, `other_info`, matched `student_id` / `device_id`, `status` (`open`/`in_progress`/`replacement_sent`/`resolved`), `last_activity_at`, `last_nudged_at` (48h nudge), `resolved_at`.

---

### rubric_templates
Saved reusable checklist templates that instructors can apply to new assignments.

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | Primary key |
| `name` | text | Template name |
| `items` | jsonb | Array of `{ text, description, required }` — matches checklist_items structure |
| `created_at` | timestamptz | Default: now() |

RLS: Instructors and admins can read, insert, and delete their own templates.

---

## Indexes

| Table | Indexed Column | Reason |
|-------|---------------|--------|
| `course_enrollments` | `course_id`, `user_id` | Fast lookup by course or user |
| `modules` | `course_id` | All modules in a course |
| `module_days` | `module_id` | All days in a module |
| `resources` | `module_day_id` | All resources for a day |
| `assignments` | `module_day_id` | All assignments for a day |
| `checklist_items` | `assignment_id` | All checklist items for an assignment |
| `submissions` | `assignment_id`, `student_id`, `submitted_at` | Query submissions by assignment, student, or date |
| `checklist_responses` | `submission_id` | All responses for a submission |
| `quizzes` | `course_id`, `(course_id, published)` | Quizzes per course; student list by published |
| `quiz_submissions` | `quiz_id`, `student_id` | Lookup by quiz or by student |
| `confidence_tracker_ratings` | `student_id`, `assignment_id` | Per-student and per-assignment lookups for trend pages |
| `confidence_tracker_skill_progress` | `student_id`, `skill_id` | Per-student new/existing/mastery lookups when rendering an assignment's tagged skills |
| `confidence_tracker_goal_history` | `student_id`, `skill_id` | Per-student, per-skill goal history for the trend pages |
| `confidence_tracker_skill_events` | `student_id`, `skill_id` | Per-student, per-skill mastery/reactivation history for the trend pages |
| `confidence_tracker_goal_outcomes` | `(student_id, skill_id)` | Per-student met goals for the trend pages |
