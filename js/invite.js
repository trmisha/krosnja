// Strana za onoga ko je dobio link: vidi jednu sliku, ispriča priču i pošalje je. Nalog nije potreban.
import { client, configured } from './cloud.js';
import { memoryField } from './recorder.js';
import { h } from './ui.js';

const main = document.querySelector('main'), token = location.hash.slice(1);
let unsent = false;
addEventListener('beforeunload', e => { if (unsent) e.preventDefault(); });
addEventListener('hashchange', () => location.reload());

function toast(text) {
  const t = document.querySelector('#toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 6000);
}
const message = (title, text, ...more) => main.replaceChildren(h('h1', {}, title), h('p', { class: 'story-text' }, text), ...more);
const CLOSED = {
  used: ['Sećanje je već poslato', 'Ovaj link je iskorišćen. Hvala ti!'],
  expired: ['Link je istekao', 'Zamoli osobu koja ti ga je poslala da napravi novi.'],
  none: ['Link ne važi', 'Proveri da li je kopiran ceo, ili zamoli osobu koja ti ga je poslala da napravi novi.'],
};

async function start() {
  if (!configured || !token) return message(...CLOSED.none);
  let sb, page;
  try {
    sb = await client({ guest: true });
    const { data, error } = await sb.rpc('get_memory_link', { p_token: token });
    if (error) throw error;
    page = data;
  } catch (e) {
    console.error(e);
    return message('Strana ne može da se učita', 'Proveri internet vezu, pa pokušaj ponovo.', h('button', { type: 'button', class: 'primary', onclick: start }, 'Pokušaj ponovo'));
  }
  if (page?.state !== 'open') return message(...CLOSED[page?.state ?? 'none']);

  let blob = null, type = null, path = null;
  const send = h('button', { type: 'button', class: 'primary', id: 'send', hidden: true, onclick: submit }, 'Pošalji sećanje');
  const field = memoryField({
    toast, heading: null, hint: 'Pritisni dugme i pričaj kao da sedimo zajedno. Pre slanja možeš da preslušaš snimak i ponoviš ga.',
    onchange: (b, t) => { blob = b; type = t; path = null; unsent = !!b; send.hidden = !b; },
    onrecording: on => { unsent = on || !!blob; },
  });

  async function submit() {
    send.disabled = true; send.textContent = 'Šaljem, ne zatvaraj stranu…'; field.el.inert = true;
    try {
      if (!path) {
        const to = `${page.folder}/${crypto.randomUUID()}`;
        const { error } = await sb.storage.from('audio').upload(to, blob, { contentType: blob.type || `${type}/mp4`, upsert: false });
        if (error) throw error;
        path = to;
      }
      const { error } = await sb.rpc('submit_memory', { p_token: token, p_path: path, p_type: type });
      if (error) throw error;
      unsent = false; field.stop();
      message('Hvala ti!', 'Tvoje sećanje je sačuvano u porodičnom albumu. Možeš da zatvoriš ovu stranu.');
    } catch (e) {
      console.error(e);
      toast(e.message === 'link_closed' ? 'Ovaj link više ne važi. Zamoli za novi, a snimak još ne zatvaraj.' : 'Slanje nije uspelo. Snimak je još tu. Proveri internet, pa pokušaj ponovo.');
      send.disabled = false; send.textContent = 'Pošalji sećanje'; field.el.inert = false;
    }
  }

  main.replaceChildren(...[
    h('h1', {}, page.from ? `${page.from} želi da čuje tvoju priču` : 'Ispričaj svoju priču'),
    page.photo && h('div', { class: 'photo-frame' }, h('img', { src: page.photo, alt: page.title || 'Slika iz porodičnog albuma', onerror: e => e.target.parentElement.remove() })),
    page.title && h('h2', {}, page.title),
    page.text && h('p', { class: 'story-text' }, page.text),
    field.el, send,
    h('p', { class: 'note' }, 'Snimak vidi samo osoba koja ti je poslala link. Video može da traje do 5 minuta.'),
  ].filter(Boolean));
}
start();
