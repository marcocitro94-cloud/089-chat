# 089 Chat

Pannello comandi del team 089 Informatica, in stile chat.
Ogni messaggio diventa un comando pronto da incollare in Claude.

Su iPhone: apri il link in Safari, tocca Condividi e poi "Aggiungi alla schermata Home".

## Il team ti scrive per primo

Dal lunedì al sabato i componenti ti scrivono da soli: buongiorno alle 8:30 (gruppo),
domande quando a qualcuno serve un'informazione su un lavoro aperto (10:30 e 16:00),
aggiornamento a pranzo (13:00, due componenti) e saluti di fine giornata (18:30, gruppo).
Al massimo 3 messaggi al giorno per componente. Si spegne in Impostazioni > Notifiche.

Da fare una volta sull'hosting (cartella `089chat-api`):
1. Carica `team-api.php`, `lib.php` e `team.php`. Non toccano `api.php`, `config.php` e `.htaccess`, che restano come sono.
2. In cPanel > Processi Cron aggiungi, ogni 15 minuti (`*/15 * * * *`):
   `php /home/UTENTE/public_html/089chat-api/team.php`
3. Nell'app: Impostazioni > Notifiche > "Anche ad app chiusa" > Attiva. Su iPhone l'app deve essere aperta dalla schermata Home.
4. "Prova dal centralino" manda subito una notifica vera.
