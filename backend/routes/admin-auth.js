const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const db = require('../database');
const { getSessionAdmin, requireAdmin, requireSameOrigin } = require('../middleware/admin-auth');

const router = express.Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' }
});

router.get('/session', (req, res) => {
  const admin = getSessionAdmin(req);
  if (!admin) {
    return res.json({ authenticated: false });
  }
  res.json({ authenticated: true, email: admin.email });
});

router.post('/login', requireSameOrigin, loginLimiter, async (req, res, next) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || email.length > 254 || !password || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ error: 'Enter your email and password' });
  }

  try {
    const admin = db.prepare('SELECT id, email, password_hash FROM admins WHERE email = ? COLLATE NOCASE').get(email);
    const passwordMatches = admin && await bcrypt.compare(password, admin.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({ error: 'Email or password is incorrect' });
    }

    req.session.regenerate((error) => {
      if (error) {
        return next(error);
      }

      req.session.adminId = admin.id;
      req.session.adminEmail = admin.email;
      db.prepare('UPDATE admins SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?').run(admin.id);
      req.session.save((saveError) => {
        if (saveError) {
          return next(saveError);
        }
        res.json({ authenticated: true, email: admin.email });
      });
    });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', requireAdmin, requireSameOrigin, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) {
      return next(error);
    }
    res.clearCookie('solace.admin', { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' });
    res.status(204).end();
  });
});

module.exports = router;
