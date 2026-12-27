-- The review shown first on a professor's page. It was fixed in the site's code before.
ALTER TABLE professor.professor
    ADD COLUMN IF NOT EXISTS pinned_review_id bigint REFERENCES professor.review (id) ON DELETE SET NULL;

UPDATE professor.professor p
SET pinned_review_id = r.id
FROM professor.review r
WHERE r.id = 1141491675571425280 AND p.email = r.professor_email;
