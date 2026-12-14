-- Da eseguire UNA volta sul database già online (chat-089), prima di caricare il nuovo worker.
CREATE TABLE IF NOT EXISTS immagini (id INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT NOT NULL, mime TEXT NOT NULL, dati TEXT NOT NULL, ts INTEGER NOT NULL);
ALTER TABLE messaggi ADD COLUMN img INTEGER;
