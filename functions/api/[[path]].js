/* Vie : serveur (Cloudflare Pages Functions + base D1 liée sous le nom « DB »).
   Un seul compte (e-mail + mot de passe). Les données sont rangées élément par élément
   dans la table items(uid, col, id, data, maj, del) — voir SCHEMA.md.
   maj = horodatage en millisecondes attribué par le serveur (ou par Claude quand il écrit
   directement dans la base) ; le dernier écrit gagne ; del = 1 marque une suppression. */

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, hash TEXT NOT NULL, salt TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, uid INTEGER NOT NULL, expire INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS items (uid INTEGER NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, data TEXT, maj INTEGER NOT NULL, del INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (uid, col, id))`,
  `CREATE INDEX IF NOT EXISTS items_maj ON items (uid, maj)`
];
let pret = false;
async function init(env) {
  if (pret) return;
  for (const s of SCHEMA) await env.DB.prepare(s).run();
  pret = true;
}

const ITER = 100000, SESSION_MS = 400 * 864e5, MAX_ITEMS = 500, MAX_DATA = 200000;
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const rnd = n => hex(crypto.getRandomValues(new Uint8Array(n)));
async function pbkdf2(pw, salt, iter) {
  const k = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: iter }, k, 256));
}
function egal(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

const json = (o, st = 200, h = {}) => new Response(JSON.stringify(o), { status: st, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...h } });
const err = (code, st) => json({ ok: false, err: code }, st);
function cookie(tok, age) {
  return `vie_s=${tok}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
}
function lireCookie(req) { const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)vie_s=([a-f0-9]{64})/); return m ? m[1] : null; }

async function session(env, req) {
  const tok = lireCookie(req); if (!tok) return null;
  const s = await env.DB.prepare("SELECT uid, expire FROM sessions WHERE token = ?").bind(tok).first();
  if (!s || s.expire < Date.now()) return null;
  return { uid: s.uid, tok };
}
async function ouvrir(env, uid) {
  const tok = rnd(32);
  await env.DB.prepare("INSERT INTO sessions (token, uid, expire) VALUES (?, ?, ?)").bind(tok, uid, Date.now() + SESSION_MS).run();
  await env.DB.prepare("DELETE FROM sessions WHERE expire < ?").bind(Date.now()).run();
  return tok;
}
async function corps(req) { try { return await req.json(); } catch (e) { return {}; } }
const emailOk = e => typeof e === "string" && e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const colOk = c => typeof c === "string" && /^[A-Za-z0-9_\-\/]{1,120}$/.test(c);
const idOk = i => typeof i === "string" && /^[^\s\/]{1,120}$/.test(i);

export async function onRequest({ request: req, env }) {
  try {
    if (!env.DB) return err("base_absente", 500);
    await init(env);
    const u = new URL(req.url), route = u.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
    const iter = +(env.VIE_ITER || ITER);
    /* anti-CSRF : toute écriture doit porter l'en-tête x-vie (impossible depuis un autre site sans CORS) */
    if (req.method !== "GET" && req.headers.get("x-vie") !== "1") return err("entete", 403);

    if (route === "etat" && req.method === "GET") {
      const s = await session(env, req);
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first("n");
      let email = null; if (s) email = await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(s.uid).first("email");
      return json({ ok: true, connecte: !!s, email, compteExiste: n > 0, now: Date.now() });
    }
    if (route === "inscription" && req.method === "POST") {
      const b = await corps(req), email = String(b.email || "").trim().toLowerCase(), pw = String(b.mdp || "");
      if (!emailOk(email)) return err("email", 400);
      if (pw.length < 8) return err("mdp_court", 400);
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first("n");
      if (n > 0) return err("compte_existe", 409);
      const salt = rnd(16), hash = await pbkdf2(pw, salt, iter);
      const r = await env.DB.prepare("INSERT INTO users (email, hash, salt, created) VALUES (?, ?, ?, ?)").bind(email, hash, salt, Date.now()).run();
      const uid = r.meta.last_row_id;
      const tok = await ouvrir(env, uid);
      return json({ ok: true, email }, 200, { "set-cookie": cookie(tok, SESSION_MS / 1000) });
    }
    if (route === "connexion" && req.method === "POST") {
      const b = await corps(req), email = String(b.email || "").trim().toLowerCase(), pw = String(b.mdp || "");
      const us = await env.DB.prepare("SELECT id, hash, salt FROM users WHERE email = ?").bind(email).first();
      const h = await pbkdf2(pw, us ? us.salt : "x", iter);
      if (!us || !egal(h, us.hash)) return err("identifiants", 401);
      const tok = await ouvrir(env, us.id);
      return json({ ok: true, email }, 200, { "set-cookie": cookie(tok, SESSION_MS / 1000) });
    }
    if (route === "deconnexion" && req.method === "POST") {
      const s = await session(env, req);
      if (s) await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(s.tok).run();
      return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });
    }
    if (route === "sync") {
      const s = await session(env, req); if (!s) return err("session", 401);
      if (req.method === "GET") {
        /* depuis = curseur du client ; on renvoie tout ce qui a changé depuis, avec une marge de 10 s (idempotent) */
        const depuis = Math.max(0, (+u.searchParams.get("depuis") || 0) - 10000);
        const r = await env.DB.prepare("SELECT col, id, data, maj, del FROM items WHERE uid = ? AND maj > ? ORDER BY maj LIMIT 5000").bind(s.uid, depuis).all();
        const items = r.results.map(x => ({ col: x.col, id: x.id, maj: x.maj, del: x.del ? 1 : 0, data: x.del ? null : (() => { try { return JSON.parse(x.data); } catch (e) { return null; } })() }));
        return json({ ok: true, items, now: Date.now() });
      }
      if (req.method === "POST") {
        const b = await corps(req), L = Array.isArray(b.items) ? b.items.slice(0, MAX_ITEMS) : [];
        const now = Date.now(), out = [], stmts = [];
        for (const it of L) {
          if (!colOk(it.col) || !idOk(it.id)) continue;
          const del = it.del ? 1 : 0, data = del ? null : JSON.stringify(it.data == null ? {} : it.data);
          if (data && data.length > MAX_DATA) continue;
          /* le serveur attribue l'heure : l'ordre ne dépend pas de l'horloge de l'appareil */
          stmts.push(env.DB.prepare(
            "INSERT INTO items (uid, col, id, data, maj, del) VALUES (?, ?, ?, ?, ?, ?) " +
            "ON CONFLICT (uid, col, id) DO UPDATE SET data = excluded.data, del = excluded.del, maj = MAX(excluded.maj, items.maj + 1)"
          ).bind(s.uid, it.col, it.id, data, now, del));
          out.push({ col: it.col, id: it.id });
        }
        if (stmts.length) await env.DB.batch(stmts);
        return json({ ok: true, n: out.length, now: Date.now() });
      }
    }
    return err("route", 404);
  } catch (e) {
    return err("serveur", 500);
  }
}
