// Kada se nešto dogodilo: godina, a po želji i mesec i dan. Čuva se kao '1962', '1962-07' ili '1962-07-14'.
import { h } from './ui.js';

const MONTHS = ['januar', 'februar', 'mart', 'april', 'maj', 'jun', 'jul', 'avgust', 'septembar', 'oktobar', 'novembar', 'decembar'];
const two = n => String(n).padStart(2, '0');
const daysIn = (y, m) => { const d = new Date(Date.UTC(2000, m, 0)); d.setUTCFullYear(y, m, 0); return d.getUTCDate(); };

// Vraća ispravan zapis ili prazno.
export function cleanDate(s) {
  const m = /^([1-9]\d{3})(?:-(0[1-9]|1[0-2])(?:-(\d\d))?)?$/.exec(s);
  return m && (!m[3] || (+m[3] >= 1 && +m[3] <= daysIn(+m[1], +m[2]))) ? s : '';
}
export function dateText(s) {
  const [y, m, d] = s.split('-');
  return [d && `${+d}.`, m && MONTHS[m - 1], `${y}.`].filter(Boolean).join(' ');
}
// Hronološki, a strane bez godine su na kraju, redom kojim su dodate.
export const byDate = (a, b) => (a.date && b.date ? (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) : !!b.date - !!a.date) || a.created - b.created;

// `read()` vraća zapis, ili null ako godina nije ispravna.
export function dateField(value, onchange) {
  const [y = '', m = '', d = ''] = value.split('-');
  const year = h('input', { value: y, inputmode: 'numeric', maxlength: '4', autocomplete: 'off', placeholder: 'npr. 1984', oninput: changed });
  const month = h('select', { onchange: changed }, h('option', { value: '' }, '–'), MONTHS.map((n, i) => h('option', { value: two(i + 1) }, n)));
  const day = h('select', { onchange: changed });
  const typed = () => year.value.trim().replace(/\.$/, '');
  function draw(keep) {
    const ok = !!cleanDate(typed());
    month.disabled = !ok; day.disabled = !ok || !month.value;
    const n = ok && month.value ? daysIn(+typed(), +month.value) : 0;
    day.replaceChildren(h('option', { value: '' }, '–'), ...Array.from({ length: n }, (_, i) => h('option', { value: two(i + 1) }, `${i + 1}.`)));
    day.value = +keep <= n ? keep : '';
  }
  function changed() { draw(day.value); onchange(); }
  month.value = m; draw(d);
  return {
    el: h('div', { class: 'when', role: 'group', 'aria-label': 'Kada je bilo' }, h('label', {}, 'Godina', year), h('label', {}, 'Mesec', month), h('label', {}, 'Dan', day),
      h('small', {}, 'Album se ređa po godinama. Mesec i dan nisu obavezni.')),
    focus: () => year.focus(),
    read() {
      if (!typed()) return '';
      const s = cleanDate([typed(), month.value, month.value && day.value].filter(Boolean).join('-')), now = new Date();
      const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
      return s && s <= today.slice(0, s.length) ? s : null;
    },
  };
}
