import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface Store {
  load(): string | null;
  save(text: string): void;
  /** Keeps a snapshot that could not be read, in case it matters later. */
  setAside(text: string): void;
}

/** Keeps one snapshot in SQLite. Each save is a single statement, so a single transaction. */
export function openStore(dataDir: string): Store & { close(): void } {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'kingdom-party.sqlite'));
  db.exec(
    'CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL) STRICT',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS unreadable (found_at TEXT NOT NULL, json TEXT NOT NULL) STRICT',
  );
  const read = db.prepare('SELECT json FROM snapshot WHERE id = 1');
  const write = db.prepare(
    'INSERT INTO snapshot (id, json) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET json = excluded.json',
  );
  const keep = db.prepare("INSERT INTO unreadable (found_at, json) VALUES (datetime('now'), ?)");
  return {
    load: () => (read.get()?.['json'] as string | undefined) ?? null,
    save: (text) => void write.run(text),
    setAside: (text) => void keep.run(text),
    close: () => db.close(),
  };
}
