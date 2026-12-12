// 089 Chat: funziona anche offline e apre la chat giusta quando tocchi una notifica
const CACHE = "089chat-v12";
const CFG = "089cfg"; // indirizzo del centralino e codice, scritti dall'app
const FILES = ["./", "./index.html", "./manifest.webmanifest", "./icon-180.png", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== CFG).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Prima la rete (così vedi sempre l'ultima versione), poi la copia salvata se sei offline
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  // le chiamate al centralino (altro sito) vanno dritte in rete, senza passare di qui
  if (new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request).then(r => r || caches.match("./index.html")))
  );
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const data = e.notification.data || {};
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (all.length) {
      const c = all[0];
      await c.focus();
      c.postMessage({ open: data.chat, msg: data.msg });
      return;
    }
    const url = "./" + (data.chat ? "#chat=" + data.chat + (data.msg ? "&msg=" + data.msg : "") : "");
    await self.clients.openWindow(url);
  })());
});

// Il team ti ha scritto: il centralino manda un avviso vuoto, qui si scaricano i messaggi e si mostrano
async function leggiCfg(k) { try { const r = await (await caches.open(CFG)).match("./__" + k); return r ? await r.json() : null; } catch (e) { return null; } }
async function salvaCfg(k, v) { try { await (await caches.open(CFG)).put("./__" + k, new Response(JSON.stringify(v))); } catch (e) {} }

self.addEventListener("push", e => {
  e.waitUntil((async () => {
    const c = (await leggiCfg("cfg")) || {};
    const visto = Math.max((await leggiCfg("visto")) || 0, c.last || 0);
    let items = [];
    try {
      if (c.url && c.sess && visto > 0) {
        const r = await fetch(c.url + "/api/sync?since=" + visto, { headers: { "X-Sessione": c.sess } });
        const msgs = (await r.json()).messaggi || [];
        if (msgs.length) await salvaCfg("visto", Math.max(...msgs.map(m => m.id)));
        items = msgs.filter(m => m.autore !== c.autore);
      }
    } catch (err) {}
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    wins.forEach(w => w.postMessage({ inbox: true }));
    if (!items.length) {
      await self.registration.showNotification("089 Chat", { body: "Nuovo messaggio", tag: "089", icon: "icon-192.png", badge: "icon-192.png", data: {} });
      return;
    }
    const perChat = {};
    items.forEach(m => (perChat[m.chat] = perChat[m.chat] || []).push(m));
    for (const [chat, ms] of Object.entries(perChat).slice(0, 4)) {
      const nome = (c.names || {})[chat] || "089 Chat";
      const testo = ms.map(m => m.autore + ": " + m.testo).join("\n");
      await self.registration.showNotification(nome, {
        body: c.preview === false ? (ms.length > 1 ? ms.length + " nuovi messaggi" : "Nuovo messaggio") : testo.slice(0, 220),
        tag: chat, renotify: true, icon: "icon-192.png", badge: "icon-192.png", data: { chat }
      });
    }
  })());
});
