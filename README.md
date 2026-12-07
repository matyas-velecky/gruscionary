# Gruscionary

Gruscionary je čistě statický český slovníček a sbírka citátů. Aplikace nepotřebuje server, API ani databázi. Záznamy se ukládají pouze do `localStorage` aktuálního prohlížeče.

## Lokální spuštění

```sh
python3 -m http.server 8080
```

Otevřete <http://localhost:8080>.

## Docker

```sh
docker build -t gruscionary .
docker run --detach --name gruscionary --publish 8080:80 gruscionary
```

## GitHub Pages

Nahrajte soubory `index.html`, `style.css`, `main.js` a `god.jpg` do větve publikované přes GitHub Pages.

Záznamy přidané na jednom zařízení se nebudou synchronizovat s jinými zařízeními nebo návštěvníky.
