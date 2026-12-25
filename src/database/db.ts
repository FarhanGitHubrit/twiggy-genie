import { DatabaseSync } from 'node:sqlite';
import { migrations } from './migrations.ts';

export function transaction<T>(db: DatabaseSync, write: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = write();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function migrate(db: DatabaseSync) {
  transaction(db, () => {
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if (version > migrations.length) throw new Error('Unsupported schema version');
    for (const sql of migrations.slice(version)) db.exec(sql);
  });
}

export function openDatabase(path: string) {
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 5000 });
  try {
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
