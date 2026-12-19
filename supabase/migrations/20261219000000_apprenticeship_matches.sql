-- Apprenticeship Matching: students tagged with a confirmed apprenticeship
-- company for a term (January, May, September of a year), and how far each
-- match got: shared with the company, interviewed, placed.
--
-- A company is "confirmed" for a term when it has a partner_apprentice_placements
-- row for that term (set on the Sales Pipeline page); that row's count is the
-- number of seats. Nothing ties a match to the placement row itself, so a match
-- survives the placement row being edited or removed.
--
-- Staff-only: students must never see their own matches, so there is
-- deliberately no policy letting a student read rows where student_id = auth.uid().

CREATE TABLE IF NOT EXISTS apprenticeship_matches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id  uuid NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  student_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  term        text NOT NULL CHECK (term IN ('january', 'may', 'september')),
  year        integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  shared      boolean NOT NULL DEFAULT false,
  interviewed boolean NOT NULL DEFAULT false,
  placed      boolean NOT NULL DEFAULT false,
  notes       text,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, student_id, term, year)
);

CREATE INDEX IF NOT EXISTS idx_apprenticeship_matches_term
  ON apprenticeship_matches (year, term);
CREATE INDEX IF NOT EXISTS idx_apprenticeship_matches_student
  ON apprenticeship_matches (student_id);

ALTER TABLE apprenticeship_matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff and admin manage apprenticeship_matches" ON apprenticeship_matches;
CREATE POLICY "staff and admin manage apprenticeship_matches"
  ON apprenticeship_matches FOR ALL
  USING (EXISTS (
    SELECT 1 FROM users WHERE users.id = auth.uid() AND users.role IN ('staff', 'admin')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM users WHERE users.id = auth.uid() AND users.role IN ('staff', 'admin')
  ));

GRANT ALL ON apprenticeship_matches TO authenticated, service_role;
