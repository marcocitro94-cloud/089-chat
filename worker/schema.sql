CREATE TABLE IF NOT EXISTS messaggi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat TEXT NOT NULL,
  autore TEXT NOT NULL,
  testo TEXT NOT NULL,
  ts INTEGER NOT NULL,
  img INTEGER
);
CREATE INDEX IF NOT EXISTS idx_messaggi_chat ON messaggi (chat, id);
CREATE TABLE IF NOT EXISTS azzeramenti (chat TEXT PRIMARY KEY, fino_a INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS limiti (k TEXT PRIMARY KEY, n INTEGER NOT NULL, scade INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS iscrizioni (endpoint TEXT PRIMARY KEY, autore TEXT NOT NULL, creato INTEGER NOT NULL);

-- Immagini nei messaggi (aggiunto dopo): vedi migrazione-immagini.sql per un database già in uso
CREATE TABLE IF NOT EXISTS immagini (id INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT NOT NULL, mime TEXT NOT NULL, dati TEXT NOT NULL, ts INTEGER NOT NULL);
