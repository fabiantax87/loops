-- 0015 — an idea may carry a date. Until now the schema said an idea has no
-- deadline; from here on a todo moved to Ideas keeps the day it is owed, so
-- nothing scheduled is lost because of the column it sits in. An idea still
-- has no check-in: that belongs to a waiting-on.
--
-- SQLite cannot drop a CHECK, so `items` is rebuilt: a new table in the shape
-- the old one has reached (0005, plus the columns 0006, 0007, 0008 and 0014
-- added), every row copied across column by column, the old table dropped and
-- the new one given its name and its indexes. Only one line differs:
--
--   was  CHECK (kind <> 'idea' OR (deadline IS NULL AND checkin_on IS NULL))
--   now  CHECK (kind <> 'idea' OR checkin_on IS NULL)
--
-- No other table refers to `items`, so nothing else has to follow the rename.
-- The app's migration runner wraps each migration in one transaction, so a
-- failure anywhere leaves the old table as it was; that is also why there is
-- no BEGIN or COMMIT here.

CREATE TABLE items_new (
  id         INTEGER PRIMARY KEY,
  client_id  INTEGER NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
  project_id INTEGER REFERENCES projects (id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts (id) ON DELETE SET NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('todo', 'idea', 'waiting')),
  title      TEXT NOT NULL,

  -- Day-granular columns are local 'YYYY-MM-DD'; *_at are UTC ISO instants.
  deadline     TEXT,  -- the day it is owed: a todo's, or an idea's if it has one
  idea_since   TEXT,  -- the day it was first an idea; survives promote/demote
  started_on   TEXT,  -- the day it was picked up; on an idea it means "was in progress"
  sent_on      TEXT,  -- waiting: the day the ball went to them
  checkin_on   TEXT,  -- waiting: when to go asking, if ever
  last_chased_on TEXT,
  chase_count  INTEGER NOT NULL DEFAULT 0,

  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  outcome    TEXT CHECK (outcome IN ('done', 'replied', 'dropped')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at  TEXT,

  deadline_time    TEXT,     -- local 'HH:MM' on the deadline day (0006)
  checkin_time     TEXT,     -- local 'HH:MM' on the check-in day (0006)
  notes            TEXT,     -- (0007)
  duration_minutes INTEGER,  -- (0008)
  pull_key         TEXT,     -- the pull request this todo was made for (0014)

  CHECK ((status = 'closed') = (outcome IS NOT NULL)),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL)),
  -- An idea has no check-in. It may have a deadline.
  CHECK (kind <> 'idea' OR checkin_on IS NULL),
  -- A todo needs a deadline unless it was picked up from an idea.
  CHECK (kind <> 'todo' OR deadline IS NOT NULL OR started_on IS NOT NULL),
  -- A waiting-on knows when the ball left.
  CHECK (kind <> 'waiting' OR sent_on IS NOT NULL)
);

INSERT INTO items_new (
  id, client_id, project_id, contact_id, kind, title,
  deadline, idea_since, started_on, sent_on, checkin_on, last_chased_on, chase_count,
  status, outcome, created_at, updated_at, closed_at,
  deadline_time, checkin_time, notes, duration_minutes, pull_key
)
SELECT
  id, client_id, project_id, contact_id, kind, title,
  deadline, idea_since, started_on, sent_on, checkin_on, last_chased_on, chase_count,
  status, outcome, created_at, updated_at, closed_at,
  deadline_time, checkin_time, notes, duration_minutes, pull_key
FROM items;

DROP TABLE items;

ALTER TABLE items_new RENAME TO items;

-- The indexes went with the old table; these are the same five.
CREATE INDEX items_client_status ON items (client_id, status);
CREATE INDEX items_deadline ON items (deadline) WHERE status = 'open' AND kind = 'todo';
CREATE INDEX items_checkin ON items (checkin_on) WHERE status = 'open' AND kind = 'waiting';
CREATE INDEX items_ideas ON items (idea_since) WHERE status = 'open' AND kind = 'idea';
CREATE INDEX items_pull ON items (pull_key) WHERE pull_key IS NOT NULL;
