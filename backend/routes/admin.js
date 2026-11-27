const express = require('express');
const db = require('../database');

const router = express.Router();
const bookingStatuses = new Set(['pending', 'approved', 'rejected', 'completed']);
const enquiryStatuses = new Set(['new', 'contacted', 'closed']);
const allowedTimes = new Set(['Any time', 'Morning', 'Afternoon', 'Evening']);

const insertBooking = db.prepare(`
  INSERT INTO bookings (
    customer_name, customer_email, customer_phone, service_id, service_name,
    service_address, preferred_date, preferred_time, additional_details
  ) VALUES (
    @customerName, @customerEmail, @customerPhone, @serviceId, @serviceName,
    @serviceAddress, @preferredDate, @preferredTime, @additionalDetails
  )
`);
const getActiveService = db.prepare(`
  SELECT id, name FROM services
  WHERE active = 1 AND (slug = ? OR name = ? COLLATE NOCASE)
`);

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function safePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function getBookingFilters(query) {
  const filters = [];
  const params = {};
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
  const status = typeof query.status === 'string' ? query.status : '';
  const serviceId = typeof query.serviceId === 'string' ? query.serviceId : '';
  const date = typeof query.date === 'string' ? query.date : '';

  if (status && status !== 'all') {
    if (!bookingStatuses.has(status)) {
      return { error: 'Invalid booking status filter' };
    }
    filters.push('b.status = @status');
    params.status = status;
  }
  if (search) {
    filters.push(`(
      b.customer_name LIKE @search OR b.customer_email LIKE @search OR
      COALESCE(b.customer_phone, '') LIKE @search OR b.service_name LIKE @search OR
      b.service_address LIKE @search
    )`);
    params.search = `%${search}%`;
  }
  if (serviceId) {
    const parsedId = Number.parseInt(serviceId, 10);
    if (!Number.isSafeInteger(parsedId) || parsedId < 1) {
      return { error: 'Invalid service filter' };
    }
    filters.push('b.service_id = @serviceId');
    params.serviceId = parsedId;
  }
  if (date) {
    if (!isValidDate(date)) {
      return { error: 'Invalid date filter' };
    }
    filters.push('b.preferred_date = @date');
    params.date = date;
  }

  return { where: filters.length ? `WHERE ${filters.join(' AND ')}` : '', params };
}

function getBookingList(query, limitOverride) {
  const filters = getBookingFilters(query);
  if (filters.error) {
    return filters;
  }

  const limit = limitOverride || Math.min(Math.max(safePositiveInteger(query.limit, 50), 1), 100);
  const offset = safePositiveInteger(query.offset, 0);
  const items = db.prepare(`
    SELECT b.id, b.customer_name, b.customer_email, b.customer_phone, b.service_id,
      b.service_name, b.service_address, b.preferred_date, b.preferred_time,
      b.additional_details, b.status, b.created_at, b.updated_at
    FROM bookings b
    ${filters.where}
    ORDER BY b.created_at DESC, b.id DESC
    LIMIT @limit OFFSET @offset
  `).all({ ...filters.params, limit, offset });
  const total = db.prepare(`
    SELECT COUNT(*) AS total FROM bookings b ${filters.where}
  `).get(filters.params).total;

  return { items, total, limit, offset };
}

router.get('/overview', (req, res) => {
  const stats = db.prepare(`
    SELECT
      COUNT(*) AS totalBookings,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pendingBookings,
      SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approvedBookings,
      SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejectedBookings,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completedBookings
    FROM bookings
  `).get();
  const enquiries = db.prepare('SELECT COUNT(*) AS total FROM quote_requests').get().total;
  const services = db.prepare('SELECT COUNT(*) AS total FROM services WHERE active = 1').get().total;
  const weeklyBookings = db.prepare(`
    WITH RECURSIVE calendar(day, n) AS (
      SELECT date('now', '-6 days'), 0
      UNION ALL
      SELECT date(day, '+1 day'), n + 1 FROM calendar WHERE n < 6
    )
    SELECT calendar.day, COUNT(bookings.id) AS total
    FROM calendar
    LEFT JOIN bookings ON date(bookings.created_at) = calendar.day
    GROUP BY calendar.day
    ORDER BY calendar.day
  `).all();

  res.json({
    stats: {
      totalBookings: stats.totalBookings || 0,
      pendingBookings: stats.pendingBookings || 0,
      approvedBookings: stats.approvedBookings || 0,
      rejectedBookings: stats.rejectedBookings || 0,
      completedBookings: stats.completedBookings || 0,
      totalEnquiries: enquiries,
      activeServices: services
    },
    weeklyBookings,
    recentBookings: getBookingList({ limit: 6 }, 6).items
  });
});

