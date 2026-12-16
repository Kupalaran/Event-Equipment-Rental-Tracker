import { api } from './api.js';
import { errorState, esc, loading, toast } from './ui.js';
import * as dashboard from './views/dashboard.js';
import * as catalog from './views/catalog.js';
import * as assets from './views/assets.js';
import * as rentals from './views/rentals.js';
import * as rentalDetail from './views/rentalDetail.js';
import * as bookingForm from './views/bookingForm.js';
import * as payments from './views/payments.js';
import * as reports from './views/reports.js';
import * as users from './views/users.js';

const main = document.getElementById('main');
let currentUser = null;

// Hash routes: pattern -> view module. Roles limit who sees the link.
const ROUTES = [
  { path: /^\/$/, view: dashboard, nav: 'Dashboard', href: '#/' },
  { path: /^\/catalog$/, view: catalog, nav: 'Equipment', href: '#/catalog' },
  { path: /^\/assets$/, view: assets, nav: 'Stickers & GPS', href: '#/assets', roles: ['owner', 'staff'] },
  { path: /^\/rentals$/, view: rentals, nav: 'Rentals', href: '#/rentals' },
  { path: /^\/rentals\/new$/, view: bookingForm, nav: 'New booking', href: '#/rentals/new' },
  { path: /^\/rentals\/(\d+)\/edit$/, view: bookingForm },
  { path: /^\/rentals\/(\d+)$/, view: rentalDetail },
  { path: /^\/payments$/, view: payments, nav: 'Payments', href: '#/payments' },
  { path: /^\/reports$/, view: reports, nav: 'Utilization report', href: '#/reports', roles: ['owner', 'staff'] },
  { path: /^\/users$/, view: users, nav: 'People', href: '#/users', roles: ['owner', 'staff'] },
];

const allowed = (route) => !route.roles || route.roles.includes(currentUser.role);

function renderNav(activePath) {
  const list = document.getElementById('nav-list');
  list.innerHTML = ROUTES.filter((r) => r.nav && allowed(r))
    .map((r) => {
      const active = r.path.test(activePath) || (r.href === '#/rentals' && /^\/rentals\/\d+/.test(activePath));
      return `<li><a class="nav-link" href="${r.href}" ${active ? 'aria-current="page"' : ''}>${esc(r.nav)}</a></li>`;
    })
    .join('');
}

async function route() {
  const [rawPath, rawQuery = ''] = (location.hash.slice(1) || '/').split('?');
  const path = rawPath || '/';
  const query = Object.fromEntries(new URLSearchParams(rawQuery));
  const match = ROUTES.map((r) => ({ r, m: r.path.exec(path) })).find((x) => x.m && allowed(x.r));

  renderNav(path);
  document.getElementById('nav').classList.add('hidden');
  document.getElementById('menu-toggle').setAttribute('aria-expanded', 'false');

  if (!match) {
    main.innerHTML = errorState('That page does not exist or you do not have access to it.');
    return;
  }
  main.innerHTML = loading();
  const ctx = { main, user: currentUser, params: match.m.slice(1), query, rerender: route };
  try {
    await match.r.view.render(ctx);
  } catch (error) {
    if (error.status === 401) return location.replace('/');
    main.innerHTML = errorState(error.message);
  }
  main.focus({ preventScroll: true });
}

// "Try again" buttons on error states
main.addEventListener('click', (event) => {
  if (event.target.closest('[data-action="reload"]')) route();
});

document.getElementById('menu-toggle').addEventListener('click', (event) => {
  const nav = document.getElementById('nav');
  const open = nav.classList.toggle('hidden') === false;
  event.currentTarget.setAttribute('aria-expanded', String(open));
});

document.getElementById('logout').addEventListener('click', async () => {
  try {
    await api('/auth/logout', { method: 'POST' });
  } finally {
    location.replace('/');
  }
});

async function start() {
  try {
    ({ user: currentUser } = await api('/auth/me'));
  } catch {
    location.replace('/');
    return;
  }
  const roleName = { owner: 'Owner', staff: 'Staff', customer: 'Customer' }[currentUser.role];
  document.getElementById('who').innerHTML = `${esc(currentUser.name)}<br><span class="text-alu-300">${roleName}</span>`;
  window.addEventListener('hashchange', route);
  route();
}

window.addEventListener('unhandledrejection', (event) => {
  toast(event.reason?.message ?? 'Something went wrong', { error: true });
});

start();
