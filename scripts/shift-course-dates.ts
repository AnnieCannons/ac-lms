import { createClient } from "@supabase/supabase-js";
import * as fs from "fs";
import * as path from "path";

const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split("\n")) {
    const t = line.trim(); if (!t || t.startsWith("#")) continue;
    const idx = t.indexOf("="); if (idx === -1) continue;
    const k = t.slice(0, idx).trim(), v = t.slice(idx+1).trim().replace(/^["']|["']$/g,"");
    if (!process.env[k]) process.env[k] = v;
  }
}


/**
 * Shift a duplicated course's due dates (assignments + quizzes) by a whole number of weeks.
 * Anything already on/after --only-before is left alone (hand-fixed dates).
 *
 * Usage:
 *   npx ts-node --esm scripts/shift-course-dates.ts <courseId> <days> <onlyBeforeISO> [onlyAfterISO] [--dry-run]
 * (onlyAfterISO: also leave alone stale dates earlier than this)
 * Example (AF Jan 2027, Fall 2026 week 1 Monday 9/7 -> 1/11):
 *   npx ts-node --esm scripts/shift-course-dates.ts 4b691401-ca58-4270-8718-28320d52ad8c 126 2027-01-01 2026-08-01 --dry-run
 */
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const [courseId, daysArg, onlyBefore, onlyAfter = "0000-00-00"] = process.argv.slice(2);
const dryRun = process.argv.includes("--dry-run");
const days = Number(daysArg);
if (!courseId || !Number.isInteger(days) || !onlyBefore) { console.error("usage: <courseId> <days> <onlyBeforeISO> [--dry-run]"); process.exit(1); }
const ms = days * 86400000;

function shift(v: string): string {
  if (v.length === 10) return new Date(new Date(v + "T00:00:00Z").getTime() + ms).toISOString().slice(0, 10);
  return new Date(new Date(v).getTime() + ms).toISOString();
}

const { data: mods } = await sb.from("modules").select("id").eq("course_id", courseId).is("deleted_at", null);
const { data: mdays } = await sb.from("module_days").select("id").in("module_id", (mods ?? []).map(m => m.id)).is("deleted_at", null);
const dayIds = (mdays ?? []).map(d => d.id);
const { data: assignments } = await sb.from("assignments").select("id,title,due_date").in("module_day_id", dayIds).is("deleted_at", null);
const { data: quizzes } = await sb.from("quizzes").select("id,title,due_at").eq("course_id", courseId).is("deleted_at", null);

let n = 0, skipped = 0;
for (const a of assignments ?? []) {
  if (!a.due_date) continue;
  if (a.due_date.slice(0, 10) >= onlyBefore || a.due_date.slice(0, 10) < onlyAfter) { skipped++; continue; }
  const next = shift(a.due_date); n++;
  console.log(`assignment  ${a.due_date} -> ${next}  ${a.title}`);
  if (!dryRun) { const { error } = await sb.from("assignments").update({ due_date: next }).eq("id", a.id); if (error) throw error; }
}
for (const q of quizzes ?? []) {
  if (!q.due_at) continue;
  if (q.due_at.slice(0, 10) >= onlyBefore || q.due_at.slice(0, 10) < onlyAfter) { skipped++; continue; }
  const next = shift(q.due_at); n++;
  console.log(`quiz        ${q.due_at} -> ${next}  ${q.title}`);
  if (!dryRun) { const { error } = await sb.from("quizzes").update({ due_at: next }).eq("id", q.id); if (error) throw error; }
}
console.log(`${dryRun ? "[dry run] would shift" : "shifted"} ${n}, left ${skipped} outside [${onlyAfter}, ${onlyBefore})`);
