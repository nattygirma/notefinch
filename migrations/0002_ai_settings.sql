-- Settings > AI, for everyone using this copy: ai.enabled, ai.model, ai.effort.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Each AI reply, so a member can see what theirs cost. id is AppKeep's usage record; the price is filled in once it's known.
CREATE TABLE ai_uses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  price_micros INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX ai_uses_user ON ai_uses (user_id, at);
