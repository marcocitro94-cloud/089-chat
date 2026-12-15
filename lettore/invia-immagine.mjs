#!/usr/bin/env node
// 089 Chat - invia un'immagine in chat a nome di un componente del team (o di Muse).
// Uso:   node invia-immagine.mjs <chat> <autore> <file> ["didascalia"] [--prova]
// Esempi: node invia-immagine.mjs gennaro Gennaro ~/Desktop/demo.png "Ecco la demo"
//         node invia-immagine.mjs team Sofia ./post.jpg --prova      (non invia: controlla solo)
// Riduce da sola l'immagine (max 1280 px, JPEG) con sips di macOS. La chiave del team si legge da ~/.089chat-key.
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const URL_API = process.env.URL_API || "https://chat-089-api.marco-citro94.workers.dev";
const CHAT = ["team", "vittorio", "gennaro", "carmela", "amedeo", "sofia", "claudio", "gianluca", "gemello"];
const AUTORI = ["Marco", "Muse", "Gennaro", "Sofia", "Carmela", "Claudio", "Gianluca", "Gemello Marco", "Vittorio", "Amedeo"];
const MAX_B64 = 1200000; // limite del server (~900 KB di immagine)

const args = process.argv.slice(2);
const PROVA = args.includes("--prova");
const [chat, autore, file, didascalia = ""] = args.filter((a) => a !== "--prova");
const esci = (m) => { console.error(m); process.exit(1); };

if (!chat || !autore || !file) esci("Uso: node invia-immagine.mjs <chat> <autore> <file> [\"didascalia\"] [--prova]");
if (!CHAT.includes(chat)) esci("Chat non valida. Ammesse: " + CHAT.join(", "));
if (!AUTORI.includes(autore)) esci("Autore non valido. Ammessi: " + AUTORI.join(", "));
const percorso = resolve(file.replace(/^~(?=\/)/, homedir()));
if (!existsSync(percorso)) esci("File non trovato: " + percorso);
const CHIAVE = (process.env.CHIAVE_TEAM || (existsSync(join(homedir(), ".089chat-key")) ? readFileSync(join(homedir(), ".089chat-key"), "utf8") : "")).trim();
if (!CHIAVE && !PROVA) esci("Manca la chiave del team (~/.089chat-key).");

const tmp = mkdtempSync(join(tmpdir(), "img089-"));
try {
  let b64 = "";
  for (const [lato, qualita] of [[1280, 80], [1024, 70], [800, 60], [640, 50]]) {
    const out = join(tmp, "r.jpg");
    execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", String(qualita), "-Z", String(lato), percorso, "--out", out], { stdio: "ignore" });
    b64 = readFileSync(out).toString("base64");
    if (b64.length <= MAX_B64) break;
  }
  if (b64.length > MAX_B64) esci("Immagine troppo grande anche ridotta.");
  console.log(`Immagine pronta: ${Math.round(b64.length * 0.75 / 1024)} KB, chat «${chat}», autore ${autore}.`);
  if (PROVA) { console.log("[PROVA] non inviata."); process.exit(0); }
  const r = await fetch(`${URL_API}/api/chats/${chat}/messages`, {
    method: "POST", headers: { "X-Team-Key": CHIAVE, "Content-Type": "application/json" },
    body: JSON.stringify({ autore, testo: didascalia, immagine: { mime: "image/jpeg", dati: b64 } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) esci("Errore dal server: " + (j.errore || r.status));
  console.log("Inviata.");
} finally { rmSync(tmp, { recursive: true, force: true }); }
