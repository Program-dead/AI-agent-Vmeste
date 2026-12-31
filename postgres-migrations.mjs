import { readFile } from 'node:fs/promises';

const migrations = [new URL('./migrations/001-demo.sql', import.meta.url)];

export async function migratePostgres(query) {
  await query('CREATE TABLE IF NOT EXISTS davai_schema_migrations (version INTEGER PRIMARY KEY)');
  const { rows } = await query('SELECT version FROM davai_schema_migrations ORDER BY version');
  if (rows.some(({ version }, index) => version !== index + 1 || version > migrations.length)) {
    throw new Error('Неподдерживаемая версия схемы PostgreSQL.');
  }
  for (let index = rows.length; index < migrations.length; index++) {
    await query(await readFile(migrations[index], 'utf8'));
    await query('INSERT INTO davai_schema_migrations (version) VALUES ($1)', [index + 1]);
  }
}
