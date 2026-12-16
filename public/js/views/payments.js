import { api } from '../api.js';
import { emptyState, esc, fmtDate, paginationBar, paymentBadge, peso } from '../ui.js';

const METHOD_LABEL = { cash: 'Cash', gcash: 'GCash', bank: 'Bank', xendit: 'Xendit (test)', simulated: 'Simulated' };

export async function render({ main, user, query }) {
  const status = query.status ?? '';
  const page = Math.max(1, Number(query.page) || 1);
  const [{ payments, netCollected, pagination }, online] = await Promise.all([
    api(`/payments?${new URLSearchParams({ ...(status && { status }), page: String(page), limit: '12' })}`),
    api('/payments/online/status'),
  ]);
  const staff = user.role !== 'customer';
  const total = netCollected ?? payments.filter((p) => p.status === 'paid').reduce((sum, p) => sum + (p.kind === 'refund' ? -p.amount : p.amount), 0);
  const pageHref = (p) => `#/payments?${new URLSearchParams({ ...(status && { status }), page: String(p) })}`;

  const modeText = {
    'xendit-test': 'Online payments: Xendit test mode is on.',
    simulated: 'Online payments: demo simulator (no Xendit key set). No money moves.',
    disabled: 'Online payments are switched off. Payments are recorded at the counter.',
  }[online.mode];

  main.innerHTML = `
    <h1 class="text-4xl">${staff ? 'Payments' : 'My payments'}</h1>
    <p class="muted mt-1">${esc(modeText)}</p>
    <div class="mt-4 flex flex-wrap items-center gap-2" role="navigation" aria-label="Filter payments">
      ${[['', 'All'], ['paid', 'Paid'], ['pending', 'Pending'], ['failed', 'Failed']]
        .map(([v, l]) => `<a class="btn-sm btn ${v === status ? 'bg-ink-800 text-white' : 'btn-secondary'}" href="#/payments${v ? `?status=${v}` : ''}">${l}</a>`)
        .join('')}
      <p class="ml-auto font-semibold">Net received: ${peso(total)}</p>
    </div>
    ${
      payments.length === 0
        ? `<div class="mt-4">${emptyState('No payments to show.')}</div>`
        : `<div class="panel mt-4 overflow-x-auto"><table class="table"><thead><tr>
            <th>Date</th><th>Rental</th>${staff ? '<th>Customer</th>' : ''}<th>Type</th><th>Method</th><th>Reference</th><th>Status</th><th class="text-right">Amount</th></tr></thead><tbody>
            ${payments
              .map(
                (p) => `<tr><td class="whitespace-nowrap">${esc(fmtDate(p.paid_at ?? p.created_at))}</td>
                <td><a class="hover:underline" href="#/rentals/${p.rental_id}">${esc(p.rental_code)}</a><p class="muted text-xs">${esc(p.event_name)}</p></td>
                ${staff ? `<td>${esc(p.customer_name)}</td>` : ''}
                <td class="capitalize">${esc(p.kind)}</td><td>${esc(METHOD_LABEL[p.method] ?? p.method)}</td>
                <td class="font-mono text-xs">${esc(p.reference)}</td><td>${paymentBadge(p.status)}</td>
                <td class="text-right whitespace-nowrap">${p.kind === 'refund' ? '−' : ''}${peso(p.amount)}</td></tr>`,
              )
              .join('')}</tbody></table></div>
              ${paginationBar(pagination, pageHref)}`
    }`;
}
