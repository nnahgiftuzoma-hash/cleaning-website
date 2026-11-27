const state = {
  view: 'overview',
  bookingOffset: 0,
  bookingLimit: 50,
  bookingTotal: 0,
  toastTimer: null
};

const viewTitles = {
  overview: 'Overview',
  bookings: 'Bookings',
  customers: 'Customers',
  services: 'Services',
  enquiries: 'Enquiries'
};

const statusLabels = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  completed: 'Completed',
  new: 'New',
  contacted: 'Contacted',
  closed: 'Closed'
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function formatDate(value, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!value) {
    return '—';
  }
  const date = new Date(`${String(value).replace(' ', 'T').slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, options).format(date);
}

function formatDateTime(value) {
  if (!value) {
    return '—';
  }
  const date = new Date(String(value).replace(' ', 'T') + (String(value).endsWith('Z') ? '' : 'Z'));
  return Number.isNaN(date.getTime())
    ? escapeHtml(value)
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatStatus(status) {
  return statusLabels[status] || status;
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers
  });
  let result = null;
  if (response.status !== 204) {
    result = await response.json();
  }

  if (response.status === 401) {
    window.location.replace('/admin/login.html');
    throw new Error('Your session has expired. Please sign in again.');
  }
  if (!response.ok) {
    throw new Error(result?.error || 'The request could not be completed.');
  }
  return result;
}

function showToast(message, isError = false) {
  const toast = document.getElementById('admin-toast');
  toast.textContent = message;
  toast.classList.toggle('is-error', isError);
  toast.classList.add('is-visible');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 3300);
}

function setView(view) {
  if (!viewTitles[view]) {
    return;
  }
  state.view = view;
  document.querySelectorAll('.view-panel').forEach((panel) => {
    const active = panel.id === `view-${view}`;
    panel.hidden = !active;
    panel.classList.toggle('is-visible', active);
  });
  document.querySelectorAll('.sidebar-link').forEach((link) => {
    const active = link.dataset.view === view;
    link.classList.toggle('is-active', active);
    if (active) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
  document.getElementById('topbar-section').textContent = viewTitles[view];
  document.getElementById('admin-sidebar').classList.remove('is-open');
  document.getElementById('sidebar-scrim').classList.remove('is-visible');
  document.getElementById('sidebar-toggle').setAttribute('aria-expanded', 'false');
  loadView(view).catch((error) => showToast(error.message, true));
}

async function loadView(view) {
  if (view === 'overview') {
    await loadOverview();
  } else if (view === 'bookings') {
    await Promise.all([loadBookings(), loadServiceFilters()]);
  } else if (view === 'customers') {
    await loadCustomers();
  } else if (view === 'services') {
    await loadServices();
  } else if (view === 'enquiries') {
    await loadEnquiries();
  }
}

function statusPill(status) {
  const safeStatus = /^[a-z]+$/.test(status) ? status : 'pending';
  return `<span class="status-pill status--${safeStatus}">${escapeHtml(formatStatus(status))}</span>`;
}

function bookingActionButtons(booking) {
  const id = Number(booking.id);
  const actions = [`<button class="table-action" type="button" data-action="booking-details" data-booking-id="${id}">Details</button>`];
  if (booking.status === 'pending') {
    actions.push(`<button class="table-action table-action--approve" type="button" data-action="booking-status" data-booking-id="${id}" data-status="approved">Approve</button>`);
    actions.push(`<button class="table-action table-action--reject" type="button" data-action="booking-status" data-booking-id="${id}" data-status="rejected">Reject</button>`);
  } else if (booking.status === 'approved') {
    actions.push(`<button class="table-action table-action--approve" type="button" data-action="booking-status" data-booking-id="${id}" data-status="completed">Complete</button>`);
  }
  return `<div class="row-actions">${actions.join('')}</div>`;
}

function renderBookingRow(booking, compact = false) {
  const id = Number(booking.id);
  const customerName = escapeHtml(booking.customer_name);
  const email = escapeHtml(booking.customer_email);
  const date = escapeHtml(formatDate(booking.preferred_date));
  const service = escapeHtml(booking.service_name);
  if (compact) {
    return `<tr>
      <td class="customer-cell"><button class="customer-link" type="button" data-action="customer-details" data-email="${email}">${customerName}</button><small>${email}</small></td>
      <td>${service}</td><td>${date}</td><td>${statusPill(booking.status)}</td>
      <td>${bookingActionButtons(booking)}</td>
    </tr>`;
  }
  const time = escapeHtml(booking.preferred_time || 'Any time');
  return `<tr>
    <td class="customer-cell"><button class="customer-link" type="button" data-action="customer-details" data-email="${email}">${customerName}</button><small>${email}</small></td>
    <td>${service}</td><td>${date}<small class="table-subline">${time}</small></td>
    <td>${statusPill(booking.status)}</td><td>${bookingActionButtons(booking)}</td>
  </tr>`;
}

function renderEmptyRow(columnCount, message) {
  return `<tr><td colspan="${columnCount}"><div class="empty-state">${escapeHtml(message)}</div></td></tr>`;
}

async function loadOverview() {
  const [overview, pending] = await Promise.all([
    api('/api/admin/overview'),
    api('/api/admin/bookings?status=pending&limit=3')
  ]);
  const stats = overview.stats;
  document.getElementById('stat-total').textContent = stats.totalBookings;
  document.getElementById('stat-pending').textContent = stats.pendingBookings;
  document.getElementById('stat-approved').textContent = stats.approvedBookings;
  document.getElementById('stat-completed').textContent = stats.completedBookings;
  document.getElementById('attention-count').textContent = stats.pendingBookings;
  const pendingCount = document.getElementById('pending-nav-count');
  pendingCount.textContent = stats.pendingBookings;
  pendingCount.hidden = stats.pendingBookings < 1;

  renderBookingsChart(overview.weeklyBookings || []);
  const pendingPreview = document.getElementById('pending-preview');
  pendingPreview.innerHTML = pending.items.length
    ? pending.items.map((booking) => `<div class="pending-item">
        <div><strong>${escapeHtml(booking.customer_name)}</strong><small>${escapeHtml(booking.service_name)} · ${escapeHtml(formatDate(booking.preferred_date))}</small></div>
        ${statusPill(booking.status)}
      </div>`).join('')
    : '<div class="pending-empty">You’re all caught up. No requests are waiting.</div>';
  document.getElementById('recent-bookings').innerHTML = overview.recentBookings.length
    ? overview.recentBookings.map((booking) => renderBookingRow(booking, true)).join('')
    : renderEmptyRow(5, 'No bookings have been received yet.');
}

function renderBookingsChart(days) {
  const chart = document.getElementById('bookings-chart');
  if (!days.length) {
    chart.innerHTML = '<p class="pending-empty">No booking activity yet.</p>';
    return;
  }

  const max = Math.max(...days.map((day) => Number(day.total)), 1);
  const today = new Date().toISOString().slice(0, 10);
  chart.innerHTML = days.map((day) => {
    const total = Number(day.total) || 0;
    const height = total ? Math.max(6, Math.round((total / max) * 100)) : 3;
    const label = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
      .format(new Date(`${day.day}T12:00:00`));
    const isToday = day.day === today ? ' is-today' : '';
    return `<div class="chart-day${isToday}" title="${escapeHtml(day.day)}: ${total} booking${total === 1 ? '' : 's'}">
      <div class="chart-bar-track"><div class="chart-bar" style="--bar-height:${height}%"></div></div>
      <small>${escapeHtml(label)}</small>
    </div>`;
  }).join('');
}

async function loadBookings() {
  const params = new URLSearchParams({
    limit: String(state.bookingLimit),
    offset: String(state.bookingOffset)
  });
  const search = document.getElementById('booking-search').value.trim();
  const status = document.getElementById('booking-status-filter').value;
  const serviceId = document.getElementById('booking-service-filter').value;
  const date = document.getElementById('booking-date-filter').value;
  if (search) params.set('search', search);
  if (status !== 'all') params.set('status', status);
  if (serviceId) params.set('serviceId', serviceId);
  if (date) params.set('date', date);

  const result = await api(`/api/admin/bookings?${params}`);
  state.bookingTotal = result.total;
  document.getElementById('booking-result-total').textContent = `${result.total} booking${result.total === 1 ? '' : 's'}`;
  document.getElementById('bookings-table').innerHTML = result.items.length
    ? result.items.map((booking) => renderBookingRow(booking)).join('')
    : renderEmptyRow(5, 'No bookings match these filters.');

  const start = result.total ? result.offset + 1 : 0;
  const end = Math.min(result.offset + result.items.length, result.total);
  document.getElementById('bookings-range').textContent = `Showing ${start}–${end} of ${result.total}`;
  document.getElementById('bookings-prev').disabled = result.offset === 0;
  document.getElementById('bookings-next').disabled = result.offset + result.items.length >= result.total;
}

async function loadServiceFilters() {
  const result = await api('/api/admin/services');
  const select = document.getElementById('booking-service-filter');
  const selected = select.value;
  select.innerHTML = '<option value="">All services</option>' + result.items.map((service) =>
    `<option value="${Number(service.id)}">${escapeHtml(service.name)}${service.active ? '' : ' (inactive)'}</option>`
  ).join('');
  if ([...select.options].some((option) => option.value === selected)) {
    select.value = selected;
  }
}

async function loadCustomers() {
  const search = document.getElementById('customer-search').value.trim();
  const params = new URLSearchParams({ limit: '100' });
  if (search) params.set('search', search);
  const result = await api(`/api/admin/customers?${params}`);
  document.getElementById('customer-result-total').textContent = `${result.total} customer${result.total === 1 ? '' : 's'}`;
  document.getElementById('customers-table').innerHTML = result.items.length
    ? result.items.map((customer) => {
      const email = escapeHtml(customer.email);
      return `<tr>
        <td class="customer-cell customer-table-name"><button class="customer-link" type="button" data-action="customer-details" data-email="${email}">${escapeHtml(customer.name)}</button></td>
        <td><a href="mailto:${email}">${email}</a></td><td>${escapeHtml(customer.phone || '—')}</td>
        <td>${Number(customer.booking_count)}</td><td>${Number(customer.enquiry_count)}</td><td>${escapeHtml(formatDateTime(customer.last_activity))}</td>
        <td><button class="table-action" type="button" data-action="customer-details" data-email="${email}">View</button></td>
      </tr>`;
    }).join('')
    : renderEmptyRow(7, 'Customer records will appear here after a booking or quote request.');
}

async function loadServices() {
  const result = await api('/api/admin/services');
  const grid = document.getElementById('services-grid');
  grid.innerHTML = result.items.length ? result.items.map((service) => {
    const isActive = Boolean(service.active);
    return `<article class="service-admin-card">
      <div class="service-admin-top"><span class="service-admin-icon" aria-hidden="true">✳</span><span class="service-state${isActive ? ' is-active' : ''}">${isActive ? 'Active' : 'Inactive'}</span></div>
      <h2>${escapeHtml(service.name)}</h2><p>${escapeHtml(service.description || 'No description added yet.')}</p>
      <div class="service-admin-footer"><span class="service-state${isActive ? ' is-active' : ''}">${isActive ? 'Visible to customers' : 'Not available to customers'}</span>
        <div class="service-admin-actions">
          <button class="table-action" type="button" data-action="edit-service" data-service-id="${Number(service.id)}" data-name="${escapeHtml(service.name)}" data-description="${escapeHtml(service.description)}">Edit</button>
          <button class="table-action" type="button" data-action="toggle-service" data-service-id="${Number(service.id)}" data-active="${String(isActive)}">${isActive ? 'Deactivate' : 'Activate'}</button>
        </div>
      </div>
    </article>`;
  }).join('') : '<section class="panel empty-state">No services in the catalog yet. Add the services your team provides.</section>';
}

async function loadEnquiries() {
  const params = new URLSearchParams();
  const status = document.getElementById('enquiry-status-filter').value;
  const search = document.getElementById('enquiry-search').value.trim();
  if (status !== 'all') params.set('status', status);
  if (search) params.set('search', search);
  const result = await api(`/api/admin/enquiries?${params}`);
  document.getElementById('enquiry-result-total').textContent = result.items.length === 1
    ? '1 enquiry'
    : `${result.items.length} enquiries`;
  document.getElementById('enquiries-table').innerHTML = result.items.length
    ? result.items.map((enquiry) => {
      const email = escapeHtml(enquiry.email);
      return `<tr>
        <td class="customer-cell"><button class="customer-link" type="button" data-action="customer-details" data-email="${email}">${escapeHtml(enquiry.name)}</button><small>${email}</small></td>
        <td>${escapeHtml(enquiry.service)}</td><td class="enquiry-message">${escapeHtml(enquiry.message || '—')}</td>
        <td>${escapeHtml(formatDateTime(enquiry.created_at))}</td><td>${statusPill(enquiry.status)}</td>
        <td><select class="enquiry-status-select" data-enquiry-id="${Number(enquiry.id)}" aria-label="Update enquiry status for ${email}">
          ${['new', 'contacted', 'closed'].map((option) => `<option value="${option}"${enquiry.status === option ? ' selected' : ''}>${formatStatus(option)}</option>`).join('')}
        </select></td>
      </tr>`;
    }).join('')
    : renderEmptyRow(6, 'No quote enquiries match this view.');
}

function openDialog(dialog) {
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

function closeDialog(dialog) {
  if (typeof dialog.close === 'function') {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

async function showBookingDetails(id) {
  const booking = await api(`/api/admin/bookings/${id}`);
  const content = document.getElementById('booking-detail-content');
  const phone = booking.customer_phone
    ? `<a href="tel:${encodeURIComponent(booking.customer_phone)}">${escapeHtml(booking.customer_phone)}</a>`
    : 'Not provided';
  content.innerHTML = `<div class="detail-grid">
    <div class="detail-item"><span class="detail-label">Customer</span><div class="detail-value">${escapeHtml(booking.customer_name)}</div></div>
    <div class="detail-item"><span class="detail-label">Booking status</span><div class="detail-value">${statusPill(booking.status)}</div></div>
    <div class="detail-item"><span class="detail-label">Email</span><div class="detail-value"><a href="mailto:${escapeHtml(booking.customer_email)}">${escapeHtml(booking.customer_email)}</a></div></div>
    <div class="detail-item"><span class="detail-label">Phone</span><div class="detail-value">${phone}</div></div>
    <div class="detail-item"><span class="detail-label">Cleaning service</span><div class="detail-value">${escapeHtml(booking.service_name)}</div></div>
    <div class="detail-item"><span class="detail-label">Preferred date &amp; time</span><div class="detail-value">${escapeHtml(formatDate(booking.preferred_date))} · ${escapeHtml(booking.preferred_time)}</div></div>
    <div class="detail-item detail-item--full"><span class="detail-label">Service address</span><div class="detail-value">${escapeHtml(booking.service_address)}</div></div>
    <div class="detail-item"><span class="detail-label">Request received</span><div class="detail-value">${escapeHtml(formatDateTime(booking.created_at))}</div></div>
  </div>
  ${booking.additional_details ? `<div class="detail-block">${escapeHtml(booking.additional_details)}</div>` : ''}`;

  const actions = document.getElementById('booking-detail-actions');
  actions.innerHTML = `<button class="admin-button admin-button--quiet dialog-close" type="button">Close</button>`;
  if (booking.status === 'pending') {
    actions.innerHTML += `<button class="admin-button admin-button--danger" type="button" data-action="booking-status" data-booking-id="${Number(booking.id)}" data-status="rejected">Reject</button>
      <button class="admin-button admin-button--primary" type="button" data-action="booking-status" data-booking-id="${Number(booking.id)}" data-status="approved">Approve booking</button>`;
  } else if (booking.status === 'approved') {
    actions.innerHTML += `<button class="admin-button admin-button--primary" type="button" data-action="booking-status" data-booking-id="${Number(booking.id)}" data-status="completed">Mark completed</button>`;
  }
  document.getElementById('booking-dialog-title').textContent = `Booking #${booking.id}`;
  openDialog(document.getElementById('booking-dialog'));
}

