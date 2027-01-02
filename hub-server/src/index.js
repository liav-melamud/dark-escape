// Live hub for the game: who is playing now, admin commands, events, counters and save accounts.
// It never receives camera, microphone or exact location, only a country. IP addresses are used only in memory, for rate limits.
// Sign in with Google: the token is checked and thrown away. Only a hash of the Google user number is kept, no name, email or picture.
import { DurableObject } from 'cloudflare:workers';
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } });
const enc = new TextEncoder();
const sha = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0); return d === 0 };
const clean = (s, n) => String(s ?? '').normalize('NFC').replace(/[^\p{L}\p{N}\p{Extended_Pictographic} .,!?:'"()_\-\u200d\ufe0f\n]/gu, '').trim().slice(0, n);
const int = (v, a, b) => Math.min(b, Math.max(a, Math.floor(+v) || 0));
const CMDS = new Set(('flick drunk revers fog red heavy steal tiny tall spin disco gray upside parade peek tele take fakewin storm dog gurney crowd roar dark alarm send ghost scare quake mirror giant mini fast drain call whisper knock laugh pet doors wake ' +
  'bat life heal bottle flare gren stam calm freeze invis hint key light slow safe pts gift gate msg speak').split(' '));
const BUG = { stuck: 'נתקע ולא יכול לזוז', black: 'מסך שחור', mon: 'מפלצת נתקעה', gun: 'הרובה לא עבד', lag: 'לאגים', snd: 'אין סאונד', mp: 'חבר לא הצליח להצטרף', hard: 'קשה מדי', easy: 'קל מדי' };
const EVK = new Set(['start', 'catch', 'end', 'floor', 'min', 'dev', 'lang', 'gift']);
const day = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);

// the signature, audience, issuer and time of a Google ID token. Returns a hash of the user number, or null
const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
let CERT = { t: 0, k: [] };
async function google(tok, env) {
  try {
    if (!env.GOOGLE_CLIENT_ID || typeof tok !== 'string' || tok.length > 4000) return null; const [h, b, s, x] = tok.split('.'); if (!s || x !== undefined) return null;
    const H = JSON.parse(new TextDecoder().decode(b64(h))); if (H.alg !== 'RS256') return null;
    const get = async () => { const q = await fetch(env.GOOGLE_CERTS || 'https://www.googleapis.com/oauth2/v3/certs'); if (!q.ok) return; const age = +(/max-age=(\d+)/.exec(q.headers.get('cache-control') || '')?.[1] || 600); CERT = { t: Date.now() + Math.min(age, 86400) * 1000, at: Date.now(), k: (await q.json()).keys || [] } };
    if (Date.now() > CERT.t) await get(); let jwk = CERT.k.find(k => k.kid === H.kid); if (!jwk && Date.now() - (CERT.at || 0) > 60000) { await get(); jwk = CERT.k.find(k => k.kid === H.kid) } if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(s), enc.encode(h + '.' + b))) return null;
    const c = JSON.parse(new TextDecoder().decode(b64(b))), n = Date.now() / 1000;
    if (c.aud !== env.GOOGLE_CLIENT_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(c.iss) || !(c.exp > n - 30) || !(c.iat < n + 300) || !/^\d{1,255}$/.test(c.sub || '')) return null;
    return sha('google:' + c.sub);
  } catch { return null }
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url), o = req.headers.get('origin') || '', ok = env.ORIGINS.split(',').includes(o);
    const cors = ok ? { 'access-control-allow-origin': o, 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'origin' } : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (u.pathname === '/') return new Response('dark-escape hub ok' + ((env.ADMIN_KEY || '').length < 12 ? ' (ADMIN_KEY missing or too short)' : ''));
    if (!ok) return J({ e: 'origin' }, 403);
    if (!/^\/(play|admin|acc\/(new|in|save|del|out|ren|g|gnew|glink)|d\/[a-z0-9]{10}|r\/\d{5})$/.test(u.pathname)) return J({ e: 'path' }, 404, cors);
    const r = await env.HUB.get(env.HUB.idFromName('main')).fetch(req);
    if (r.status === 101) return r;
    const h = new Headers(r.headers); for (const k in cors) h.set(k, cors[k]);
    return new Response(r.body, { status: r.status, headers: h });
  }
};

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.P = new Map(); this.A = new Set(); this.lim = new Map(); this.buf = new Map(); this.block = new Map(); this.D = new Map(); this.R = new Map(); this.F = new Map(); this.n = 0; this.peak = 0;
    this.sql.exec('CREATE TABLE IF NOT EXISTS s(d TEXT,k TEXT,v TEXT,n INTEGER,PRIMARY KEY(d,k,v));CREATE TABLE IF NOT EXISTS u(name TEXT PRIMARY KEY,salt TEXT,h TEXT,data TEXT,upd INTEGER);CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT);CREATE TABLE IF NOT EXISTS log(t INTEGER,x TEXT);CREATE TABLE IF NOT EXISTS fq(a TEXT,b TEXT,n TEXT,t INTEGER,PRIMARY KEY(a,b));CREATE TABLE IF NOT EXISTS g(id TEXT PRIMARY KEY,name TEXT);CREATE TABLE IF NOT EXISTS tk(h TEXT PRIMARY KEY,name TEXT,t INTEGER)');
    this.ev = JSON.parse(this.get('ev') || 'null'); this.peakAll = +(this.get('peak') || 0); this.lobOn = this.get('lobby') === '1';
    setInterval(() => this.beat(), 2000);
  }
  get(k) { return this.sql.exec('SELECT v FROM kv WHERE k=?', k).toArray()[0]?.v }
  put(k, v) { this.sql.exec('INSERT OR REPLACE INTO kv VALUES(?,?)', k, String(v)) }
  // n tries in ms for one key
  rate(k, n, ms) { const t = Date.now(), q = this.lim.get(k); if (!q || t > q.t) { if (this.lim.size > 5000) for (const [a, b] of this.lim) if (t > b.t) this.lim.delete(a); this.lim.set(k, { t: t + ms, n: 1 }); return true } return ++q.n <= n }
  count(k, v, n = 1) { const q = k + '|' + v; if (this.buf.size < 400 || this.buf.has(q)) this.buf.set(q, (this.buf.get(q) || 0) + n) }
  flush() { if (!this.buf.size) return; const d = day(); for (const [q, n] of this.buf) { const i = q.indexOf('|'); this.sql.exec('INSERT INTO s VALUES(?,?,?,?) ON CONFLICT(d,k,v) DO UPDATE SET n=n+excluded.n', d, q.slice(0, i), q.slice(i + 1), n) } this.buf.clear() }
  log(x) { this.sql.exec('INSERT INTO log VALUES(?,?)', Date.now(), x); this.sql.exec('DELETE FROM log WHERE t<?', Date.now() - 14 * 864e5) }
  tell(ws, o) { try { ws.send(typeof o === 'string' ? o : JSON.stringify(o)) } catch { } }
  evNow() { return this.ev && this.ev.until > Date.now() ? { t: 'ev', mult: this.ev.mult, txt: this.ev.txt, left: this.ev.until - Date.now() } : { t: 'ev', mult: 1, txt: '', left: 0 } }
  beat() {
    const t = Date.now(); this.bt = (this.bt || 0) + 1; if (this.bt % 15 === 0) this.flush();
    for (const [ws, p] of this.P) if (t - p.seen > 60000) { const L = this.mates(p); this.P.delete(ws); if (this.F.get(p.pub) === p) this.F.delete(p.pub); L.forEach(q => this.sendMates(q)); try { ws.close(4000, 'idle') } catch { } }
    if (this.A.size) { const s = JSON.stringify({ t: 'list', p: [...this.P.values()].map(p => ({ id: p.id, nick: p.nick, cc: p.cc, acc: p.acc, since: Math.round((t - p.since) / 1000), ...p.st })), ev: this.evNow(), peak: this.peak, peakAll: this.peakAll, lob: this.lobOn ? 1 : 0 }); for (const a of this.A) this.tell(a, s) }
  }
  async fetch(req) {
    const u = new URL(req.url), ip = req.headers.get('cf-connecting-ip') || 'local';
    if (u.pathname.startsWith('/acc/')) return this.acc(u.pathname.slice(5), req, ip);
    if (req.headers.get('upgrade') !== 'websocket') return J({ e: 'ws' }, 426);
    if (!this.rate('ws' + ip, 40, 60000)) return J({ e: 'rate' }, 429);
    if (/^\/(play|r\/)/.test(u.pathname) && (this.block.get(ip) || 0) > Date.now()) return J({ e: 'blocked' }, 403);
    const [c, ws] = Object.values(new WebSocketPair()); ws.accept();
    if (u.pathname.startsWith('/d/')) this.demo(ws, u.pathname.slice(3), u.searchParams.get('h') === '1'); else if (u.pathname.startsWith('/r/')) this.room(ws, u.pathname.slice(3), u.searchParams.get('h') === '1'); else u.pathname === '/admin' ? this.admin(ws, ip) : this.play(ws, ip, /^(?!XX)[A-Z]{2}$/.exec(req.headers.get('cf-ipcountry') || '')?.[0] || ''); return new Response(null, { status: 101, webSocket: c });
  }
  // five minute demo: passes messages between one admin page and the players who opened its link. Touches nobody else.
  demo(ws, code, host) {
    let r = this.D.get(code);
    if (host) {
      if (r || this.D.size >= 40) { ws.close(4010, 'busy'); return }
      r = { h: ws, g: new Map(), n: 0 }; this.D.set(code, r);
      const end = () => { clearTimeout(r.t); if (this.D.get(code) === r) this.D.delete(code); for (const s of [r.h, ...r.g.values()]) try { s.close(4011, 'end') } catch { } };
      r.t = setTimeout(end, 305000); ws.addEventListener('close', end); ws.addEventListener('error', end);
      ws.addEventListener('message', e => { if (typeof e.data !== 'string' || e.data.length > 3000) return; let m; try { m = JSON.parse(e.data) } catch { return } const s = r.g.get(m?.g); if (!s) return; if (m.x) try { s.close(4009, 'kick') } catch { } else if (typeof m.m === 'string') this.tell(s, m.m) });
      this.tell(ws, { ok: 1 }); return
    }
    if (!r || r.g.size >= 4) { ws.close(4012, 'none'); return }
    const id = ++r.n; let tok = 20, tt = Date.now(); r.g.set(id, ws); this.tell(r.h, { j: id });
    const gone = () => { if (r.g.delete(id)) this.tell(r.h, { l: id }) }; ws.addEventListener('close', gone); ws.addEventListener('error', gone);
    ws.addEventListener('message', e => { const t = Date.now(); tok = Math.min(20, tok + (t - tt) / 250); tt = t; if (--tok < 0 || typeof e.data !== 'string' || e.data.length > 9000) return; this.tell(r.h, { g: id, m: e.data }) });
  }
  // a game room for friends whose phones cannot reach each other directly: passes game messages between the host and up to 6 guests
  room(ws, code, host) {
    let r = this.R.get(code); const bucket = (n, per) => { let k = n, a = Date.now(); return () => { const t = Date.now(); k = Math.min(n, k + (t - a) * per / 1000); a = t; return --k >= 0 } };
    if (host) {
      if (r || this.R.size >= 80) { ws.close(4010, 'busy'); return }
      r = { h: ws, g: new Map(), n: 0 }; this.R.set(code, r); const free = bucket(160, 60);
      const end = () => { clearTimeout(r.t); if (this.R.get(code) === r) this.R.delete(code); for (const s of [r.h, ...r.g.values()]) try { s.close(4011, 'end') } catch { } };
      r.t = setTimeout(end, 3 * 3600e3); ws.addEventListener('close', end); ws.addEventListener('error', end);
      ws.addEventListener('message', e => { if (!free() || typeof e.data !== 'string' || e.data.length > 16000) return; let m; try { m = JSON.parse(e.data) } catch { return } if (!m) return;
        if (m.a) { const s = JSON.stringify(m.m); for (const [id, w] of r.g) if (id !== m.x) this.tell(w, s); return } const w = r.g.get(m.g); if (!w) return; if (m.x) try { w.close(4009, 'kick') } catch { } else this.tell(w, m.m) });
      this.tell(ws, { ok: 1 }); return
    }
    if (!r || r.g.size >= 7) { ws.close(4012, 'none'); return }
    const id = ++r.n, free = bucket(80, 30); r.g.set(id, ws); this.tell(ws, { rl: id }); this.tell(r.h, { j: id });
    const gone = () => { if (r.g.delete(id)) this.tell(r.h, { l: id }) }; ws.addEventListener('close', gone); ws.addEventListener('error', gone);
    ws.addEventListener('message', e => { if (!free() || typeof e.data !== 'string' || e.data.length > 4000) return; let m; try { m = JSON.parse(e.data) } catch { return } this.tell(r.h, { g: id, m }) });
  }
  // friends: a player is seen only by someone who is on their list and has them on theirs
  mates(p) { const L = []; if (p.pub) for (const f of p.fl) { const q = this.F.get(f); if (q && q !== p && q.fl.has(p.pub)) L.push(q) } return L }
  sendMates(p) { this.tell(p.ws, { t: 'frs', l: this.mates(p).map(q => ({ id: q.pub, n: q.fn, s: q.st.s || 'menu', m: q.st.mode || '', room: q.st.s === 'menu' && /^\d{5}$/.test(q.st.room || '') ? q.st.room : '' })) }) }
  asks(p) { this.tell(p.ws, { t: 'freq', l: this.sql.exec('SELECT b id,n FROM fq WHERE a=? ORDER BY t DESC LIMIT 20', p.pub).toArray() }) }
  async social(p, m, ip) {
    const ID = /^[0-9a-f]{12}$/;
    if (m.t === 'fr' && /^[0-9a-f]{32}$/.test(m.k || '') && Array.isArray(m.l)) {
      const pub = (await sha('friend' + m.k)).slice(0, 12), old = p.pub ? this.mates(p) : []; if (!this.P.has(p.ws)) return;
      p.pub = pub; p.fn = clean(m.n, 14).replace(/\n/g, ' ') || 'שחקן'; p.fl = new Set(m.l.filter(x => ID.test(x)).slice(0, 60)); this.F.set(pub, p); this.tell(p.ws, { t: 'me', id: pub }); this.sendMates(p); this.asks(p); for (const q of new Set([...old, ...this.mates(p)])) this.sendMates(q)
    } else if (!p.pub) return;
    else if (m.t === 'fadd' && ID.test(m.to || '') && m.to !== p.pub) {
      if (!this.rate('fadd' + ip, 30, 3600e3)) return; this.sql.exec('DELETE FROM fq WHERE t<?', Date.now() - 14 * 864e5); if (this.sql.exec('SELECT COUNT(*) n FROM fq WHERE a=?', m.to).one().n >= 20) return;
      this.sql.exec('INSERT OR REPLACE INTO fq VALUES(?,?,?,?)', m.to, p.pub, p.fn, Date.now()); const q = this.F.get(m.to); if (q) this.asks(q)
    } else if (m.t === 'fdel' && ID.test(m.id || '')) this.sql.exec('DELETE FROM fq WHERE a=? AND b=?', p.pub, m.id);
    else if (m.t === 'inv' && /^\d{5}$/.test(m.code || '')) { const q = this.mates(p).find(q => q.pub === m.to); if (q && this.rate('inv' + p.pub, 12, 60000)) this.tell(q.ws, { t: 'inv', id: p.pub, n: p.fn, code: m.code }) }
  }
  lobbies() { return { t: 'lobs', on: this.lobOn ? 1 : 0, l: this.lobOn ? [...this.P.values()].filter(p => p.lob && Date.now() - p.lob.at < 25000).map(p => ({ code: p.lob.code, fl: p.lob.fl, df: p.lob.df, g: p.lob.g, n: p.lob.n, nk: p.lob.nk })).slice(0, 40) : [] } }
  play(ws, ip, cc) {
    if ([...this.P.values()].filter(p => p.ip === ip).length >= 12) { ws.close(4008, 'many'); return }
    const p = { ws, fl: new Set(), pub: '', fn: '', lob: null, cc, id: 'p' + (++this.n).toString(36), ip, nick: '👻', since: Date.now(), seen: Date.now(), st: {}, watch: new Set(), tok: 20, tt: Date.now() }; this.P.set(ws, p);
    this.peak = Math.max(this.peak, this.P.size); if (this.P.size > this.peakAll) { this.peakAll = this.P.size; this.put('peak', this.peakAll) }
    this.tell(ws, this.evNow()); this.count('visit', 'all'); if (cc) this.count('country', cc);
    const gone = () => { if (!this.P.delete(ws)) return; const L = this.mates(p); if (this.F.get(p.pub) === p) this.F.delete(p.pub); L.forEach(q => this.sendMates(q)) }; ws.addEventListener('close', gone); ws.addEventListener('error', gone);
    ws.addEventListener('message', e => {
      const t = Date.now(); p.tok = Math.min(20, p.tok + (t - p.tt) / 250); p.tt = t; if (--p.tok < 0 || typeof e.data !== 'string' || e.data.length > 9000) return;
      let m; try { m = JSON.parse(e.data) } catch { return } if (!m || typeof m !== 'object') return; p.seen = t;
      if (m.t === 'st') {
        if (m.nick != null) p.nick = clean(m.nick, 14).replace(/\n/g, ' ') || '👻'; p.acc = m.acc ? 1 : 0;
        const was = p.st.s + '|' + p.st.room;
        p.st = { mode: clean(m.mode, 12), lv: int(m.lv, 0, 999), df: int(m.df, 0, 3), s: ['menu', 'play', 'over'].includes(m.s) ? m.s : 'menu', el: int(m.el, 0, 99999), keys: int(m.keys, 0, 4), fear: int(m.fear, 0, 100), bat: int(m.bat, 0, 100), lang: m.lang === 'en' ? 'en' : 'he', dev: m.dev ? 1 : 0, room: /^[A-Za-z0-9]{3,8}$/.test(m.room || '') ? m.room : '' };
        if (p.pub && was !== p.st.s + '|' + p.st.room) this.mates(p).forEach(q => this.sendMates(q));
      } else if (m.t === 'ev') { const v = clean(m.v, 24).replace(/[\n|]/g, ' '); if (EVK.has(m.k) && v) this.count(m.k, v) }
      else if (m.t === 'bug') { if (Object.hasOwn(BUG, m.k) && this.rate('bug' + ip, 8, 3600e3)) { this.log('🐞 ' + p.nick + ': ' + BUG[m.k] + ' · צ׳פטר 3 קומה ' + int(m.f, 1, 4) + ' · ' + (m.dev ? 'טלפון' : 'מחשב') + ' · ' + int(m.fps, 0, 240) + ' תמונות בשנייה'); this.count('bug', m.k) } }
      else if (m.t === 'pos') { for (const a of p.watch) this.A.has(a) ? this.tell(a, { t: 'pos', id: p.id, d: m.d }) : p.watch.delete(a); if (!p.watch.size) this.tell(ws, { t: 'watch', on: 0 }) }
      else if (m.t === 'lobs') this.tell(ws, this.lobbies());
      else if (m.t === 'lob') p.lob = this.lobOn && !m.off && /^\d{5}$/.test(m.code || '') && Array.isArray(m.nk) ? { code: m.code, fl: int(m.fl, 1, 5), df: m.df == null ? null : int(m.df, 0, 3), g: ['coop', 'traitor', 'hide'].includes(m.g) ? m.g : 'coop', n: int(m.n, 1, 7), nk: [int(m.nk[0], 0, 99), int(m.nk[1], 0, 99), int(m.nk[2], 1, 99)], at: t } : null;
      else if (['fr', 'fadd', 'fdel', 'inv'].includes(m.t)) this.social(p, m, ip).catch(() => { });
      else if (m.t === 'ack') for (const a of this.A) this.tell(a, { t: 'ack', id: p.id, nick: p.nick, c: clean(m.c, 12), ok: m.ok ? 1 : 0 });
    });
  }
  admin(ws, ip) {
    let ok = false; const w = setTimeout(() => { if (!ok) ws.close(4001, 'key') }, 10000);
    const gone = () => { clearTimeout(w); this.A.delete(ws); for (const p of this.P.values()) p.watch.delete(ws) }; ws.addEventListener('close', gone); ws.addEventListener('error', gone);
    ws.addEventListener('message', async e => {
      let m; try { m = JSON.parse(e.data) } catch { return } if (!m || String(e.data).length > 2000) return;
      if (!ok) {
        const K = this.env.ADMIN_KEY || ''; if (!this.rate('key' + ip, 6, 600000)) { this.tell(ws, { t: 'no', w: 'rate' }); ws.close(4003, 'rate'); return }
        if (m.t !== 'key' || K.length < 12 || !same(await sha('k' + m.k), await sha('k' + K))) { this.tell(ws, { t: 'no', w: K.length < 12 ? 'setup' : 'key' }); ws.close(4003, 'key'); return }
        ok = true; this.lim.delete('key' + ip); this.A.add(ws); this.tell(ws, { t: 'ok' }); this.beat(); return
      }
      const to = [...this.P].filter(([, p]) => m.to === 'all' || p.id === m.to || (typeof m.to === 'string' && m.to.startsWith('room:') && p.st.room === m.to.slice(5)));
      const who = () => m.to === 'all' ? 'כולם' : to.map(q => q[1].nick).join(', ').slice(0, 60);
      if (m.t === 'cmd' && CMDS.has(m.c)) { const a = clean(m.a, 140); to.forEach(([s]) => this.tell(s, { t: 'cmd', c: m.c, a })); this.log(m.c + (a ? ' "' + a + '"' : '') + ' → ' + who()); this.tell(ws, { t: 'sent', c: m.c, n: to.length }) }
      else if (m.t === 'ev') { const mult = int(m.mult, 1, 5), min = int(m.min, 1, 720); this.ev = { mult, txt: clean(m.txt, 80), until: Date.now() + min * 60000 }; this.put('ev', JSON.stringify(this.ev)); for (const s of this.P.keys()) this.tell(s, this.evNow()); this.log('אירוע ×' + mult + ' ל-' + min + ' דק׳'); this.beat() }
      else if (m.t === 'evoff') { this.ev = null; this.put('ev', 'null'); for (const s of this.P.keys()) this.tell(s, this.evNow()); this.log('האירוע נעצר'); this.beat() }
      else if (m.t === 'lobby') { this.lobOn = !!m.on; this.put('lobby', this.lobOn ? '1' : '0'); this.log(this.lobOn ? 'הלובי המשותף נפתח' : 'הלובי המשותף נסגר'); if (!this.lobOn) for (const p of this.P.values()) p.lob = null; this.beat() }
      else if (m.t === 'kick' && m.to !== 'all') { to.forEach(([s, p]) => { this.block.set(p.ip, Date.now() + 3600e3); this.tell(s, { t: 'kick' }); this.P.delete(s); setTimeout(() => { try { s.close(4009, 'kick') } catch { } }, 300) }); this.log('הוצא → ' + who()); this.beat() }
      else if (m.t === 'nick') { to.forEach(([s, p]) => { p.nick = '👻 ' + p.id; this.tell(s, { t: 'nick' }) }); this.beat() }
      else if (m.t === 'watch') { for (const [s, p] of this.P) { if (p.watch.delete(ws) && !p.watch.size) this.tell(s, { t: 'watch', on: 0 }) } if (m.on) to.slice(0, 1).forEach(([s, p]) => { p.watch.add(ws); this.tell(s, { t: 'watch', on: 1 }) }) }
      else if (m.t === 'stats') {
        this.flush(); const d = int(m.days, 1, 365), from = new Date(Date.now() - (d - 1) * 864e5 + 2 * 3600e3).toISOString().slice(0, 10);
        this.tell(ws, { t: 'stats', days: d, tot: this.sql.exec('SELECT k,v,SUM(n) n FROM s WHERE d>=? GROUP BY k,v ORDER BY n DESC LIMIT 300', from).toArray(), by: this.sql.exec("SELECT d,k,SUM(n) n FROM s WHERE d>=? AND k IN('visit','start','min') GROUP BY d,k ORDER BY d", from).toArray(), acc: this.sql.exec('SELECT COUNT(*) n FROM u').one().n, gacc: this.sql.exec('SELECT COUNT(*) n FROM g').one().n, log: this.sql.exec('SELECT t,x FROM log ORDER BY t DESC LIMIT 40').toArray() })
      }
    });
  }
  // name + a key the player's device made from the password. The password itself never arrives here.
  async acc(op, req, ip) {
    if (req.method !== 'POST') return J({ e: 'post' }, 405); const tx = await req.text(); if (tx.length > 70000) return J({ e: 'big' }, 413);
    let m; try { m = JSON.parse(tx) } catch { return J({ e: 'json' }, 400) } const name = String(m.name || '').normalize('NFC').trim().toLowerCase();
    const okN = /^[\p{L}\p{N}_-]{3,14}$/u.test(name), okK = /^[0-9a-f]{64}$/.test(m.key || '');
    const data = m.data == null ? null : JSON.stringify(m.data); if (data && data.length > 50000) return J({ e: 'big' }, 413);
    const find = () => this.sql.exec('SELECT * FROM u WHERE name=?', name).toArray()[0];
    // a random key for one device. Only its hash is kept
    const token = async n => { const k = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join(''), h = await sha('tk' + k); this.sql.exec('DELETE FROM tk WHERE t<?', Date.now() - 365 * 864e5); this.sql.exec('INSERT INTO tk VALUES(?,?,?)', h, n, Date.now()); this.sql.exec('DELETE FROM tk WHERE name=? AND h NOT IN(SELECT h FROM tk WHERE name=? ORDER BY t DESC LIMIT 10)', n, n); return k };
    // the password key, or the key this device got from a Google sign in
    const auth = async row => { if (!okK) return false; if (row && same(await sha(row.salt + m.key), row.h)) return true; const h = await sha('tk' + m.key), q = this.sql.exec('SELECT name FROM tk WHERE h=?', h).toArray()[0]; if (!row || !q || q.name !== row.name) return false; this.sql.exec('UPDATE tk SET t=? WHERE h=?', Date.now(), h); return true };
    if (op === 'g' || op === 'gnew' || op === 'glink') {
      if (!this.rate('goog' + ip, 30, 600000)) return J({ e: 'rate' }, 429); const id = await google(m.cred, this.env); if (!id) return J({ e: 'google' }, 401);
      const own = () => this.sql.exec('SELECT name FROM g WHERE id=?', id).toArray()[0]?.name, enter = async n => { const k = await token(n), row = this.sql.exec('SELECT data FROM u WHERE name=?', n).toArray()[0]; return J({ ok: 1, name: n, key: k, data: JSON.parse(row?.data || '{}') }) };
      if (own()) return op === 'glink' ? J({ e: 'used' }, 409) : enter(own()); if (op === 'g') return J({ ok: 1, need: 1 });
      if (!okN) return J({ e: 'bad' }, 400);
      if (op === 'glink') { if (!this.rate('try' + ip + name, 60, 600000)) return J({ e: 'rate' }, 429); if (!await auth(find())) { this.rate('bad' + name, 10, 600000); return J({ e: 'login' }, 401) } if (own()) return J({ e: 'used' }, 409); this.sql.exec('DELETE FROM g WHERE name=?', name); this.sql.exec('INSERT INTO g VALUES(?,?)', id, name); return J({ ok: 1 }) }
      if (!this.rate('new' + ip, 12, 3600e3)) return J({ e: 'rate' }, 429); if (find()) return J({ e: 'taken' }, 409);
      this.sql.exec('INSERT INTO u VALUES(?,?,?,?,?)', name, crypto.randomUUID(), 'google', data || '{}', Date.now()); this.sql.exec('INSERT INTO g VALUES(?,?)', id, name); return enter(name)
    }
    if (!okN || !okK) return J({ e: 'bad' }, 400);
    const row = find();
    if (op === 'new') { if (!this.rate('new' + ip, 12, 3600e3)) return J({ e: 'rate' }, 429); if (row) return J({ e: 'taken' }, 409); const salt = crypto.randomUUID(); const h = await sha(salt + m.key); if (find()) return J({ e: 'taken' }, 409); this.sql.exec('INSERT INTO u VALUES(?,?,?,?,?)', name, salt, h, data || '{}', Date.now()); return J({ ok: 1 }) }
    if (!this.rate('try' + ip + name, 60, 600000) || (this.lim.get('bad' + name)?.n || 0) >= 10 && this.lim.get('bad' + name).t > Date.now()) return J({ e: 'rate' }, 429);
    if (!await auth(row)) { this.rate('bad' + name, 10, 600000); return J({ e: 'login' }, 401) }
    if (op === 'in') return J({ ok: 1, data: JSON.parse(row.data), upd: row.upd, g: this.sql.exec('SELECT 1 FROM g WHERE name=?', name).toArray().length });
    if (op === 'save' && data) { this.sql.exec('UPDATE u SET data=?,upd=? WHERE name=?', data, Date.now(), name); return J({ ok: 1 }) }
    if (op === 'ren') {
      const to = String(m.to || '').normalize('NFC').toLowerCase(), goog = this.sql.exec('SELECT 1 FROM g WHERE name=?', name).toArray().length; if (!/^[\p{L}\p{N}_-]{3,14}$/u.test(to)) return J({ e: 'bad' }, 400);
      const salt = crypto.randomUUID(), isK = /^[0-9a-f]{64}$/.test(m.nkey || ''); if (!isK && row.h !== 'google' && !goog) return J({ e: 'bad' }, 400); if (!this.rate('ren' + ip, 6, 3600e3)) return J({ e: 'rate' }, 429);
      const h = isK ? await sha(salt + m.nkey) : 'google'; if (this.sql.exec('SELECT 1 FROM u WHERE name=?', to).toArray().length) return J({ e: 'taken' }, 409);
      this.sql.exec('UPDATE u SET name=?,salt=?,h=?,upd=? WHERE name=?', to, salt, h, Date.now(), name); this.sql.exec('UPDATE g SET name=? WHERE name=?', to, name); this.sql.exec('UPDATE tk SET name=? WHERE name=?', to, name); return J({ ok: 1, name: to })
    }
    if (op === 'out') { this.sql.exec('DELETE FROM tk WHERE h=? AND name=?', await sha('tk' + m.key), name); return J({ ok: 1 }) }
    if (op === 'del') { this.sql.exec('DELETE FROM u WHERE name=?', name); this.sql.exec('DELETE FROM g WHERE name=?', name); this.sql.exec('DELETE FROM tk WHERE name=?', name); return J({ ok: 1 }) }
    return J({ e: 'op' }, 400);
  }
}
