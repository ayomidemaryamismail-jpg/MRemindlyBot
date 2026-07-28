const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Add a Postgres plugin on Railway or set it locally.');
}

// Railway's internal Postgres URL doesn't need SSL; external ones often do.
// This flag setting works for both without extra config.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes('railway.internal')
    ? false
    : { rejectUnauthorized: false },
});

module.exports = pool;
