const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');
const db = require('./database');
const SQLiteSessionStore = require('./session-store');
const bookingRouter = require('./routes/bookings');
const adminAuthRouter = require('./routes/admin-auth');
const adminRouter = require('./routes/admin');
const { getSessionAdmin, requireAdmin, requireAdminPage, requireSameOrigin } = require('./middleware/admin-auth');

const app = express();
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT) || 3000;
const frontendDirectory = path.join(__dirname, '..', 'frontend');
const sessionLifetime = 8 * 60 * 60 * 1000;

function getSessionSecret() {
  if (process.env.SESSION_SECRET) {
    if (process.env.SESSION_SECRET.length < 32) {
      throw new Error('SESSION_SECRET must contain at least 32 characters');
    }
    return process.env.SESSION_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Set SESSION_SECRET before starting in production');
  }

  const secretPath = path.join(__dirname, 'data', 'session-secret');
  try {
    return fs.readFileSync(secretPath, 'utf8').trim();
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }

  const secret = crypto.randomBytes(64).toString('hex');
  try {
    fs.writeFileSync(secretPath, secret, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    return secret;
  } catch (error) {
    if (error.code !== 'EEXIST') {
      throw error;
    }
    return fs.readFileSync(secretPath, 'utf8').trim();
  }
}

app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'https://images.unsplash.com'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: '100kb' }));
app.use(session({
  name: 'solace.admin',
  secret: getSessionSecret(),
  store: new SQLiteSessionStore(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: sessionLifetime
  }
}));

const insertQuote = db.prepare(`
  INSERT INTO quote_requests (name, email, phone, service, message)
  VALUES (@name, @email, @phone, @service, @message)
`);
const quoteServices = new Set(['regular-home', 'deep-cleaning', 'move-in-out', 'office', 'custom']);

app.post('/api/quotes', (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'A JSON object is required' });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const service = typeof body.service === 'string' ? body.service : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  if (name.length < 2 || name.length > 100) {
    return res.status(400).json({ error: 'Name must be between 2 and 100 characters' });
  }
  if (!validEmail || email.length > 254) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }
  if (phone.length > 40 || !quoteServices.has(service) || message.length > 2000) {
    return res.status(400).json({ error: 'Check the phone, service and message fields' });
  }

  const result = insertQuote.run({
    name,
    email,
    phone: phone || null,
    service,
    message: message || null
  });

  res.status(201).json({
    message: 'Thank you. Your quote request has been received.',
    requestId: result.lastInsertRowid
  });
});

app.use('/api', bookingRouter);
app.use('/api/admin/auth', adminAuthRouter);
app.use('/api/admin', requireAdmin, requireSameOrigin, adminRouter);

app.get('/admin', (req, res) => {
  res.redirect(getSessionAdmin(req) ? '/admin/dashboard.html' : '/admin/login.html');
});
app.get('/admin/login.html', (req, res) => {
  if (getSessionAdmin(req)) {
    return res.redirect('/admin/dashboard.html');
  }
  res.sendFile(path.join(frontendDirectory, 'admin', 'login.html'));
});
app.get('/admin/dashboard.html', requireAdminPage, (req, res) => {
  res.sendFile(path.join(frontendDirectory, 'admin', 'dashboard.html'));
});

app.use(express.static(frontendDirectory, { index: 'index.html' }));

app.get('/api/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok' });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }

  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const server = app.listen(port, host, () => {
  console.log(`Server listening at http://${host}:${port}`);
});

server.on('error', (err) => {
  console.error('Failed to start server:', err);
  db.close();
  process.exitCode = 1;
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
