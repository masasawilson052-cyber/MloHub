/**
 * Executes a SQL test file strictly against LOCAL Supabase Postgres (127.0.0.1:54322).
 * Hard-pinned to localhost; NEVER connects to staging or production.
 */
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const sqlRelPath = process.argv[2];
if (!sqlRelPath) {
  console.error('Usage: node scripts/run-local-sql-test.cjs <relative-sql-file>');
  process.exit(1);
}

const root = path.resolve(__dirname, '..');
const absSql = path.resolve(root, sqlRelPath);
if (!fs.existsSync(absSql)) {
  console.error(`SQL test file not found: ${absSql}`);
  process.exit(1);
}

const sqlContent = fs.readFileSync(absSql, 'utf8');
const localUrl = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

// Prefer local psql if installed on PATH, otherwise run via WSL psql pinned to 127.0.0.1:54322
const hasPsql = cp.spawnSync('psql', ['--version'], { stdio: 'ignore' }).status === 0;
let res;
if (hasPsql) {
  res = cp.spawnSync('psql', [localUrl, '-v', 'ON_ERROR_STOP=1'], {
    input: sqlContent,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
} else {
  res = cp.spawnSync(
    'wsl',
    [
      '-d',
      'Ubuntu-24.04',
      '-u',
      'root',
      '--',
      'docker',
      'exec',
      '-i',
      'supabase_db_MloHub_Expo',
      'psql',
      '-h',
      '127.0.0.1',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    {
      input: sqlContent,
      stdio: ['pipe', 'inherit', 'inherit'],
    }
  );
}

process.exit(res.status ?? 1);
