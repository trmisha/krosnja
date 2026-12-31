// Prijava, registracija i nova lozinka.
import { client, setUser } from './cloud.js';

const $ = s => document.querySelector(s);
const home = () => location.origin + location.pathname;

const MODES = {
  in: { text: 'Prijavi se da otvoriš svoju porodicu.', button: 'Prijavi se', other: 'Napravi nalog', next: 'up' },
  up: { text: 'Napravi nalog da tvoja krošnja bude sačuvana i dostupna sa svakog uređaja.', button: 'Napravi nalog', other: 'Već imam nalog', next: 'in' },
  forgot: { text: 'Upiši email i stići će ti link za novu lozinku.', button: 'Pošalji link', other: 'Nazad na prijavu', next: 'in' },
  reset: { text: 'Izaberi novu lozinku, najmanje 8 znakova.', button: 'Sačuvaj lozinku' },
};

const ERRORS = {
  invalid_credentials: 'Email ili lozinka nisu ispravni.',
  email_not_confirmed: 'Email još nije potvrđen. Otvori link koji ti je stigao na mejl.',
  weak_password: 'Lozinka je previše jednostavna. Dodaj još znakova.',
  same_password: 'Nova lozinka mora da se razlikuje od stare.',
  user_already_exists: 'Nalog sa ovim emailom već postoji. Prijavi se.',
  email_exists: 'Nalog sa ovim emailom već postoji. Prijavi se.',
  over_email_send_rate_limit: 'Poslato je previše mejlova. Sačekaj sat vremena, pa pokušaj ponovo.',
  over_request_rate_limit: 'Previše pokušaja. Sačekaj nekoliko minuta.',
  email_address_not_authorized: 'Na ovu adresu još ne možemo da šaljemo mejlove.',
  signup_disabled: 'Pravljenje novih naloga je trenutno isključeno.',
};
const explain = e => ERRORS[e.code] ?? 'Nije uspelo. Proveri internet vezu, pa pokušaj ponovo.';

// Vraća email prijavljene osobe. Ako niko nije prijavljen, prikazuje ekran i čeka prijavu.
// `invite` je sadržaj pozivnice sa kojom je osoba došla, ako je ima.
export async function signIn(toast, invite) {
  const hash = new URLSearchParams(location.hash.slice(1));
  const recovery = hash.get('type') === 'recovery';
  const sb = await client();
  const { data: { session }, error } = await sb.auth.getSession();
  if (error) throw error;
  if (hash.has('error_code')) {
    history.replaceState(null, '', home());
    toast('Link je istekao ili je već iskorišćen. Zatraži novi.');
  }
  const user = session && !recovery ? session.user : await form(sb, session ? 'reset' : invite ? 'up' : 'in', toast, invite);
  setUser(user.id);
  // Odjava, i u drugom tabu, vraća na ekran za prijavu.
  sb.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') location.reload(); });
  return { email: user.email, returning: !!session };
}

export async function signOut() {
  const { error } = await (await client()).auth.signOut({ scope: 'local' });
  if (error) throw error;
}

function form(sb, mode, toast, invite) {
  const f = $('#auth-form'), btn = f.querySelector('button'), pass = f.elements.password, email = f.elements.email;
  const show = m => {
    mode = m;
    $('#auth-text').textContent = invite && m !== 'forgot' && m !== 'reset'
      ? `${invite.from ?? 'Tvoja porodica'} te poziva u krošnju „${invite.tree}“. ${m === 'up' ? 'Izaberi email i lozinku da se pridružiš.' : 'Prijavi se da se pridružiš.'}` : MODES[m].text;
    btn.textContent = MODES[m].button;
    $('#auth-email').hidden = email.disabled = m === 'reset';
    $('#auth-pass').hidden = pass.disabled = m === 'forgot';
    pass.autocomplete = m === 'in' ? 'current-password' : 'new-password';
    $('#auth-links').hidden = m === 'reset';
    $('#auth-switch').textContent = MODES[m].other ?? '';
    $('#auth-forgot').hidden = m !== 'in';
  };
  show(mode);
  $('#auth').hidden = false;
  $('#auth-switch').onclick = () => show(MODES[mode].next);
  $('#auth-forgot').onclick = () => show('forgot');

  return new Promise(done => {
    const finish = user => { pass.value = ''; $('#auth').hidden = true; done(user); };
    f.onsubmit = async e => {
      e.preventDefault();
      btn.disabled = true;
      const cred = { email: email.value.trim(), password: pass.value };
      try {
        if (mode === 'in') {
          const { data, error } = await sb.auth.signInWithPassword(cred);
          if (error) throw error;
          finish(data.user);
        } else if (mode === 'up') {
          const { data, error } = await sb.auth.signUp({ ...cred, options: { emailRedirectTo: home() } });
          if (error) throw error;
          if (data.session) finish(data.user);
          else { show('in'); $('#auth-text').textContent = `Ako nalog za ${cred.email} još ne postoji, stići će ti mejl. Otvori link iz njega, pa se prijavi.`; }
        } else if (mode === 'forgot') {
          const { error } = await sb.auth.resetPasswordForEmail(cred.email, { redirectTo: home() });
          if (error) throw error;
          show('in'); $('#auth-text').textContent = 'Ako nalog postoji, link za novu lozinku stiže na mejl.';
        } else {
          const { data, error } = await sb.auth.updateUser({ password: pass.value });
          if (error) throw error;
          toast('Nova lozinka je sačuvana.');
          finish(data.user);
        }
      } catch (err) { console.error(err); toast(explain(err)); }
      btn.disabled = false;
    };
  });
}