router.get('/bookings', (req, res) => {
  const result = getBookingList(req.query);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  res.json(result);
});

router.get('/bookings/:id', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: 'Invalid booking ID' });
  }

  const booking = db.prepare(`
    SELECT id, customer_name, customer_email, customer_phone, service_id,
      service_name, service_address, preferred_date, preferred_time,
      additional_details, status, created_at, updated_at
    FROM bookings WHERE id = ?
  `).get(id);
  if (!booking) {
    return res.status(404).json({ error: 'Booking not found' });
  }
  res.json(booking);
});

router.patch('/bookings/:id/status', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const status = req.body && req.body.status;
  if (!Number.isSafeInteger(id) || id < 1 || !bookingStatuses.has(status)) {
    return res.status(400).json({ error: 'Invalid booking ID or status' });
  }

  const booking = db.prepare('SELECT status FROM bookings WHERE id = ?').get(id);
  if (!booking) {
    return res.status(404).json({ error: 'Booking not found' });
  }

  const transitions = {
    pending: new Set(['approved', 'rejected']),
    approved: new Set(['completed']),
    rejected: new Set(),
    completed: new Set()
  };
  if (!transitions[booking.status].has(status)) {
    return res.status(409).json({ error: `Cannot change a ${booking.status} booking to ${status}` });
  }

  const result = db.prepare(`
    UPDATE bookings SET status = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = ?
  `).run(status, id, booking.status);
  if (result.changes !== 1) {
    return res.status(409).json({ error: 'Booking status changed. Refresh and try again.' });
  }
  res.json({ id, status });
});

router.get('/customers', (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
  const limit = Math.min(Math.max(safePositiveInteger(req.query.limit, 50), 1), 100);
  const offset = safePositiveInteger(req.query.offset, 0);
  const params = {};
  const where = search
    ? `WHERE email LIKE @search OR name LIKE @search OR COALESCE(phone, '') LIKE @search`
    : '';
  if (search) {
    params.search = `%${search}%`;
  }

  const items = db.prepare(`
    WITH contact_records AS (
      SELECT customer_email AS email, customer_name AS name, customer_phone AS phone,
        'booking' AS source, created_at FROM bookings
      UNION ALL
      SELECT email, name, phone, 'enquiry' AS source, created_at FROM quote_requests
    ),
    customers AS (
      SELECT lower(email) AS email, MAX(name) AS name, MAX(phone) AS phone,
        SUM(CASE WHEN source = 'booking' THEN 1 ELSE 0 END) AS booking_count,
        SUM(CASE WHEN source = 'enquiry' THEN 1 ELSE 0 END) AS enquiry_count,
        MAX(created_at) AS last_activity
      FROM contact_records
      GROUP BY lower(email)
    )
    SELECT * FROM customers ${where}
    ORDER BY last_activity DESC
    LIMIT @limit OFFSET @offset
  `).all({ ...params, limit, offset });
  const total = db.prepare(`
    WITH contact_records AS (
      SELECT lower(customer_email) AS email, customer_name AS name, customer_phone AS phone FROM bookings
      UNION ALL
      SELECT lower(email) AS email, name, phone FROM quote_requests
    ),
    customers AS (
      SELECT email, MAX(name) AS name, MAX(phone) AS phone FROM contact_records GROUP BY email
    )
    SELECT COUNT(*) AS total FROM customers ${where}
  `).get(params).total;

  res.json({ items, total, limit, offset });
});

