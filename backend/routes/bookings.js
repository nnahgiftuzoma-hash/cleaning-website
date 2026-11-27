const express = require('express');
const db = require('../database');

const router = express.Router();
const insertBooking = db.prepare(`
  INSERT INTO bookings (
    customer_name, customer_email, customer_phone, service_id, service_name,
    service_address, preferred_date, preferred_time, additional_details
  ) VALUES (
    @name, @email, @phone, @serviceId, @serviceName,
    @address, @date, @time, @details
  )
`);
const getServiceBySlugOrName = db.prepare(`
  SELECT id, name FROM services
  WHERE active = 1 AND (slug = ? OR name = ? COLLATE NOCASE)
`);
const getServiceById = db.prepare('SELECT id, name FROM services WHERE active = 1 AND id = ?');

function getString(body, ...keys) {
  for (const key of keys) {
    if (typeof body[key] === 'string') {
      return body[key].trim();
    }
  }
  return '';
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

router.get('/services', (req, res) => {
  const items = db.prepare(`
    SELECT id, slug, name, description FROM services
    WHERE active = 1 ORDER BY name COLLATE NOCASE
  `).all();
  res.json({ items });
});

router.post('/bookings', (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'A JSON object is required' });
  }

  const name = getString(body, 'customerName', 'Name', 'name');
  const email = getString(body, 'customerEmail', 'Email', 'email').toLowerCase();
  const phone = getString(body, 'customerPhone', 'Phone', 'phone');
  const serviceValue = body.serviceId ?? body.Service ?? body.service;
  const address = getString(body, 'serviceAddress', 'Service address', 'address');
  const preferredDate = getString(body, 'preferredDate', 'Preferred date', 'date');
  const requestedTime = getString(body, 'preferredTime', 'Preferred time', 'time');
  const details = getString(body, 'additionalDetails', 'Additional details', 'details');

  if (name.length < 2 || name.length > 100) {
    return res.status(400).json({ error: 'Name must be between 2 and 100 characters' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }
  if (phone.length > 40 || address.length < 5 || address.length > 300 || details.length > 2000) {
    return res.status(400).json({ error: 'Check the phone, address and additional details fields' });
  }
  if (!isValidDate(preferredDate) || preferredDate < new Date().toISOString().slice(0, 10)) {
    return res.status(400).json({ error: 'Choose a valid date that is not in the past' });
  }

  const preferredTime = requestedTime || 'Any time';
  if (!['Any time', 'Morning', 'Afternoon', 'Evening'].includes(preferredTime)) {
    return res.status(400).json({ error: 'Choose a valid preferred time' });
  }

  let service;
  if (Number.isSafeInteger(serviceValue) || (typeof serviceValue === 'string' && /^\d+$/.test(serviceValue))) {
    service = getServiceById.get(Number(serviceValue));
  } else if (typeof serviceValue === 'string') {
    service = getServiceBySlugOrName.get(serviceValue, serviceValue);
  }
  if (!service) {
    return res.status(400).json({ error: 'Choose an available cleaning service' });
  }

  const result = insertBooking.run({
    name,
    email,
    phone: phone || null,
    serviceId: service.id,
    serviceName: service.name,
    address,
    date: preferredDate,
    time: preferredTime,
    details: details || null
  });

  res.status(201).json({
    message: 'Your booking request has been received. We will be in touch soon.',
    bookingId: result.lastInsertRowid,
    status: 'pending'
  });
});

module.exports = router;
