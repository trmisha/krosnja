// Mali pomoćnik za pravljenje elemenata. Tekst korisnika uvek ulazi kao tekst, nikad kao HTML.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(x => x != null && x !== false));
  return el;
}
export const fullName = p => [p.first, p.last].filter(Boolean).join(' ') || 'Osoba bez imena';
export const initials = p => ([p.first, p.last].filter(Boolean).map(s => [...s][0]).join('') || '+').toUpperCase();
export function years(p) {
  if (p.deceased || p.death) return p.birth || p.death ? `${p.birth || '?'}–${p.death || '?'}` : '';
  return p.birth ? `${p.birth}.` : '';
}

// Link sa dugmadima za slanje. `cls` je izgled dugmeta na toj podlozi.
export function shareBox({ url, message, label, cls, toast }) {
  const field = h('input', { value: url, readonly: true, 'aria-label': label, onclick: e => e.target.select() });
  const copy = async () => {
    try { await navigator.clipboard.writeText(message); toast('Poruka sa linkom je kopirana. Nalepi je u razgovor.'); }
    catch { field.focus(); field.select(); toast('Link je označen. Kopiraj ga, pa nalepi u razgovor.'); }
  };
  const text = encodeURIComponent(message);
  return [field, h('div', { class: 'tools' },
    navigator.share && h('button', { type: 'button', class: cls, onclick: () => navigator.share({ text: message }).catch(() => {}) }, 'Podeli'),
    h('button', { type: 'button', class: cls, onclick: copy }, 'Kopiraj poruku'),
    h('a', { class: cls, href: `viber://forward?text=${text}` }, 'Viber'),
    h('a', { class: cls, href: `https://wa.me/?text=${text}`, target: '_blank', rel: 'noopener' }, 'WhatsApp'))];
}
