-- Scheduled publishing for modules and assignments.
-- An item is visible to students when published = true OR (publish_at IS NOT NULL AND publish_at <= now()).
-- Nothing flips `published` when the time passes: every reader applies the check (src/lib/publish-schedule.ts).
-- Publishing or unpublishing by hand clears publish_at.
ALTER TABLE public.modules     ADD COLUMN IF NOT EXISTS publish_at timestamptz;
ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS publish_at timestamptz;
