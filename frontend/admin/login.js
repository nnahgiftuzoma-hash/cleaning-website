const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const loginSubmit = document.getElementById('login-submit');
const passwordInput = document.getElementById('login-password');
const passwordToggle = document.querySelector('.password-toggle');

async function checkExistingSession() {
  try {
    const response = await fetch('/api/admin/auth/session', { credentials: 'same-origin' });
    const result = await response.json();
    if (response.ok && result.authenticated) {
      window.location.replace('/admin/dashboard.html');
    }
  } catch {
    loginError.hidden = false;
    loginError.textContent = 'Could not connect to the server. Please try again.';
  }
}

passwordToggle.addEventListener('click', () => {
  const reveal = passwordInput.type === 'password';
  passwordInput.type = reveal ? 'text' : 'password';
  passwordToggle.textContent = reveal ? 'Hide' : 'Show';
  passwordToggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
  passwordToggle.setAttribute('aria-pressed', String(reveal));
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginError.hidden = true;
  loginSubmit.disabled = true;
  loginSubmit.textContent = 'Signing in…';

  try {
    const response = await fetch('/api/admin/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: loginForm.elements.email.value,
        password: loginForm.elements.password.value
      })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || 'Unable to sign in. Please try again.');
    }
    window.location.assign('/admin/dashboard.html');
  } catch (error) {
    loginError.hidden = false;
    loginError.textContent = error instanceof TypeError
      ? 'Could not connect to the server. Please try again.'
      : error.message;
    loginSubmit.disabled = false;
    loginSubmit.innerHTML = 'Sign in <span aria-hidden="true">↗</span>';
  }
});

checkExistingSession();
