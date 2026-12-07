# Gruscionary

## Spuštění v Dockeru

1. Zkopírujte `.env.example` do `.env`.
2. V souboru `.env` nastavte vlastní uživatelské jméno a heslo dlouhé alespoň 12 znaků. Soubor `.env` nikam veřejně nenahrávejte.
3. Sestavte a spusťte aplikaci:

   ```sh
   docker build -t gruscionary .
   docker run --detach --name gruscionary \
     --publish 8080:8080 \
     --env-file .env \
     --volume gruscionary-data:/data \
     gruscionary
   ```

4. Otevřete <http://localhost:8080> a přihlaste se nastavenými údaji.

Slovníček a citáty může veřejnost číst; přidávání a mazání vyžaduje přihlášení vlastníka. Aby stránku viděli i ostatní lidé, musí být kontejner spuštěný na veřejně dostupném serveru a jeho adresa/port musí být zpřístupněné.

Slova, citáty a přihlašovací relace se ukládají do SQLite v pojmenovaném svazku `gruscionary-data`, takže zůstávají zachovány po restartu kontejneru. Ve veřejném provozu používejte HTTPS za reverzní proxy a nastavte `COOKIE_SECURE=1`.

Slovníček a citáty jsou veřejně čitelné. Přidávání a mazání záznamů vyžaduje přihlášení jediného vlastníka; veřejná registrace není k dispozici. Heslo se neukládá jako prostý text; server při spuštění vyžaduje `APP_USERNAME` a `APP_PASSWORD`.
