import { EnvSchema } from '@eassyupaay/shared';
import { openDatabase } from './connection.js';
import { runMigrations } from './migrator.js';

const env = EnvSchema.parse(process.env);
const db = openDatabase(env.DATABASE_PATH);

try {
  const result = runMigrations(db);
  console.log(
    JSON.stringify({
      level: 'info',
      message: 'Database migrations completed',
      databasePath: env.DATABASE_PATH,
      applied: result.applied,
      totalApplied: result.totalApplied,
    }),
  );
} finally {
  db.close();
}
