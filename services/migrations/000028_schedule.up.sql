-- Class schedules copied from the university's public class search by
-- cmd/schedulesync. Past terms are kept as a record of who taught what.
CREATE SCHEMA IF NOT EXISTS schedule;

CREATE TABLE IF NOT EXISTS schedule.term (
    code text PRIMARY KEY,
    name text NOT NULL,
    synced_at timestamp with time zone NOT NULL,
    -- Whether many seats changed between the last two copies, as they do during registration.
    seats_moving boolean NOT NULL DEFAULT false,
    -- When a visit to the planner last asked for a new copy.
    refresh_started_at timestamp with time zone
);

CREATE TABLE IF NOT EXISTS schedule.section (
    term text NOT NULL REFERENCES schedule.term(code) ON DELETE CASCADE,
    crn text NOT NULL,
    -- Matches course.course.tag, but not every scheduled course is on SpaceRead.
    course_tag text NOT NULL,
    subject text NOT NULL,
    course_number text NOT NULL,
    title text NOT NULL,
    sequence text NOT NULL,
    campus text NOT NULL,
    schedule_type text NOT NULL,
    part_of_term text NOT NULL,
    credit_hours numeric(4, 1) NOT NULL,
    -- Set when students choose how many credit hours to take.
    credit_hours_max numeric(4, 1),
    -- Negative when a section is over-enrolled.
    seats_available integer NOT NULL,
    max_enrollment integer NOT NULL,
    enrollment integer NOT NULL,
    attributes text[] NOT NULL,
    meetings jsonb NOT NULL,
    linked boolean NOT NULL,
    -- Registration rules are fetched separately. NULL means unknown, because they
    -- were not checked yet or the class search failed on them, and '[]' means none.
    links jsonb,
    restrictions jsonb,
    prerequisites jsonb,
    corequisites jsonb,
    details_checked_at timestamp with time zone,
    PRIMARY KEY (term, crn)
);

CREATE INDEX IF NOT EXISTS schedule_section_term_course_index
    ON schedule.section (term, course_tag);

CREATE TABLE IF NOT EXISTS schedule.section_instructor (
    term text NOT NULL,
    crn text NOT NULL,
    position smallint NOT NULL,
    name text NOT NULL,
    email text,
    is_primary boolean NOT NULL,
    -- The matching SpaceRead professor, when there is one.
    professor_email text REFERENCES professor.professor(email) ON UPDATE CASCADE ON DELETE SET NULL,
    PRIMARY KEY (term, crn, position),
    FOREIGN KEY (term, crn) REFERENCES schedule.section(term, crn) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS schedule_section_instructor_professor_index
    ON schedule.section_instructor (professor_email)
    WHERE professor_email IS NOT NULL;
