import { api } from './api.js';
import { esc, peso } from './ui.js';

const box = document.getElementById('box');
const paymentId = Number(new URLSearchParams(location.search).get('payment'));

async function load() {
  try {
    const { payment, rental } = await api(`/payments/${paymentId}`);
    const back = `/app.html#/rentals/${rental.id}`;
    if (payment.status !== 'pending') {
      box.innerHTML = `<p>This payment is already <strong>${esc(payment.status)}</strong>.</p><a class="btn-primary mt-4" href="${back}">Back to rental</a>`;
      return;
    }
    box.innerHTML = `
      <h1 class="text-3xl">Pay ${esc(payment.kind)}</h1>
      <p class="muted">${esc(rental.code)} · ${esc(rental.event_name)}</p>
      <p class="mt-4 font-cond text-4xl font-semibold">${peso(payment.amount)}</p>
      <p class="muted text-sm">Reference ${esc(payment.reference)}</p>
      <div class="mt-6 flex flex-wrap gap-2">
        <button class="btn-primary" data-outcome="paid">Simulate successful payment</button>
        <button class="btn-danger" data-outcome="failed">Simulate failed payment</button>
        <a class="btn-secondary" href="${back}?failed=${payment.id}">Cancel</a>
      </div>
      <p class="error-text mt-3" data-error role="alert"></p>`;
    box.addEventListener('click', async (event) => {
      const outcome = event.target.closest('[data-outcome]')?.dataset.outcome;
      if (!outcome) return;
      box.querySelectorAll('button').forEach((b) => (b.disabled = true));
      try {
        await api(`/payments/${paymentId}/simulate`, { method: 'POST', body: { outcome } });
        location.assign(`${back}?${outcome === 'paid' ? 'paid' : 'failed'}=${paymentId}`);
      } catch (error) {
        box.querySelector('[data-error]').textContent = error.message;
        box.querySelectorAll('button').forEach((b) => (b.disabled = false));
      }
    });
  } catch (error) {
    if (error.status === 401) return location.replace('/');
    box.innerHTML = `<p class="error-text">${esc(error.message)}</p><a class="btn-secondary mt-4" href="/app.html">Back to the app</a>`;
  }
}
load();
