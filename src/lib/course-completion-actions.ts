'use server'

import { createServerSupabaseClient, createServiceSupabaseClient } from '@/lib/supabase/server'
import { finishOnboardingIfDone, isEnrollmentReadinessCourse, joinClassShipment, leaveClassShipments } from '@/lib/onboarding-server'

type Result = { ok: true } | { ok: false; error: string }

/** Instructors, staff and admins mark completions. TAs (course-scoped) and students may not. */
async function requireCompletionEditor(): Promise<{ userId: string } | null> {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase.from('users').select('role').eq('id', user.id).single()
  return ['instructor', 'staff', 'admin'].includes(profile?.role ?? '') ? { userId: user.id } : null
}

/** Marks (completed = true) or unmarks a student's completion of a course they are enrolled in as a student. */
export async function setCourseCompleted(courseId: string, userId: string, completed: boolean): Promise<Result> {
  const editor = await requireCompletionEditor()
  if (!editor) return { ok: false, error: 'Not authorized.' }

  const admin = createServiceSupabaseClient()
  if (!completed) {
    const { error } = await admin.from('course_completions').delete().eq('course_id', courseId).eq('user_id', userId)
    if (error) return { ok: false, error: error.message }
    // Only finished students can be in a class shipment
    await leaveClassShipments(admin, courseId, userId)
    return { ok: true }
  }

  const { data: enrollment } = await admin.from('course_enrollments').select('role')
    .eq('course_id', courseId).eq('user_id', userId).maybeSingle()
  if (enrollment?.role !== 'student') return { ok: false, error: 'Only students enrolled in this course can be marked completed.' }

  const { error } = await admin.from('course_completions').upsert(
    { course_id: courseId, user_id: userId, marked_by: editor.userId },
    { onConflict: 'course_id,user_id', ignoreDuplicates: true },
  )
  if (error) return { ok: false, error: error.message }

  // Ticking Completed in an Enrollment Readiness course finishes them by hand: the same
  // waitlist add and #student-hardware post as finishing every assignment (once only).
  try {
    if (await isEnrollmentReadinessCourse(admin, courseId)) {
      await finishOnboardingIfDone(admin, courseId, userId, editor.userId, undefined, { force: true })
      // The finish steps run once; ticking Completed again after unticking it rejoins the shipment
      await joinClassShipment(admin, courseId, userId, editor.userId)
    }
  } catch (e) {
    console.error('onboarding: finish on manual completion failed', e)
  }
  return { ok: true }
}
