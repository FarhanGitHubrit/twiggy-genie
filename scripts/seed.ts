import { openDatabase } from '../src/database/db.ts';
import { seed } from '../src/database/seed.ts';

const db = openDatabase(process.env.DATABASE_PATH || './twiggy.sqlite');
try {
  console.log(seed(db));
} finally {
  db.close();
}
