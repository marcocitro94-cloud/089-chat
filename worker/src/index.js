// 089 Chat - API condivisa (Cloudflare Worker + D1).
// Segreti (solo lato server, mai nel codice): PIN_CHAT, CHIAVE_TEAM.

const CHATS = ["team", "vittorio", "gennaro", "carmela", "amedeo", "sofia", "claudio", "gianluca", "gemello"];
const AUTORI = ["Marco", "Muse", "Gennaro", "Sofia", "Carmela", "Claudio", "Gianluca", "Gemello Marco", "Vittorio", "Amedeo"];
const MAX_TESTO = 4000;
const LIMITE_MSG_AL_MINUTO = 30; // per indirizzo IP (o per chiave team)
const LIMITE_LOGIN_FALLITI = 5; // ogni 15 minuti per indirizzo IP
const LIMITE_LOGIN_GLOBALE = 40; // ogni 15 minuti in totale (contro attacchi da più IP)

const enc = new TextEncoder();

// --- Notifiche push (avviso vuoto firmato VAPID: la pagina/service worker scarica poi i messaggi) ---
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uTesto = (t) => b64u(enc.encode(t));

async function intestazioneVapid(env, endpoint) {
  const intest = b64uTesto(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claim = b64uTesto(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: "https://marcocitro94-cloud.github.io/089-chat/",
  }));
  const chiave = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_PRIVATE_JWK), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const firma = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, chiave, enc.encode(intest + "." + claim));
  return "vapid t=" + intest + "." + claim + "." + b64u(firma) + ", k=" + env.VAPID_PUBLIC;
}

async function mandaPush(env, endpoint) {
  try {
    const r = await fetch(endpoint, { method: "POST", headers: { Authorization: await intestazioneVapid(env, endpoint), TTL: "3600", Urgency: "high" } });
    if (r.status === 404 || r.status === 410) await env.DB.prepare("DELETE FROM iscrizioni WHERE endpoint = ?1").bind(endpoint).run();
    return r.status;
  } catch {
    return 0;
  }
}

async function avvisaTutti(env, autoreMsg) {
  if (!env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC) return;
  const { results } = await env.DB.prepare("SELECT endpoint FROM iscrizioni WHERE autore != ?1 LIMIT 40").bind(autoreMsg).all();
  await Promise.allSettled(results.map((r) => mandaPush(env, r.endpoint)));
}

function cors(req, env) {
  const o = req.headers.get("Origin") || "";
  const ok = (env.ORIGINI_CONSENTITE || "").split(",").map((s) => s.trim()).filter(Boolean);
  const locale = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
  const h = {
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,X-Sessione,X-Team-Key,X-Conferma",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (o && (ok.includes(o) || locale)) h["Access-Control-Allow-Origin"] = o;
  return h;
}

const risposta = (req, env, dati, stato = 200) =>
  new Response(JSON.stringify(dati), {
    status: stato,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(req, env) },
  });

const errore = (req, env, stato, msg) => risposta(req, env, { ok: false, errore: msg }, stato);

