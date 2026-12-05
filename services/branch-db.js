const { Pool } = require('pg');

function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

function createPool() {
  let connStr = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/publi_potage';
  connStr = connStr.replace(/&channel_binding=[^&]*/g, '').replace(/\?channel_binding=[^&]*&?/g, '?');
  const sslDisabled = /(\?|&)sslmode=disable/.test(connStr);
  return new Pool({
    connectionString: connStr,
    connectionTimeoutMillis: 10000,
    statement_timeout: 30000,
    ssl: sslDisabled ? false : (process.env.DATABASE_URL ? { rejectUnauthorized: false } : false)
  });
}

async function connect() {
  const pool = createPool();
  return {
    run: (sql, params) => pool.query(toPg(sql), params),
    get: async (sql, params) => (await pool.query(toPg(sql), params)).rows[0] || null,
    all: async (sql, params) => (await pool.query(toPg(sql), params)).rows,
    end: () => pool.end()
  };
}

module.exports = { connect, createPool };
