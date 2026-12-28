-- How full each section was, day by day. schedule.section only keeps the latest numbers.
CREATE TABLE IF NOT EXISTS schedule.seat_history (
    term text NOT NULL REFERENCES schedule.term(code) ON DELETE CASCADE,
    crn text NOT NULL,
    -- UAE-local. There is only a row for days when the numbers changed, and it has the day's last ones.
    day date NOT NULL,
    -- All three are NULL when the section was taken off the schedule.
    enrollment integer,
    max_enrollment integer,
    seats_available integer,
    PRIMARY KEY (term, crn, day)
);
