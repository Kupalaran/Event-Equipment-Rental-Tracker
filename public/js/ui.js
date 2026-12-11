// Shared UI helpers. All text from the API goes through esc() before it is put into HTML.

export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const pesoFormat = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
export const peso = (n) => pesoFormat.format(Number(n) || 0);

const dateFormat = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const fmtDate = (iso) => (iso ? dateFormat.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)) : '');

export function fmtRange(start, end) {
  return start === end ? fmtDate(start) : `${fmtDate(start)} to ${fmtDate(end)}`;
}

export const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const STATUS_LABEL = { reserved: 'Reserved', released: 'Out with customer', returned: 'Returned', cancelled: 'Cancelled' };

export function statusBadge(rental) {
  if (rental.overdue) return '<span class="badge badge-overdue">Overdue</span>';
  return `<span class="badge badge-${esc(rental.status)}">${esc(STATUS_LABEL[rental.status] ?? rental.status)}</span>`;
}

export const paymentBadge = (status) => `<span class="badge badge-${esc(status)}">${esc(status[0].toUpperCase() + status.slice(1))}</span>`;

let toastTimer;
export function toast(message, { error = false } = {}) {
  const box = document.getElementById('toast');
  box.innerHTML = `<p class="rounded px-4 py-2 text-sm font-semibold shadow-lg ${error ? 'bg-stop text-white' : 'bg-ink-900 text-white ring-2 ring-tape'}">${esc(message)}</p>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.innerHTML = ''), 4000);
}

export const loading = (label = 'Loading…') => `<p class="muted py-8" aria-busy="true">${esc(label)}</p>`;

export const errorState = (message) =>
  `<div class="panel border-stop/40 p-5"><p class="error-text">${esc(message)}</p>
   <button class="btn-secondary btn-sm mt-3" data-action="reload">Try again</button></div>`;

export const emptyState = (message, actionHtml = '') =>
  `<div class="panel p-8 text-center"><p class="muted">${esc(message)}</p>${actionHtml}</div>`;

/** Opens the shared <dialog>; resolves with the submitted form data, or null if cancelled. */
export function openDialog({ title, body, submitLabel = 'Save', danger = false, onSubmit }) {
  const dialog = document.getElementById('dialog');
  dialog.innerHTML = `
    <form method="dialog" class="p-5" novalidate>
      <h2 class="text-2xl">${esc(title)}</h2>
      <div class="mt-4 space-y-4">${body}</div>
      <p class="error-text mt-3" role="alert" data-error></p>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn-secondary" data-close>Cancel</button>
        <button type="submit" class="${danger ? 'btn-danger' : 'btn-primary'}">${esc(submitLabel)}</button>
      </div>
    </form>`;
  const form = dialog.querySelector('form');
  const errorBox = form.querySelector('[data-error]');
  const submit = form.querySelector('[type="submit"]');
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.textContent = '';
    submit.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(form)), form);
      dialog.close();
    } catch (error) {
      errorBox.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  dialog.showModal();
  dialog.querySelector('input, select, textarea')?.focus();
}

export function confirmDialog({ title, message, confirmLabel, onConfirm }) {
  openDialog({ title, body: `<p>${esc(message)}</p>`, submitLabel: confirmLabel, danger: true, onSubmit: onConfirm });
}

export const field = ({ label, name, type = 'text', value = '', required = false, attrs = '', hint = '' }) => `
  <div>
    <label class="field-label" for="f-${esc(name)}">${esc(label)}</label>
    <input class="input" id="f-${esc(name)}" name="${esc(name)}" type="${type}" value="${esc(value)}" ${required ? 'required' : ''} ${attrs}>
    ${hint ? `<p class="muted mt-1 text-xs">${esc(hint)}</p>` : ''}
  </div>`;
