/**
 * LMS student accounts that will never have a matching Airtable record — either
 * QA/test accounts (kept for testing, not real students) or real accounts we've
 * confirmed aren't actionable (graduated, or otherwise no longer being tracked).
 * Used to keep the weekly Slack report and the Airtable-matching script's "still
 * unmatched" list free of permanent, known non-matches.
 */
export const EXCLUDED_STUDENT_USER_IDS = new Set([
  'f2736067-f31b-4c8c-adaf-aeb8b225e260', // RaiStudent (rai+1@anniecannons.com) — test account
  '378e107f-5a14-4de5-ac20-bb34ce0b936c', // HaniyaStudent (haniya+1@anniecannons.com) — test account
  '0fd8a4ca-5760-4fe8-bc7b-14452fe5316b', // FlashcardTestStudent (rai+2@anniecannons.com) — test account
  '2f2323bd-d0b4-4da8-8a8d-225064a851c4', // Readiness Test Student (catiehart+readiness@mac.com) — test account
  '26d0fef7-64b1-4da7-a9e1-a5b185add4d1', // catie student (catiehart@mac.com) — test account
  'c2b2cda3-57e0-4951-93f5-466ebb18635a', // Dawn TEST (dawnallenweb@gmail.com) — test account
  // Real accounts confirmed not actionable
  'd6985f6a-3562-4496-86d3-4720863f8668', // Ainslie (ainslie@anniecannons.com) — used while acting as a TA, no longer active; the real ongoing Ainslie account is ainsliefrancisdec16@gmail.com
  'f3d70cec-d6fd-4f5f-837d-2073040632f7', // Jenny (jencvon@gmail.com) — graduated
  'cccce8d6-0cc0-4650-bd62-fb6db5def278', // Tessa (tessa@edifyanother.com)
])

/** The one excluded account the readiness job still scores -- it's the
 * dedicated test student for walking the escalation flow end to end. */
const READINESS_TEST_STUDENT_IDS = new Set([
  '2f2323bd-d0b4-4da8-8a8d-225064a851c4', // Readiness Test Student
])

/** Whether the readiness job (scoring, escalation, reminders) should skip this account. */
export function isExcludedFromReadiness(userId: string): boolean {
  return EXCLUDED_STUDENT_USER_IDS.has(userId) && !READINESS_TEST_STUDENT_IDS.has(userId)
}

/** Excluded accounts that still get a row on the Class Readiness page -- always
 * sorted to the bottom and left out of the class averages -- so staff can click
 * through to a student view (e.g. to try out readiness notes). */
export const CLASS_READINESS_PINNED_TEST_STUDENT_IDS = new Set([
  '26d0fef7-64b1-4da7-a9e1-a5b185add4d1', // zcatie student (catiehart@mac.com)
])
