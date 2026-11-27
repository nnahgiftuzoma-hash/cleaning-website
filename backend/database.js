const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const dataDirectory = path.join(__dirname, 'data');
fs.mkdirSync(dataDirectory, { recursive: true });

const databasePath = process.env.CLEANING_DB_PATH || path.join(dataDirectory, 'cleaning.sqlite');
const db = new Database(databasePath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS quote_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    service TEXT NOT NULL,
    message TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

const quoteColumns = db.pragma('table_info(quote_requests)');
if (!quoteColumns.some((column) => column.name === 'status')) {
  db.exec("ALTER TABLE quote_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'new'");
}

db.exec(`
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS admin_sessions (
    sid TEXT PRIMARY KEY,
    session_data TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at ON admin_sessions(expires_at);

  CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_phone TEXT,
    service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
    service_name TEXT NOT NULL,
    service_address TEXT NOT NULL,
    preferred_date TEXT NOT NULL,
    preferred_time TEXT NOT NULL DEFAULT 'Any time',
    additional_details TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_bookings_created_at ON bookings(created_at);
  CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
  CREATE INDEX IF NOT EXISTS idx_bookings_customer_email ON bookings(customer_email);
  CREATE INDEX IF NOT EXISTS idx_quote_requests_created_at ON quote_requests(created_at);
  CREATE INDEX IF NOT EXISTS idx_quote_requests_status ON quote_requests(status);
`);

const defaultServices = [
  ['regular-home', 'Regular Home Cleaning', 'Thoughtful upkeep for a calmer everyday.'],
  ['deep-cleaning', 'Deep Cleaning', 'A detailed refresh for the spaces that need extra care.'],
  ['move-in', 'Move-In Cleaning', 'A fresh, considered start in your new home.'],
  ['move-out', 'Move-Out Cleaning', 'Leave your space ready for what comes next.'],
  ['office', 'Office Cleaning', 'Welcoming, polished workspaces for your team.'],
  ['custom', 'Custom Cleaning', 'A tailored plan for your unique priorities.']
];

const addDefaultService = db.prepare(`
  INSERT OR IGNORE INTO services (slug, name, description)
  VALUES (?, ?, ?)
`);
const seedServices = db.transaction(() => {
  for (const service of defaultServices) {
    addDefaultService.run(...service);
  }
});
seedServices();

module.exports = db;
