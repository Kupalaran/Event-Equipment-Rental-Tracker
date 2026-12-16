import { api } from './api.js';

const tabs = { login: document.getElementById('tab-login'), register: document.getElementById('tab-register') };
const forms = { login: document.getElementById('login-form'), register: document.getElementById('register-form') };

function show(which) {
  for (const key of Object.keys(tabs)) {
    const active = key === which;
    tabs[key].setAttribute('aria-selected', String(active));
    forms[key].hidden = !active;
  }
  forms[which].querySelector('input').focus();
}
tabs.login.addEventListener('click', () => show('login'));
tabs.register.addEventListener('click', () => show('register'));

// Already signed in? Go straight to the app.
api('/auth/me').then(() => location.replace('/app.html')).catch(() => {});

const termsDialog = document.getElementById('terms-dialog');
document.getElementById('open-terms')?.addEventListener('click', () => termsDialog?.showModal());
document.getElementById('close-terms')?.addEventListener('click', () => termsDialog?.close());
document.getElementById('accept-terms-btn')?.addEventListener('click', () => {
  const cb = document.getElementById('reg-terms');
  if (cb) cb.checked = true;
  termsDialog?.close();
});

function wire(form, path) {
  const errorBox = form.querySelector('[data-error]');
  const button = form.querySelector('button[type="submit"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.textContent = '';
    const body = Object.fromEntries(new FormData(form));
    if (form === forms.register) body.termsAccepted = Boolean(form.querySelector('#reg-terms')?.checked);
    const firstInvalid = [...form.elements].find((el) => el.willValidate && !el.checkValidity());
    if (firstInvalid) {
      const labelEl = form.querySelector(`label[for="${firstInvalid.id}"]`);
      const labelText = firstInvalid.type === 'checkbox' ? 'Terms and Agreement Policy' : labelEl?.firstChild?.textContent?.trim() || firstInvalid.name;
      errorBox.textContent = `${labelText}: ${firstInvalid.validationMessage}`;
      firstInvalid.focus();
      return;
    }
    button.disabled = true;
    const label = button.textContent;
    button.textContent = 'Please wait…';
    try {
      await api(path, { method: 'POST', body });
      location.assign('/app.html');
    } catch (error) {
      errorBox.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });
}
wire(forms.login, '/auth/login');
wire(forms.register, '/auth/register');
