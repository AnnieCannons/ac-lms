# Confidence Tracker v2 — launch runbook

The steps for turning Confidence Tracker v2 on in production, checking it, and turning it off again if needed. It is a checklist to follow on launch day, not a place to record findings; the roadmap ([`confidence-tracker-v2-roadmap.md`](./confidence-tracker-v2-roadmap.md)) stays the record of what was built and checked.

Written 2026-10-07, updated 2026-12-03. Step 3 (test data) was run on 2026-12-03; nothing else in this file has been run. The launch date is not set. Team testing finished on 2026-12-03 and its feedback is recorded in the roadmap; the test data it left behind is listed in Step 3. **The flag is never turned on without the owner saying so in that moment** (see Step 6).

## What the flag is

- `CONFIDENCE_TRACKER_V2_RATINGS_ENABLED`, read in `src/lib/feature-flags.ts` as `process.env.CONFIDENCE_TRACKER_V2_RATINGS_ENABLED === 'true'`. Only the exact string `true` is on; unset, `false`, `True`, `1` and anything else are off.
- It is a server-only variable. It must not get a `NEXT_PUBLIC_` prefix.
- It is set **only in Vercel**, as an environment variable on the production project (Project → Settings → Environment Variables). The repo never contains it (`vercel.json` holds only the cron schedules). Local dev has it on in `.env.local`.
- Phase 1 skill tagging in the Assignment Editor is **not** behind the flag; it is already live. Everything from Phase 2 onward is.
- Where it takes effect: the student assignment page (rating prompt), the student and instructor Confidence Tracker pages (they return "not found" while it is off), both sidebars' Confidence Tracker links, the goal and "what helped" actions, and the Confidence Tracker sections of the student and instructor help docs.

## How production deploys

- Automatically through the Vercel GitHub integration. Every merge to `main` creates a Production deployment. There is no Vercel command-line tool on the dev machine, so nothing is deployed by hand from here.
- **Changing an environment variable does not change the live site by itself.** Vercel applies it only to new deployments; the running deployment keeps the value it was built with. After any change to the flag, redeploy: Deployments → the latest Production deployment → ⋯ → Redeploy. A new merge to `main` also works.
- This applies in both directions, turning on and turning off.

## Important: local and production share one database

Local development and production use the same Supabase database. The test data written during testing is therefore already visible to production, and real students would see it the moment the flag is on. That is why the cleanup in Step 3 comes first. Ask before every write or delete on shared data.

## Before you start