async function showCustomerDetails(email) {
  const customer = await api(`/api/admin/customers/${encodeURIComponent(email)}`);
  const content = document.getElementById('customer-detail-content');
  const phone = customer.phone ? `<a href="tel:${encodeURIComponent(customer.phone)}">${escapeHtml(customer.phone)}</a>` : 'Not provided';
  const bookings = customer.bookings.length
    ? customer.bookings.map((booking) => `<div class="history-item"><strong>${escapeHtml(booking.service_name)} · ${escapeHtml(formatStatus(booking.status))}</strong><small>${escapeHtml(formatDate(booking.preferred_date))} · ${escapeHtml(booking.service_address)}</small></div>`).join('')
    : '<p class="empty-state">No bookings on record.</p>';
  const enquiries = customer.enquiries.length
    ? customer.enquiries.map((enquiry) => `<div class="history-item"><strong>${escapeHtml(enquiry.service)} · ${escapeHtml(formatStatus(enquiry.status))}</strong><small>${escapeHtml(formatDateTime(enquiry.created_at))}</small></div>`).join('')
    : '<p class="empty-state">No quote enquiries on record.</p>';
  content.innerHTML = `<div class="detail-grid">
    <div class="detail-item"><span class="detail-label">Customer name</span><div class="detail-value">${escapeHtml(customer.name)}</div></div>
    <div class="detail-item"><span class="detail-label">Phone</span><div class="detail-value">${phone}</div></div>
    <div class="detail-item detail-item--full"><span class="detail-label">Email</span><div class="detail-value"><a href="mailto:${escapeHtml(customer.email)}">${escapeHtml(customer.email)}</a></div></div>
  </div>
  <div class="customer-history"><h3>Bookings (${customer.bookings.length})</h3>${bookings}</div>
  <div class="customer-history"><h3>Quote enquiries (${customer.enquiries.length})</h3>${enquiries}</div>`;
  document.getElementById('customer-dialog-title').textContent = customer.name;
  openDialog(document.getElementById('customer-dialog'));
}

