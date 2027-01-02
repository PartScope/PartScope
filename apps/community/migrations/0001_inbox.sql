-- Apply only to the community D1 database. No workshop or catalog tables.
CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('request','fix','fit','feature','bug')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('wanted','working','review','live')),
  model TEXT NOT NULL DEFAULT '',
  issue INTEGER NOT NULL DEFAULT 0 CHECK (issue >= 0),
  sync TEXT NOT NULL DEFAULT '' CHECK (sync IN ('','sending','check')),
  match_key TEXT UNIQUE,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS topic_issue ON topics((kind IN ('request','fix')),issue) WHERE issue > 0;
CREATE INDEX IF NOT EXISTS topic_order ON topics(updated DESC,id);
CREATE TABLE IF NOT EXISTS progress (
  id INTEGER PRIMARY KEY,
  topic TEXT NOT NULL REFERENCES topics(id),
  stage TEXT NOT NULL,
  changed INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS topic_progress ON progress(topic,id);
CREATE TRIGGER IF NOT EXISTS record_start AFTER INSERT ON topics
BEGIN
  INSERT INTO progress(topic,stage,changed) VALUES(new.id,new.stage,new.updated);
END;
CREATE TRIGGER IF NOT EXISTS record_change AFTER UPDATE OF stage ON topics
WHEN old.stage != new.stage
BEGIN
  INSERT INTO progress(topic,stage,changed) VALUES(new.id,new.stage,new.updated);
END;
CREATE TABLE IF NOT EXISTS inbox (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('request','fix','fit','feature','bug','evidence')),
  subject TEXT NOT NULL,
  details TEXT NOT NULL,
  attachment TEXT NOT NULL DEFAULT '',
  match_key TEXT NOT NULL,
  target TEXT REFERENCES topics(id),
  decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','approved','merged','declined')),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  UNIQUE(owner,fingerprint)
);
CREATE INDEX IF NOT EXISTS pending_items ON inbox(decision,created);
CREATE INDEX IF NOT EXISTS contributors ON inbox(target,decision);
CREATE INDEX IF NOT EXISTS similar_items ON inbox(match_key,decision);
CREATE INDEX IF NOT EXISTS my_submissions ON inbox(owner,updated DESC);
CREATE TABLE IF NOT EXISTS participation (
  owner TEXT NOT NULL,
  topic TEXT NOT NULL REFERENCES topics(id),
  supported INTEGER NOT NULL DEFAULT 0,
  following INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(owner,topic)
);
CREATE INDEX IF NOT EXISTS support ON participation(topic,supported);
CREATE TABLE IF NOT EXISTS quotas (
  bucket TEXT PRIMARY KEY NOT NULL,
  expires INTEGER NOT NULL,
  used INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS expired ON quotas(expires);
-- Public history verified against the two closed PartScope-Models issues.
INSERT OR IGNORE INTO topics(id,kind,title,summary,stage,model,issue,match_key,created,updated)
VALUES
('cooj-mq5','request','COOJ MQ5','', 'live','cooj-mq5',33,'part:coojmq5',unixepoch('2026-12-31 01:57:39')*1000,unixepoch('2026-12-31 06:35:45')*1000),
('ncase-m3','request','NCASE M3','', 'live','ncase-m3',32,'part:ncasem3',unixepoch('2026-12-31 01:54:57')*1000,unixepoch('2026-12-31 06:35:51')*1000);
