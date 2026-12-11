-- A set can be made from several things: a lecture, its slides, a chapter. sets.source_* stay as the first one's.
CREATE TABLE sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  name TEXT,
  url TEXT,
  chars INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX sources_set ON sources (set_id);
ALTER TABLE passages ADD COLUMN source_id INTEGER;
CREATE INDEX passages_source ON passages (source_id);
-- Whether something was added or taken away since the notes were written.
ALTER TABLE sets ADD COLUMN notes_stale INTEGER NOT NULL DEFAULT 0;

INSERT INTO sources (set_id, kind, name, url, chars, created_at) SELECT id, source_kind, source_name, source_url, chars, created_at FROM sets WHERE chars > 0;
UPDATE passages SET source_id = (SELECT s.id FROM sources s WHERE s.set_id = passages.set_id);

-- Audio lessons: what's said, then each part's sound (in MEDIA, at lessons/<id>/<n>).
CREATE TABLE lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  style TEXT NOT NULL,
  script TEXT NOT NULL,
  -- Gemini's names for who's talking: {"a":"Kore","b":"Puck"}
  voices TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX lessons_set ON lessons (set_id);
-- seconds is empty while a part is being recorded.
CREATE TABLE lesson_parts (
  lesson_id INTEGER NOT NULL,
  n INTEGER NOT NULL,
  seconds REAL,
  started_at INTEGER NOT NULL,
  PRIMARY KEY (lesson_id, n)
);