router.get('/customers/:email', (req, res) => {
  const email = req.params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Invalid customer email' });
  }

  const bookings = db.prepare(`
    SELECT id, customer_name, customer_email, customer_phone, service_name,
      service_address, preferred_date, preferred_time, additional_details,
      status, created_at
    FROM bookings WHERE customer_email = ? COLLATE NOCASE ORDER BY created_at DESC
  `).all(email);
  const enquiries = db.prepare(`
    SELECT id, name, email, phone, service, message, status, created_at
    FROM quote_requests WHERE email = ? COLLATE NOCASE ORDER BY created_at DESC
  `).all(email);
  const firstBooking = bookings[0];
  const firstEnquiry = enquiries[0];
  const contact = firstBooking || firstEnquiry;
  if (!contact) {
    return res.status(404).json({ error: 'Customer not found' });
  }

  res.json({
    name: firstBooking ? firstBooking.customer_name : firstEnquiry.name,
    email,
    phone: firstBooking ? firstBooking.customer_phone : firstEnquiry.phone,
    bookings,
    enquiries
  });
});

router.get('/services', (req, res) => {
  const items = db.prepare(`
    SELECT id, slug, name, description, active, created_at, updated_at
    FROM services ORDER BY active DESC, name COLLATE NOCASE
  `).all().map((service) => ({ ...service, active: Boolean(service.active) }));
  res.json({ items });
});

router.post('/services', (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  if (name.length < 2 || name.length > 100 || description.length > 500) {
    return res.status(400).json({ error: 'Enter a service name under 100 characters and description under 500 characters' });
  }

  const slug = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!slug) {
    return res.status(400).json({ error: 'Service name must include letters or numbers' });
  }
  if (db.prepare('SELECT 1 FROM services WHERE slug = ?').get(slug)) {
    return res.status(409).json({ error: 'A service with that name already exists' });
  }

  const result = db.prepare('INSERT INTO services (slug, name, description) VALUES (?, ?, ?)')
    .run(slug, name, description);
  res.status(201).json(db.prepare(`
    SELECT id, slug, name, description, active, created_at, updated_at
    FROM services WHERE id = ?
  `).get(result.lastInsertRowid));
});

router.put('/services/:id', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  if (!Number.isSafeInteger(id) || id < 1 || name.length < 2 || name.length > 100 || description.length > 500) {
    return res.status(400).json({ error: 'Invalid service details' });
  }

  const service = db.prepare('SELECT id FROM services WHERE id = ?').get(id);
  if (!service) {
    return res.status(404).json({ error: 'Service not found' });
  }
  const slug = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const duplicate = db.prepare('SELECT id FROM services WHERE slug = ? AND id != ?').get(slug, id);
  if (duplicate) {
    return res.status(409).json({ error: 'A service with that name already exists' });
  }

  db.prepare(`
    UPDATE services SET slug = ?, name = ?, description = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(slug, name, description, id);
  res.json(db.prepare(`
    SELECT id, slug, name, description, active, created_at, updated_at
    FROM services WHERE id = ?
  `).get(id));
});

router.patch('/services/:id/active', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isSafeInteger(id) || id < 1 || typeof req.body?.active !== 'boolean') {
    return res.status(400).json({ error: 'Specify whether the service should be active' });
  }

  const result = db.prepare(`
    UPDATE services SET active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(req.body.active ? 1 : 0, id);
  if (result.changes !== 1) {
    return res.status(404).json({ error: 'Service not found' });
  }
  res.json({ id, active: req.body.active });
});

router.get('/enquiries', (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
  if (status && status !== 'all' && !enquiryStatuses.has(status)) {
    return res.status(400).json({ error: 'Invalid enquiry status filter' });
  }

  const filters = [];
  const params = {};
  if (status && status !== 'all') {
    filters.push('status = @status');
    params.status = status;
  }
  if (search) {
    filters.push('(name LIKE @search OR email LIKE @search OR service LIKE @search)');
    params.search = `%${search}%`;
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const items = db.prepare(`
    SELECT id, name, email, phone, service, message, status, created_at
    FROM quote_requests ${where}
    ORDER BY created_at DESC, id DESC
    LIMIT 100
  `).all(params);
  res.json({ items });
});

router.patch('/enquiries/:id/status', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const status = req.body && req.body.status;
  if (!Number.isSafeInteger(id) || id < 1 || !enquiryStatuses.has(status)) {
    return res.status(400).json({ error: 'Invalid enquiry ID or status' });
  }

  const result = db.prepare('UPDATE quote_requests SET status = ? WHERE id = ?').run(status, id);
  if (result.changes !== 1) {
    return res.status(404).json({ error: 'Enquiry not found' });
  }
  res.json({ id, status });
});

module.exports = router;
