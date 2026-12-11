-- Everything belongs to one member (user_id): people on the same AppKeep account don't see each other's studying.
CREATE TABLE courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'yellow',
  exam_date TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX courses_user ON courses (user_id);

CREATE TABLE sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  course_id INTEGER,
  title TEXT NOT NULL,
  source_kind TEXT NOT NULL DEFAULT 'text',
  source_name TEXT,
  source_url TEXT,
  chars INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  share_token TEXT,
  busy_until INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  opened_at TEXT NOT NULL
);
CREATE INDEX sets_user ON sets (user_id, opened_at);
CREATE UNIQUE INDEX sets_share ON sets (share_token);

-- The material itself, in passages small enough to pick from when answering a question.
CREATE TABLE passages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL,
  n INTEGER NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX passages_set ON passages (set_id, n);

CREATE TABLE cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  state INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL DEFAULT 0,
  fsrs TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX cards_set ON cards (set_id);
CREATE INDEX cards_due ON cards (user_id, state, due);

CREATE TABLE reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  was_new INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);
CREATE INDEX reviews_user ON reviews (user_id, at);

CREATE TABLE questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  prompt TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '[]',
  answer TEXT NOT NULL,
  explain TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX questions_set ON questions (set_id);

CREATE TABLE attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  score REAL NOT NULL,
  total INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX attempts_set ON attempts (set_id, at);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX messages_set ON messages (set_id, id);