- [ ] Team testing is finished (it ended 2026-12-03). Every log row in the "Testing Confidence Tracker" doc has been read, and anything found is fixed, merged and deployed. The feedback so far is in the roadmap; the one item still open is whether the rating form feels like too much.
- [x] The one open hand check, a real screen reader, is consciously accepted as open (owner's decision, 2026-12-03): the feature has not been tried with a real screen reader. The Safari and Firefox check of the skill rename pencil and trash icon is also done and was fine (2026-12-03).
- [ ] Everything intended for launch is merged to `main`, including [PR #241](https://github.com/AnnieCannons/ac-lms/pull/241) (Select all, easier Skip, optional goals) if it is still open. The cleanup script is already on `main` ([PR #242](https://github.com/AnnieCannons/ac-lms/pull/242)).
- [ ] The roadmap's pre-launch checklist ("Before flipping the flag on in production") has been read start to finish, since it holds the exact test-data lists this runbook relies on.

## Step 1 — Confirm the flag is off in production

1. Open Vercel → the production project → Settings → Environment Variables.
2. Find `CONFIDENCE_TRACKER_V2_RATINGS_ENABLED`. It should be missing, or set to anything other than `true`, for the Production environment. Note which it is, and whether Preview or Development have their own value.
3. Check the live site as a student: no rating prompt on an assignment submission, no Confidence Tracker link in the student sidebar, and `/student/confidence-tracker` shows "not found".

The roadmap records the flag as off as of 2026-09-29. It cannot be read from the repo, so it has to be checked here.

**Status: checked 2026-12-03, the flag is off in production.** The owner checked the live site instead of the Vercel settings (the pages only show when the flag is on, so this shows what students get): the Confidence Tracker page is not found. The Vercel setting itself was not read. Check again right before launch, since the flag has to stay off until the owner says otherwise.

## Step 2 — Apply the migrations in the production database

Migrations are applied by hand: paste each file into the Supabase Dashboard's SQL editor for the project production uses. They are idempotent, so running one that is already applied is safe. Confirm in the dashboard (or by checking the table or column exists) that each is in place:

| File | What needs it |
| --- | --- |
| `20250327000000_confidence_tracker.sql` | The older tracker (retired and its two tables dropped on 2026-10-09, see Step 5) |
| `20260922000000_confidence_tracker_skills.sql` | Skills and assignment tagging (Phase 1, already live) |
| `20260923000000_confidence_tracker_ratings.sql` | Ratings on submission |
| `20260928000000_confidence_tracker_skill_progress.sql` | Current state per student and skill |
| `20260929000000_confidence_tracker_history.sql` | Goal history and events, filled by a trigger |
| `20260930000000_confidence_tracker_goal_outcomes.sql` | "What helped" answers (Phase 6) |
| `20260930010000_notifications_cleared_and_reminder_simplify.sql` | The bell reads `notifications.cleared_at`, so this must be in place before the bell is used anywhere |
| `20261005000000_confidence_tracker_goal_outcomes_standalone.sql` | A return to 10 with no goal can store its answer. Applied by hand to the shared database on 2026-10-05 |

If production is the same Supabase project as local development (the roadmap says it is), most of these are already in place; the point of this step is to confirm that, not to assume it.

**Status: checked 2026-12-03, nothing left to apply.** The owner confirmed production uses the same Supabase project as local development (`lwbszbkkoaynjaljewgk`). A read-only check of that database found every object from the table above in place: the skills and tag tables, ratings, progress, goal history and skill events, goal outcomes, `notifications.cleared_at`, the two dropped reminder columns gone, the old tracker tables gone, a saved "what helped" answer with no goal link (so `20261005` is applied), and rows written by the history trigger. It looks for tables, columns and the trigger's output only; it does not show row-level security rules or grants, which the app's own actions already exercise. Rerun that check if a migration is added before launch.

## Step 3 — Remove the test data

**Status: the data cleanup was done on 2026-12-03, by hand with the owner's OK at each step; one follow-up is still open.** What happened and what is left, so it can be checked later:

- [x] Ran `cleanup-confidence-test-data.ts --execute` (without `--include-test-student-ratings`). It deleted the 19 `ZZ` skills and, with them, 171 ratings (including 54 on 12 real student accounts: demo ratings only, all on `ZZ` skills, dated 2026-09-09 to 2026-09-26; no real submissions, goals or progress were touched), 19 progress rows, 27 goal-history rows, 8 skill events, 14 "what helped" answers and 47 tags. It also deleted the test student's 15 submissions with 18 history entries and 50 checklist ticks, and 6 bell reminders, and moved `ZZ Test Assignment` to the trash. A second report found nothing left. The JSON backup is in `~/confidence-cleanup-backups/` on the owner's machine (it holds student data: keep it private, and outside the repo).
- [x] Unpublished the four testers' assignments, deleted the test student's one submission on `zz Cat test assignment` (it had no `ZZ` tag, so the script missed it), and deleted the test student's 7 ratings on the tester assignments with the progress, goal history and "what helped" rows that came from them (including their one rating of `Dot Notation`). No backup was made for these, by choice.
- [x] Deleted the test student's last rating, on `Notion` ("Creating your Notion workspace"), with its progress row. The skill `Notion` stays.
- [x] Moved the four tester assignments to the trash and deleted `For loops`, `Dot and bracket notation`, `.map`, `sql` and `POST requests` (nobody had rated them, and all 6 tags were on those assignments). `Dot Notation` was kept.
- [x] Moved the unowned `testing` assignment (`2c974819-33c1-430d-9123-a4730cb1d04a`, published, required, past due) to the trash. Nobody could say who made it.
- [x] The testers' `.env.local` files and rotating the `service_role` key: **skipped by the owner on 2026-12-03.** The key was not rotated and the testers were not asked to delete their copies, so it is still on their machines. Revisit if any of them leaves the project or loses a laptop.
- [x] The cleanup script is on `main` ([PR #242](https://github.com/AnnieCannons/ac-lms/pull/242), merged 2026-12-03).
- [ ] Before launch, run the report again: anything new written after this date, or by a real student, needs a fresh look.

The list below is what the cleanup covered, kept for reference and for any rerun.

Run **after** testing ends and **before** the flag goes on. The roadmap's pre-launch checklist has the full lists; the short version:

- The `ZZ` skills (19 at last count, which includes `ZZ Test New Skill`). Deleting a skill cascades to its ratings, progress, history, events, goal outcomes and assignment tags. Use the pattern `ZZ %`, not the older `ZZ P4 Browser%` / `ZZ P6 %` patterns, which miss the newer skill.
- The coworker-testing assignment `ZZ Test Assignment` (`01ccaf8a-c2a2-4941-bd34-ad0771969230`, Intro to Programming (May 2026), Week 11 Thursday). It is published and visible to real students, so it should come out as soon as testing ends.
- **Unpublish the four testers' assignments first, as soon as testing is over.** They are in Week 1, Monday of Intro to Programming (May 2026): `zz Arianna test`, `zz Cat test assignment`, `zz Phil test assignment`, `zz Rai test assignment`. The testers published them (marked Optional) so the test student could open them, which means real students on that course can see them until they are unpublished or removed. Their log says the test student submitted to the Cat, Phil and Rai ones and to Arianna's, so each has a submission, submission history, checklist ticks, ratings and goals that come out with it.
- The testers' non-`ZZ` skills: `For loops`, `Dot and bracket notation`, `.map`, `sql`, `POST requests`. The cleanup script does not match them, and the new skill delete (the trash icon in the tagging dropdown) refuses any skill a student has rated, which now includes `For loops`, `.map` and `POST requests` through the test student's ratings. So: delete the unrated ones (`sql`, `Dot and bracket notation`) with the trash icon or by hand; for the rated ones, remove the test student's ratings first, or delete by hand in SQL after reading each skill's rating rows. The roadmap's checklist has the ids. Never delete `Dot Notation`: four real assignments use it, so only remove its tag from the test assignments.
- The published assignment titled `testing` in Week 11: Projects and Wrap-Up, Monday (`2c974819-33c1-430d-9123-a4730cb1d04a`). Owner unknown. Ask who made it before touching it.
- The test student's (`zHaniyaStudent`) submissions, submission history and checklist ticks on assignments tagged with a `ZZ` skill or used by the testers, their goals, and their bell notifications of type `confidence_goal_what_helped` (the My Confidence Tracker page showed 3 reached goals waiting for a "what helped" answer on 2026-12-03).
- The test student's own ratings and progress on real skills such as Notion (optional; decide deliberately). Decide this before deleting the testers' skills above, since it decides whether the rated ones can go through the trash icon.
- **The testers' local setup.** Each tester put the live database's `service_role` key in a `.env.local` on their own machine. Ask them to delete it. Whether to rotate the key is the owner's call: it is one key for the whole project, so rotating also means updating Vercel and everyone's real `.env.local`.
- The "Testing Confidence Tracker" doc is a record of what testers did. It names the Supabase project, whose URL is public anyway, and holds no keys or logins. Leaving it as it is (owner's decision, 2026-12-03).

How:

1. Merge the cleanup script to `main`, or run it from its branch.
2. Run it in report mode first. It changes nothing:

   ```bash
   source .env.local && npx ts-node --esm scripts/cleanup-confidence-test-data.ts
   ```

3. Read the report with the owner. Everything it lists should be test data. In particular, it should show no real student's submission, and no rating on a non-`ZZ` skill other than the test student's.
4. Only with the owner's OK, run it for real. It writes a JSON backup first:

   ```bash
   source .env.local && npx ts-node --esm scripts/cleanup-confidence-test-data.ts --execute
   ```

   Add `--include-test-student-ratings` only if the owner wants the test student's non-`ZZ` rows removed too.
5. Run the report again. A second run should find nothing left.
6. By hand: uploaded files for any file submissions it lists (the script does not delete storage files), and any items the coworker's log mentions that the script does not cover.
7. Confirm no `ZZ` rows remain:

   ```sql
   SELECT count(*) FROM confidence_tracker_skills WHERE name ILIKE 'ZZ %';
   ```

   Then look at the Intro to Programming (May 2026) assignments in the Assignment Editor and check that no `ZZ` tag is left on any of them.

## Step 4 — Last check before the switch

- [ ] `main` is the commit you intend to launch, and its latest Production deployment finished successfully in Vercel.
- [ ] Steps 1 to 3 are done and ticked off.
- [ ] The instructors know it is going live today (the instructor help docs gain a Confidence Tracker section when the flag is on). Who tells them, and how, is the owner's call.
- [ ] Someone is available for the first hour after the switch to watch for problems and, if needed, turn it off.

## Step 5 — Retire the old Confidence Tracker (done)

Decided 2026-10-08, and its data was deleted on 2026-10-09 (10 entries, 9 skills; a JSON backup was made). The old tracker (`/student/confidence`, `/instructor/courses/[id]/confidence`, `confidence_skills` / `confidence_entries`) is hidden entirely, with no read-only view, no export and no import into the new tracker. It does not depend on the flag, so it can be done before launch.

- [x] Pages, components and the instructor sidebar link removed, and the help-doc mentions dropped ([PR #185](https://github.com/AnnieCannons/ac-lms/pull/185), merged 2026-10-09). The old URLs return a normal 404; there is no redirect.
- [x] Dropped the two empty tables on 2026-10-09: `supabase/migrations/20261009100000_drop_old_confidence_tracker.sql` was applied by hand in the Supabase dashboard after the deploy, and both tables were confirmed gone. Nothing is left to do for the old tracker.

## Step 6 — Turn the flag on (needs the owner's go-ahead)

**Do not do this step without an explicit yes from the owner on the day.** Approval earlier in the project does not carry over.

1. Vercel → the production project → Settings → Environment Variables.
2. Add or edit `CONFIDENCE_TRACKER_V2_RATINGS_ENABLED` with the value `true` (lowercase, exactly) for the **Production** environment only. Do not tick Preview or Development unless that is intended.
3. Redeploy: Deployments → the latest Production deployment → ⋯ → Redeploy. Wait for it to finish.

## Step 7 — Check it worked

On the live site, with a staff account in Student View (a `student-view=<courseId>` cookie, set by the Student View button) or a real test student, as appropriate:

1. A student sees the Confidence Tracker link, and `/student/confidence-tracker` loads instead of "not found".
2. An assignment that has a Confidence Skill tagged shows the rating prompt on a first submission. An assignment with none shows nothing new.
3. The instructor sidebar shows Confidence Tracker for a course, and its page loads with the Class overview. TAs do not see it.
4. The Confidence Tracker sections appear in the student and instructor help docs.
5. No new errors in the Vercel logs for the first few minutes.
6. Anything saved during this check is real data on the shared database. Prefer checks that only read; if one must write, tell the owner first and add it to a cleanup list.

## Rollback — turning it off

Fast and safe, because the data stays in place.

1. Vercel → Settings → Environment Variables → set `CONFIDENCE_TRACKER_V2_RATINGS_ENABLED` to `false`, or delete it, for the Production environment.
2. Redeploy (Deployments → latest Production → ⋯ → Redeploy). **Until the redeploy finishes, the feature is still on.**
3. Check as in Step 1: no rating prompt, no sidebar link, and the Confidence Tracker pages return "not found".

What this does not do: it deletes nothing. Ratings, goals and answers students saved while it was on stay in the database and show again if the flag is turned back on. Check whether any bell reminders created while it was on still show; the roadmap does not say. If a data problem (not a display problem) is the reason for rolling back, stop and talk to the owner before touching any rows.

## Demo accounts for presenting

Presenters demo Confidence Tracker in Student View on their own staff account (see the "Presenting Confidence Tracker to students" doc). Student View can't submit, so the account's own history is what My Confidence Tracker and Patterns show. `scripts/seed-demo-skill-confidence.ts` gives a staff account that sample history. It is read-only unless you pass `--execute`, so always run it once without to see the exact rows.

```bash
source .env.local && npx ts-node --esm scripts/seed-demo-skill-confidence.ts --account="Name"             # print the plan
source .env.local && npx ts-node --esm scripts/seed-demo-skill-confidence.ts --account="Name" --execute   # write it
source .env.local && npx ts-node --esm scripts/seed-demo-skill-confidence.ts --account="Name" --remove    # remove it
```

- **What it writes, for that one account only:** 10 ratings on Google Docs, Gmail, Google Calendar and Canva (on real Sept 2026 and Jan 2027 TCF assignments), 4 progress rows (goals), and 2 "what helped" answers. No submissions, so the rating card still shows. It never touches Notion, so Week 1's "Creating your Notion workspace" still shows a New skill.
- **Staff only.** It refuses a student account. If two accounts share a name (there are two Arianna accounts), use `--user-id=<id>` instead of `--account`. It refuses to run on an account that already has Confidence Tracker rows.
- **It is per account, not per course,** so one run covers every future term. Nothing needs cleaning up after a demo.
- **Seeded on 2026-12-09:** Haniya, Catie, Phil, Rai, Cat, and the staff Arianna (`e8e798bf-ae44-4a71-976c-688e00fde1e6`). Anyone else asks to be added before their first demo.
- **Rename or delete one of the four skills?** A skill someone has rated can't be deleted. Run `--remove` on each seeded account first.
- **Before launch,** these rows are intentional. The cleanup report doesn't touch them: it only looks at the `ZZ` test skills, the test student's rows and bell reminders that mention a `ZZ` skill (checked 2026-12-09).

## After launch

- Ideas for later, from the roadmap's "Ideas for later" list, none needed for the MVP: tagging Confidence Skills when creating an assignment, how to display "Other" methods, a cap on skills per assignment.
- Update the roadmap: tick off the pre-launch items.
