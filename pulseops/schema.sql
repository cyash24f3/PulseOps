PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS monitors (
    id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, interval INTEGER NOT NULL,
    deadline REAL NOT NULL, failures INTEGER NOT NULL, successes INTEGER NOT NULL,
    state TEXT NOT NULL, streak INTEGER DEFAULT 0, since TEXT, revision INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS incidents (
    id INTEGER PRIMARY KEY, monitor TEXT NOT NULL REFERENCES monitors(id),
    first_failure TEXT NOT NULL, detected TEXT NOT NULL, first_signal TEXT,
    resolved TEXT, reason TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active ON incidents(monitor) WHERE resolved IS NULL;
CREATE INDEX IF NOT EXISTS recent_incidents ON incidents(monitor,detected DESC);
CREATE TABLE IF NOT EXISTS checks (
    id INTEGER PRIMARY KEY, monitor TEXT NOT NULL REFERENCES monitors(id),
    at TEXT NOT NULL, outcome TEXT NOT NULL, ms REAL NOT NULL, code INTEGER, state TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recent_checks ON checks(monitor,at DESC);
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY, incident INTEGER REFERENCES incidents(id) ON DELETE CASCADE,
    at TEXT NOT NULL, kind TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS incident_events ON events(incident,at);
PRAGMA user_version = 1;
CREATE INDEX IF NOT EXISTS check_sequence ON checks(monitor,id DESC);