async function hmacHex(chiave, testo) {
  const k = await crypto.subtle.importKey("raw", enc.encode(chiave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, enc.encode(testo));
  return [...new Uint8Array(s)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Confronto a tempo costante (confronta gli hash, non i valori)
async function uguali(a, b) {
  const [x, y] = await Promise.all([hmacHex("cmp", String(a)), hmacHex("cmp", String(b))]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}

const gettone = (env) => hmacHex(env.CHIAVE_TEAM, "sessione-web:" + env.PIN_CHAT);

// Chi sta chiamando: "web" (ha inserito il PIN), "team" (chiave API) o null
async function chi(req, env) {
  const t = req.headers.get("X-Team-Key");
  if (t && env.CHIAVE_TEAM && (await uguali(t, env.CHIAVE_TEAM))) return "team";
  const s = req.headers.get("X-Sessione");
  if (s && env.CHIAVE_TEAM && env.PIN_CHAT && (await uguali(s, await gettone(env)))) return "web";
  return null;
}

// Contatore a finestra fissa su D1. Ritorna il conteggio dopo l'incremento.
async function conta(env, chiave, durataSec) {
  const finestra = Math.floor(Date.now() / 1000 / durataSec);
  const k = chiave + ":" + finestra;
  await env.DB.prepare("INSERT INTO limiti (k, n, scade) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + 1")
    .bind(k, Math.floor(Date.now() / 1000) + durataSec * 2).run();
  const r = await env.DB.prepare("SELECT n FROM limiti WHERE k = ?1").bind(k).first();
  if (Math.random() < 0.02) await env.DB.prepare("DELETE FROM limiti WHERE scade < ?1").bind(Math.floor(Date.now() / 1000)).run();
  return r ? r.n : 1;
}

async function conteggio(env, chiave, durataSec) {
  const finestra = Math.floor(Date.now() / 1000 / durataSec);
  const r = await env.DB.prepare("SELECT n FROM limiti WHERE k = ?1").bind(chiave + ":" + finestra).first();
  return r ? r.n : 0;
}

const ip = (req) => req.headers.get("CF-Connecting-IP") || "locale";

const MIME_IMG = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_IMG_B64 = 1200000; // ~900 KB di immagine; la pagina la riduce prima di inviarla
const LIMITE_IMG_AL_MINUTO = 10;

const ROMA = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" });

const formatta = (r) => ({
  id: r.id,
  chat: r.chat,
  autore: r.autore,
  testo: r.testo,
  img: r.img || null,
  ts: r.ts,
  iso: new Date(r.ts).toISOString(),
  ora_roma: ROMA.format(new Date(r.ts)),
});

async function elenco(env, chat, limite) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM (SELECT * FROM messaggi WHERE chat = ?1 ORDER BY id DESC LIMIT ?2) ORDER BY id ASC"
  ).bind(chat, limite).all();
  return results.map(formatta);
}

async function leggiJson(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req, env) });
    if (!env.PIN_CHAT || !env.CHIAVE_TEAM) return errore(req, env, 500, "Server non configurato (mancano i segreti)");

    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "");

    if (p === "/api/health") return risposta(req, env, { ok: true });

    if (p === "/api/push/chiave") return risposta(req, env, { ok: true, chiave: env.VAPID_PUBLIC || null });

    // --- Login con PIN (verificato qui, sul server) ---
    if (p === "/api/login" && req.method === "POST") {
      const chiave = "login:" + ip(req);
      if ((await conteggio(env, chiave, 900)) >= LIMITE_LOGIN_FALLITI || (await conteggio(env, "login:tutti", 900)) >= LIMITE_LOGIN_GLOBALE)
        return errore(req, env, 429, "Troppi tentativi sbagliati. Riprova tra 15 minuti.");
      const b = await leggiJson(req);
      if (!b || typeof b.pin !== "string") return errore(req, env, 400, "PIN mancante");
      if (!(await uguali(b.pin, env.PIN_CHAT))) {
        await conta(env, chiave, 900);
        await conta(env, "login:tutti", 900);
        return errore(req, env, 401, "PIN sbagliato");
      }
      return risposta(req, env, { ok: true, sessione: await gettone(env), autori: AUTORI, chats: CHATS });
    }

    const ruolo = await chi(req, env);
    if (!ruolo) return errore(req, env, 401, "Non autorizzato");

    // --- Sincronizzazione per la pagina: tutto ciò che è nuovo dopo "since" ---
    if (p === "/api/sync" && req.method === "GET") {
      const since = Math.max(0, parseInt(url.searchParams.get("since") || "0", 10) || 0);
      let righe;
      if (since === 0) {
        righe = (await env.DB.prepare("SELECT * FROM (SELECT * FROM messaggi ORDER BY id DESC LIMIT 1500) ORDER BY id ASC").all()).results;
      } else {
        righe = (await env.DB.prepare("SELECT * FROM messaggi WHERE id > ?1 ORDER BY id ASC LIMIT 500").bind(since).all()).results;
      }
      const az = (await env.DB.prepare("SELECT chat, fino_a FROM azzeramenti").all()).results;
      const azzerati = {};
      az.forEach((x) => (azzerati[x.chat] = x.fino_a));
      return risposta(req, env, { ok: true, messaggi: righe.map(formatta), azzerati });
    }

    // --- Notifiche: iscrizione del dispositivo ---
    if (p.startsWith("/api/push/") && req.method === "POST") {
      if ((await conta(env, "push:" + ip(req), 60)) > 20) return errore(req, env, 429, "Troppe richieste");
      const b = await leggiJson(req);
      const endpoint = b && typeof b.endpoint === "string" ? b.endpoint : "";
      if (!/^https:\/\/[^\s]{10,1000}$/.test(endpoint)) return errore(req, env, 400, "Endpoint non valido");
      if (p === "/api/push/iscrivi") {
        if (!AUTORI.includes(b.autore)) return errore(req, env, 400, "Autore non valido");
        await env.DB.prepare("INSERT INTO iscrizioni (endpoint, autore, creato) VALUES (?1, ?2, ?3) ON CONFLICT(endpoint) DO UPDATE SET autore = ?2")
          .bind(endpoint, b.autore, Date.now()).run();
        return risposta(req, env, { ok: true });
      }
      if (p === "/api/push/disiscrivi") {
        await env.DB.prepare("DELETE FROM iscrizioni WHERE endpoint = ?1").bind(endpoint).run();
        return risposta(req, env, { ok: true });
      }
      if (p === "/api/push/prova") {
        const ok = await env.DB.prepare("SELECT 1 AS x FROM iscrizioni WHERE endpoint = ?1").bind(endpoint).first();
        if (!ok) return errore(req, env, 404, "Dispositivo non iscritto");
        return risposta(req, env, { ok: true, stato: await mandaPush(env, endpoint) });
      }
    }

    // --- Un'immagine allegata (serve l'autorizzazione: la pagina la scarica con la sessione) ---
    const mi = p.match(/^\/api\/img\/(\d+)$/);
    if (mi && req.method === "GET") {
      const r = await env.DB.prepare("SELECT mime, dati FROM immagini WHERE id = ?1").bind(parseInt(mi[1], 10)).first();
      if (!r) return errore(req, env, 404, "Immagine inesistente");
      const bin = Uint8Array.from(atob(r.dati), (c) => c.charCodeAt(0));
      return new Response(bin, { headers: { ...cors(req, env), "Content-Type": r.mime, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
    }

    // --- Messaggi di una chat ---
    const m = p.match(/^\/api\/chats\/([a-z]+)\/messages$/);
    if (m) {
      const chat = m[1];
      if (!CHATS.includes(chat)) return errore(req, env, 404, "Chat inesistente: " + chat);

      if (req.method === "GET") {
        const lim = Math.min(200, Math.max(1, parseInt(url.searchParams.get("limit") || "50", 10) || 50));
        return risposta(req, env, { ok: true, chat, messaggi: await elenco(env, chat, lim) });
      }

      if (req.method === "POST") {
        const quota = ruolo === "team" ? "msg:team" : "msg:" + ip(req);
        if ((await conta(env, quota, 60)) > LIMITE_MSG_AL_MINUTO)
          return errore(req, env, 429, "Troppi messaggi in poco tempo. Riprova tra un minuto.");
        const b = await leggiJson(req);
        if (!b) return errore(req, env, 400, "Corpo JSON non valido");
        const autore = typeof b.autore === "string" ? b.autore.trim() : "";
        const testo = typeof b.testo === "string" ? b.testo.trim() : "";
        if (!AUTORI.includes(autore)) return errore(req, env, 400, "Autore non valido. Ammessi: " + AUTORI.join(", "));
        const imm = b.immagine && typeof b.immagine === "object" ? b.immagine : null;
        if (imm) {
          if (!MIME_IMG.includes(imm.mime)) return errore(req, env, 400, "Immagine non valida: ammessi JPEG, PNG, WebP, GIF");
          if (typeof imm.dati !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(imm.dati) || imm.dati.length < 20) return errore(req, env, 400, "Dati dell'immagine non validi (base64)");
          if (imm.dati.length > MAX_IMG_B64) return errore(req, env, 413, "Immagine troppo grande (massimo circa 900 KB)");
          if ((await conta(env, "img:" + (ruolo === "team" ? "team" : ip(req)), 60)) > LIMITE_IMG_AL_MINUTO)
            return errore(req, env, 429, "Troppe immagini in poco tempo. Riprova tra un minuto.");
        }
        if (!testo && !imm) return errore(req, env, 400, "Testo vuoto");
        if (testo.length > MAX_TESTO) return errore(req, env, 400, "Testo troppo lungo (massimo " + MAX_TESTO + " caratteri)");
        const ts = Date.now();
        let r;
        if (imm) {
          const ri = await env.DB.prepare("INSERT INTO immagini (chat, mime, dati, ts) VALUES (?1, ?2, ?3, ?4) RETURNING id")
            .bind(chat, imm.mime, imm.dati, ts).first();
          r = await env.DB.prepare("INSERT INTO messaggi (chat, autore, testo, ts, img) VALUES (?1, ?2, ?3, ?4, ?5) RETURNING *")
            .bind(chat, autore, testo || "📷 Immagine", ts, ri.id).first();
        } else {
          r = await env.DB.prepare("INSERT INTO messaggi (chat, autore, testo, ts) VALUES (?1, ?2, ?3, ?4) RETURNING *")
            .bind(chat, autore, testo, ts).first();
        }
        ctx.waitUntil(avvisaTutti(env, autore));
        return risposta(req, env, { ok: true, messaggio: formatta(r) }, 201);
      }

      if (req.method === "DELETE") {
        // Solo dalla pagina (PIN) e con conferma esplicita
        if (ruolo !== "web") return errore(req, env, 403, "Solo dalla pagina, con il PIN");
        if (req.headers.get("X-Conferma") !== "svuota") return errore(req, env, 400, "Manca la conferma");
        const ultimo = await env.DB.prepare("SELECT COALESCE(MAX(id),0) AS m FROM messaggi WHERE chat = ?1").bind(chat).first();
        await env.DB.batch([
          env.DB.prepare("DELETE FROM immagini WHERE chat = ?1").bind(chat),
          env.DB.prepare("DELETE FROM messaggi WHERE chat = ?1").bind(chat),
          env.DB.prepare("INSERT INTO azzeramenti (chat, fino_a) VALUES (?1, ?2) ON CONFLICT(chat) DO UPDATE SET fino_a = MAX(fino_a, ?2)").bind(chat, ultimo.m),
        ]);
        return risposta(req, env, { ok: true });
      }
    }

    return errore(req, env, 404, "Percorso inesistente");
  },
};
