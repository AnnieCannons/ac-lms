import { createServerSupabaseClient, createServiceSupabaseClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import InstructorTopNav from "@/components/ui/InstructorTopNav";
import CourseEditor from "@/components/layout/CourseEditor";
import InstructorSidebar from "@/components/ui/InstructorSidebar";
import BonusAssignmentList from "@/components/ui/BonusAssignmentList";
import { getInstructorOrTaAccess } from "@/lib/instructor-access";
import LevelUpLinksEditor from "@/components/ui/LevelUpLinksEditor";
import { getLevelUpLinks } from "@/lib/level-up-links";

export default async function InstructorLevelUpPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, profile, isTa } = await getInstructorOrTaAccess(id, `/student/courses/${id}/level-up`);
  const supabase = await createServerSupabaseClient();
  const admin = createServiceSupabaseClient();

  const { data: course } = await supabase
    .from("courses")
    .select("*")
    .eq("id", id)
    .single();

  if (!course) redirect("/instructor/courses");

  const levelUpLinks = await getLevelUpLinks(id, { includeHidden: true });

  const [{ data: modulesRaw }, { data: bonusAssignmentsRaw }] = await Promise.all([
    admin
      .from("modules")
      .select("*, module_days(*, assignments!module_day_id(*))")
      .eq("course_id", id)
      .order("order", { ascending: true }),
    supabase
      .from("assignments")
      .select("id, title, due_date, published, publish_at, skill_tags, module_day_id, module_days!module_day_id(module_id, modules(course_id, category, title))")
      .eq("is_bonus", true),
  ]);

  // Fetch wikis linked to this course's modules and days
  const moduleIds = (modulesRaw ?? []).map(m => m.id)
  const dayIds = (modulesRaw ?? []).flatMap(m => (m.module_days ?? []).map((d: { id: string }) => d.id))

  type WikiRow = { id: string; title: string; content: string; published: boolean; order: number; module_id: string | null; module_day_id: string | null }
  let wikisData: WikiRow[] = []

  if (moduleIds.length > 0 || dayIds.length > 0) {
    const orParts: string[] = []
    if (moduleIds.length > 0) orParts.push(`module_id.in.(${moduleIds.join(',')})`)
    if (dayIds.length > 0) orParts.push(`module_day_id.in.(${dayIds.join(',')})`)
    const { data: wRows } = await admin
      .from('wikis')
      .select('id, title, content, published, order, module_id, module_day_id')
      .or(orParts.join(','))
      .order('order', { ascending: true })
    wikisData = (wRows ?? []) as WikiRow[]
  }

  // Inject wikis into modules
  const modules = (modulesRaw ?? []).map(m => ({
    ...m,
    wikis: wikisData.filter(w => w.module_id === m.id),
    module_days: (m.module_days ?? []).map((d: { id: string }) => ({
      ...d,
      wikis: wikisData.filter(w => w.module_day_id === d.id),
    })),
  }));

  // Filter to this course, non-level_up modules
  type BonusAssignment = {
    id: string; title: string; due_date: string | null; published: boolean; publish_at?: string | null; skill_tags: string[] | null
    moduleTitle: string | null
  }
  const bonusAssignments: BonusAssignment[] = ((bonusAssignmentsRaw ?? []) as unknown as Array<{
    id: string; title: string; due_date: string | null; published: boolean; publish_at?: string | null; skill_tags: string[] | null
    module_days: { module_id: string; modules: { course_id: string; category: string | null; title: string } | null } | null
  }>).filter(a => {
    const mod = Array.isArray(a.module_days) ? (a.module_days as Array<{ modules: { course_id: string; category: string | null } | null }>)[0]?.modules : a.module_days?.modules
    return mod?.course_id === id && mod?.category !== "level_up"
  }).map(a => {
    const mod = Array.isArray(a.module_days) ? (a.module_days as Array<{ modules: { title: string } | null }>)[0]?.modules : (a.module_days as { modules: { title: string } | null } | null)?.modules
    return { id: a.id, title: a.title, due_date: a.due_date, published: a.published, publish_at: a.publish_at, skill_tags: a.skill_tags, moduleTitle: mod?.title ?? null }
  })

  return (
    <div className="min-h-screen bg-background">
      <InstructorTopNav name={profile?.name} role={profile?.role} isTa={isTa} breadcrumbs={[{ label: 'Courses', href: '/instructor/courses' }, { label: course.name, href: `/instructor/courses/${id}` }, { label: 'Level Up Your Skills' }]} />

      <div className="flex">
        <InstructorSidebar courseId={id} courseName={course.name} />

        <div className="flex-1 min-w-0">
          <main id="main-content" tabIndex={-1} className="max-w-3xl mx-auto px-8 py-10 focus:outline-none">
            <Link href="/instructor/courses" className="text-muted-text hover:text-teal-primary text-sm">
              ← Courses
            </Link>
            {/* Laid out like the student page, so what you edit here is what students see */}
            <div className="mt-6 mb-8">
              <h1 className="text-2xl font-bold text-dark-text mb-1">Level Up Your Skills</h1>
              <p className="text-muted-text text-sm">{course.code}</p>
              <p className="text-sm text-muted-text mt-3">
                This is the page students see. To add, hide or reorder recommended courses, open the list on a platform card.
              </p>
            </div>

            <LevelUpLinksEditor courseId={id} initialLinks={levelUpLinks} canEditShared={!isTa} />

            <div className="flex flex-col gap-10 mt-10">
              <h2 className="text-sm font-semibold text-muted-text uppercase tracking-wide -mb-6">From your instructors</h2>
              <CourseEditor course={course} initialModules={modules || []} filterCategory="level_up" readOnly={false} />

              {bonusAssignments.length > 0 && (
                <BonusAssignmentList assignments={bonusAssignments} courseId={id} />
              )}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
