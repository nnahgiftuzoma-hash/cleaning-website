const session = require('express-session');
const db = require('./database');

const defaultSessionLifetime = 8 * 60 * 60 * 1000;

class SQLiteSessionStore extends session.Store {
  constructor() {
    super();
    this.findSession = db.prepare('SELECT session_data, expires_at FROM admin_sessions WHERE sid = ?');
    this.saveSession = db.prepare(`
      INSERT INTO admin_sessions (sid, session_data, expires_at)
      VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET
        session_data = excluded.session_data,
        expires_at = excluded.expires_at
    `);
    this.updateExpiry = db.prepare('UPDATE admin_sessions SET expires_at = ? WHERE sid = ?');
    this.deleteSession = db.prepare('DELETE FROM admin_sessions WHERE sid = ?');
    this.deleteExpired = db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?');
  }

  get(sid, callback) {
    try {
      const row = this.findSession.get(sid);
      if (!row || row.expires_at <= Date.now()) {
        this.deleteSession.run(sid);
        return callback(null, null);
      }

      callback(null, JSON.parse(row.session_data));
    } catch (error) {
      callback(error);
    }
  }

  set(sid, sessionData, callback) {
    try {
      const expiresAt = this.expiryFor(sessionData);
      this.saveSession.run(sid, JSON.stringify(sessionData), expiresAt);
      this.deleteExpired.run(Date.now());
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  touch(sid, sessionData, callback) {
    try {
      this.updateExpiry.run(this.expiryFor(sessionData), sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  destroy(sid, callback) {
    try {
      this.deleteSession.run(sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  expiryFor(sessionData) {
    const cookie = sessionData.cookie || {};
    const expiry = cookie.expires ? new Date(cookie.expires).getTime() : NaN;
    return Number.isFinite(expiry) ? expiry : Date.now() + (cookie.originalMaxAge || defaultSessionLifetime);
  }
}

module.exports = SQLiteSessionStore;
