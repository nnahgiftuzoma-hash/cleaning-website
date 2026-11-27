const db = require('../database');

function getSessionAdmin(req) {
  const adminId = req.session && req.session.adminId;
  if (!adminId) {
    return null;
  }

  const admin = db.prepare('SELECT id, email FROM admins WHERE id = ?').get(adminId);
  if (!admin && req.session) {
    req.session.destroy(() => {});
  }
  return admin || null;
}

function requireAdmin(req, res, next) {
  const admin = getSessionAdmin(req);
  if (!admin) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  req.admin = admin;
  next();
}

function requireAdminPage(req, res, next) {
  const admin = getSessionAdmin(req);
  if (!admin) {
    return res.redirect('/admin/login.html');
  }

  req.admin = admin;
  next();
}

function requireSameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (origin) {
    let parsedOrigin;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      return res.status(403).json({ error: 'Request origin is not allowed' });
    }

    if (parsedOrigin.host !== req.get('host') || !['http:', 'https:'].includes(parsedOrigin.protocol)) {
      return res.status(403).json({ error: 'Request origin is not allowed' });
    }
  }

  if (req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'Cross-site request is not allowed' });
  }

  next();
}

module.exports = { getSessionAdmin, requireAdmin, requireAdminPage, requireSameOrigin };
