const menuToggle = document.querySelector('.menu-toggle');
const navigationMenu = document.querySelector('.navigation-menu');
const quoteForm = document.querySelector('.quote-form:not(.booking-form)');
const bookingForm = document.querySelector('.booking-form');
const currentYear = document.getElementById('current-year');

function requestErrorMessage(error) {
  if (window.location.protocol === 'file:') {
    return 'Start the server with npm start, then open http://localhost:3000 to submit requests.';
  }
  if (error instanceof TypeError) {
    return 'We could not reach the server. Please try again in a moment.';
  }
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

if (currentYear) {
  currentYear.textContent = new Date().getFullYear();
}

if (menuToggle && navigationMenu) {
  menuToggle.addEventListener('click', () => {
    const isExpanded = menuToggle.getAttribute('aria-expanded') === 'true';
    menuToggle.setAttribute('aria-expanded', String(!isExpanded));
    menuToggle.setAttribute('aria-label', isExpanded ? 'Open navigation menu' : 'Close navigation menu');
    navigationMenu.classList.toggle('is-open', !isExpanded);
  });

  navigationMenu.addEventListener('click', (event) => {
    if (event.target.closest('a')) {
      menuToggle.setAttribute('aria-expanded', 'false');
      menuToggle.setAttribute('aria-label', 'Open navigation menu');
      navigationMenu.classList.remove('is-open');
    }
  });
}

if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });

  document.querySelectorAll('.reveal').forEach((item) => revealObserver.observe(item));
} else {
  document.querySelectorAll('.reveal').forEach((item) => item.classList.add('is-visible'));
}

if (quoteForm) {
  quoteForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    if (!quoteForm.reportValidity()) {
      return;
    }

    const submitButton = quoteForm.querySelector('button[type="submit"]');
    const status = quoteForm.querySelector('.form-status');
    submitButton.disabled = true;
    status.hidden = false;
    status.dataset.state = '';
    status.textContent = 'Sending your request...';

    try {
      if (window.location.protocol === 'file:') {
        throw new Error(requestErrorMessage(new TypeError()));
      }

      const response = await fetch(quoteForm.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(quoteForm).entries()))
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'We could not send your request. Please try again.');
      }

      status.dataset.state = 'success';
      status.textContent = result.message;
      quoteForm.reset();
    } catch (error) {
      status.dataset.state = 'error';
      status.textContent = requestErrorMessage(error);
    } finally {
      submitButton.disabled = false;
    }
  });
}

if (bookingForm) {
  const serviceSelect = bookingForm.elements.serviceId;
  const submitButton = bookingForm.querySelector('button[type="submit"]');
  const status = bookingForm.querySelector('.form-status');
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  bookingForm.elements.preferredDate.min = date.toISOString().slice(0, 10);

  async function loadBookingServices() {
    try {
      if (window.location.protocol === 'file:') {
        throw new Error(requestErrorMessage(new TypeError()));
      }

      const response = await fetch('/api/services', { credentials: 'same-origin' });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'Could not load available cleaning services.');
      }
      if (!Array.isArray(result?.items) || result.items.length === 0) {
        throw new Error('No active cleaning services are available right now.');
      }

      const placeholder = new Option('Choose a service', '', true, true);
      placeholder.disabled = true;
      serviceSelect.replaceChildren(placeholder);
      result.items.forEach((service) => {
        serviceSelect.add(new Option(service.name, String(service.id)));
      });
      submitButton.disabled = false;
    } catch (error) {
      serviceSelect.disabled = true;
      status.hidden = false;
      status.dataset.state = 'error';
      status.textContent = requestErrorMessage(error);
    }
  }

  bookingForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!bookingForm.reportValidity()) {
      return;
    }

    submitButton.disabled = true;
    status.hidden = false;
    status.dataset.state = '';
    status.textContent = 'Sending your booking request...';

    try {
      const response = await fetch(bookingForm.action, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(bookingForm).entries()))
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'We could not save your booking request.');
      }
      if (!result) {
        throw new Error('The server returned an invalid response.');
      }

      status.dataset.state = 'success';
      status.textContent = `${result.message} Status: ${result.status === 'pending' ? 'Pending' : result.status}.`;
      bookingForm.reset();
    } catch (error) {
      status.dataset.state = 'error';
      status.textContent = requestErrorMessage(error);
    } finally {
      submitButton.disabled = false;
    }
  });

  loadBookingServices();
}
