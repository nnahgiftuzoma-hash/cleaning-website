const bcrypt = require('bcryptjs');
const db = require('../database');

async function main() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('Set ADMIN_EMAIL to a valid email address before creating an admin account.');
  }
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('Set ADMIN_PASSWORD to at least 12 characters and no more than 72 UTF-8 bytes.');
  }
  if (db.prepare('SELECT 1 FROM admins WHERE email = ? COLLATE NOCASE').get(email)) {
    throw new Error('An admin account with that email already exists.');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  db.prepare('INSERT INTO admins (email, password_hash) VALUES (?, ?)').run(email, passwordHash);
  console.log(`Admin account created for ${email}.`);
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