function openServiceForm(service = null) {
  const form = document.getElementById('service-form');
  form.reset();
  document.getElementById('service-id').value = service ? service.id : '';
  document.getElementById('service-name').value = service ? service.name : '';
  document.getElementById('service-description').value = service ? service.description : '';
  document.getElementById('service-dialog-title').textContent = service ? 'Edit service' : 'Add a service';
  document.getElementById('service-save').textContent = service ? 'Save changes' : 'Save service';
  document.getElementById('service-error').hidden = true;
  openDialog(document.getElementById('service-dialog'));
}

async function updateBookingStatus(id, status) {
  if (status === 'rejected' && !window.confirm('Reject this booking request?')) {
    return;
  }
  await api(`/api/admin/bookings/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status })
  });
  closeDialog(document.getElementById('booking-dialog'));
  showToast(`Booking #${id} marked ${formatStatus(status).toLowerCase()}.`);
  await Promise.all([loadOverview(), loadBookingsIfVisible()]);
}

async function loadBookingsIfVisible() {
  if (state.view === 'bookings') {
    await loadBookings();
  }
  if (state.view === 'customers') {
    await loadCustomers();
  }
}

async function updateEnquiryStatus(id, status) {
  await api(`/api/admin/enquiries/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status })
  });
  showToast('Enquiry status updated.');
  await loadEnquiries();
}

function debounce(callback, delay = 250) {
  let timer;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => callback(...args).catch((error) => showToast(error.message, true)), delay);
  };
}

document.querySelectorAll('.sidebar-link').forEach((button) => {
  button.addEventListener('click', () => setView(button.dataset.view));
});

document.querySelectorAll('[data-view-link]').forEach((button) => {
  button.addEventListener('click', () => setView(button.dataset.viewLink));
});

document.getElementById('sidebar-toggle').addEventListener('click', (event) => {
  const sidebar = document.getElementById('admin-sidebar');
  const scrim = document.getElementById('sidebar-scrim');
  const isOpen = sidebar.classList.toggle('is-open');
  scrim.classList.toggle('is-visible', isOpen);
  event.currentTarget.setAttribute('aria-expanded', String(isOpen));
});

document.getElementById('sidebar-scrim').addEventListener('click', () => {
  document.getElementById('admin-sidebar').classList.remove('is-open');
  document.getElementById('sidebar-scrim').classList.remove('is-visible');
  document.getElementById('sidebar-toggle').setAttribute('aria-expanded', 'false');
});

document.getElementById('logout-button').addEventListener('click', async () => {
  try {
    await api('/api/admin/auth/logout', { method: 'POST' });
    window.location.replace('/admin/login.html');
  } catch (error) {
    showToast(error.message, true);
  }
});

document.getElementById('bookings-table').addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'booking-details') {
    showBookingDetails(button.dataset.bookingId).catch((error) => showToast(error.message, true));
  } else if (button.dataset.action === 'booking-status') {
    updateBookingStatus(button.dataset.bookingId, button.dataset.status).catch((error) => showToast(error.message, true));
  } else if (button.dataset.action === 'customer-details') {
    showCustomerDetails(button.dataset.email).catch((error) => showToast(error.message, true));
  }
});

document.getElementById('recent-bookings').addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'booking-details') {
    showBookingDetails(button.dataset.bookingId).catch((error) => showToast(error.message, true));
  } else if (button.dataset.action === 'customer-details') {
    showCustomerDetails(button.dataset.email).catch((error) => showToast(error.message, true));
  }
});

document.getElementById('booking-detail-actions').addEventListener('click', (event) => {
  if (event.target.closest('.dialog-close')) {
    closeDialog(document.getElementById('booking-dialog'));
    return;
  }
  const button = event.target.closest('[data-action="booking-status"]');
  if (button) {
    updateBookingStatus(button.dataset.bookingId, button.dataset.status).catch((error) => showToast(error.message, true));
  }
});

document.querySelectorAll('.dialog-close').forEach((button) => {
  button.addEventListener('click', () => closeDialog(button.closest('dialog')));
});

document.querySelectorAll('dialog').forEach((dialog) => {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeDialog(dialog);
  });
});

document.getElementById('booking-search').addEventListener('input', debounce(() => {
  state.bookingOffset = 0;
  return loadBookings();
}));
['booking-status-filter', 'booking-service-filter', 'booking-date-filter'].forEach((id) => {
  document.getElementById(id).addEventListener('change', () => {
    state.bookingOffset = 0;
    loadBookings().catch((error) => showToast(error.message, true));
  });
});
document.getElementById('bookings-prev').addEventListener('click', () => {
  state.bookingOffset = Math.max(0, state.bookingOffset - state.bookingLimit);
  loadBookings().catch((error) => showToast(error.message, true));
});
document.getElementById('bookings-next').addEventListener('click', () => {
  state.bookingOffset += state.bookingLimit;
  loadBookings().catch((error) => showToast(error.message, true));
});

document.getElementById('customer-search').addEventListener('input', debounce(loadCustomers));
document.getElementById('customers-table').addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="customer-details"]');
  if (button) showCustomerDetails(button.dataset.email).catch((error) => showToast(error.message, true));
});
document.getElementById('add-service-button').addEventListener('click', () => openServiceForm());
document.getElementById('services-grid').addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'edit-service') {
    openServiceForm({
      id: button.dataset.serviceId,
      name: button.dataset.name,
      description: button.dataset.description
    });
  } else if (button.dataset.action === 'toggle-service') {
    const active = button.dataset.active !== 'true';
    api(`/api/admin/services/${button.dataset.serviceId}/active`, {
      method: 'PATCH',
      body: JSON.stringify({ active })
    }).then(() => {
      showToast(active ? 'Service is now available.' : 'Service deactivated.');
      return loadServices();
    }).catch((error) => showToast(error.message, true));
  }
});

document.getElementById('service-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = document.getElementById('service-id').value;
  const errorElement = document.getElementById('service-error');
  const submit = document.getElementById('service-save');
  errorElement.hidden = true;
  submit.disabled = true;

  try {
    await api(id ? `/api/admin/services/${id}` : '/api/admin/services', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify({
        name: document.getElementById('service-name').value,
        description: document.getElementById('service-description').value
      })
    });
    closeDialog(document.getElementById('service-dialog'));
    showToast(id ? 'Service details saved.' : 'Service added.');
    await loadServices();
  } catch (error) {
    errorElement.hidden = false;
    errorElement.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

document.getElementById('enquiry-search').addEventListener('input', debounce(loadEnquiries));
document.getElementById('enquiry-status-filter').addEventListener('change', () => {
  loadEnquiries().catch((error) => showToast(error.message, true));
});
document.getElementById('enquiries-table').addEventListener('change', (event) => {
  const select = event.target.closest('[data-enquiry-id]');
  if (select) updateEnquiryStatus(select.dataset.enquiryId, select.value).catch((error) => showToast(error.message, true));
});
document.getElementById('enquiries-table').addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="customer-details"]');
  if (button) showCustomerDetails(button.dataset.email).catch((error) => showToast(error.message, true));
});

document.getElementById('current-date').textContent = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', month: 'short', day: 'numeric'
}).format(new Date());

api('/api/admin/auth/session')
  .then((result) => {
    if (!result.authenticated) {
      window.location.replace('/admin/login.html');
      return;
    }
    document.getElementById('sidebar-email').textContent = result.email;
    return loadOverview();
  })
  .catch((error) => showToast(error.message, true));
