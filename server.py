import json
import mimetypes
import os
import re
import sqlite3
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent
DATABASE_PATH = Path(os.environ.get("DATABASE_PATH", "/data/gruscionary.sqlite3"))
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8080"))
MAX_REQUEST_BYTES = 4 * 1024 * 1024
MAX_IMAGE_CHARS = 3 * 1024 * 1024
STATIC_FILES = {
    "/": "index.html",
    "/index.html": "index.html",
    "/style.css": "style.css",
    "/main.js": "main.js",
    "/god.jpg": "god.jpg",
}


def initialize_database():
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    with database_connection() as connection:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA busy_timeout=5000")
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS words (
                id TEXT PRIMARY KEY,
                created_at INTEGER NOT NULL,
                word TEXT NOT NULL,
                pronunciation TEXT NOT NULL,
                image TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS quotes (
                id TEXT PRIMARY KEY,
                created_at INTEGER NOT NULL,
                text TEXT NOT NULL,
                author TEXT NOT NULL
            );
            """
        )


@contextmanager
def database_connection():
    connection = sqlite3.connect(DATABASE_PATH, timeout=5)
    connection.row_factory = sqlite3.Row
    try:
        with connection:
            yield connection
    finally:
        connection.close()


class AppHandler(BaseHTTPRequestHandler):
    server_version = "Gruscionary"

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; "
            "img-src 'self' data: http: https:; "
            "connect-src 'self'; "
            "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
        )
        super().end_headers()

    def log_message(self, format_string, *args):
        super().log_message(format_string, *args)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in {"/api/words", "/api/quotes"}:
            self.handle_collection_get(path.rsplit("/", 1)[1])
            return
        file_name = STATIC_FILES.get(path)
        if file_name is None:
            self.send_error(404)
            return
        self.serve_static(file_name)

    def do_POST(self):
        path = urlsplit(self.path).path
        if path in {"/api/words", "/api/quotes"}:
            try:
                body = self.read_json_body()
                store_name = path.rsplit("/", 1)[1]
                item = self.validate_item(store_name, body)
                self.store_item(store_name, item)
                self.send_json(201, item)
            except ValueError as error:
                self.send_json(400, {"error": str(error)})
            except sqlite3.IntegrityError:
                self.send_json(409, {"error": "Tento záznam už byl přidán."})
            except sqlite3.Error:
                self.send_json(500, {"error": "Databázi se nepodařilo uložit záznam."})
            return
        self.send_json(404, {"error": "Požadovaná cesta nebyla nalezena."})

    def do_DELETE(self):
        self.send_json(403, {"error": "Záznamy jsou společné a nelze je mazat."})

    def handle_collection_get(self, store_name):
        table_columns = {
            "words": "id, created_at, word, pronunciation, image",
            "quotes": "id, created_at, text, author",
        }
        try:
            with database_connection() as connection:
                rows = connection.execute(
                    f"SELECT {table_columns[store_name]} FROM {store_name} ORDER BY created_at DESC"
                ).fetchall()
            items = []
            for row in rows:
                item = dict(row)
                item["createdAt"] = item.pop("created_at")
                items.append(item)
            self.send_json(200, items)
        except sqlite3.Error:
            self.send_json(500, {"error": "Záznamy se nepodařilo načíst."})

    def validate_item(self, store_name, body):
        if not isinstance(body, dict):
            raise ValueError("Neplatná data záznamu.")
        item_id = body.get("id")
        if not isinstance(item_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", item_id):
            raise ValueError("Neplatný identifikátor záznamu.")
        created_at = int(time.time() * 1000)

        if store_name == "words":
            word = self.required_text(body, "word", 80)
            pronunciation = self.required_text(body, "pronunciation", 100)
            image = self.required_text(body, "image", MAX_IMAGE_CHARS)
            if image.startswith("data:"):
                if not re.match(r"^data:image/(png|jpeg|webp|gif);base64,", image):
                    raise ValueError("Vybraný obrázek má nepodporovaný formát.")
            else:
                parsed_image = urlsplit(image)
                if parsed_image.scheme not in {"http", "https"} or not parsed_image.netloc:
                    raise ValueError("Odkaz na obrázek musí začínat http:// nebo https://.")
            return {
                "id": item_id,
                "createdAt": created_at,
                "word": word,
                "pronunciation": pronunciation,
                "image": image,
            }

        text = self.required_text(body, "text", 500)
        author = body.get("author", "")
        if not isinstance(author, str) or len(author) > 100:
            raise ValueError("Autor může mít nejvýše 100 znaků.")
        return {
            "id": item_id,
            "createdAt": created_at,
            "text": text,
            "author": author.strip(),
        }

    @staticmethod
    def required_text(body, field, max_length):
        value = body.get(field)
        if not isinstance(value, str) or not value.strip() or len(value) > max_length:
            raise ValueError(f"Pole {field} je prázdné nebo příliš dlouhé.")
        return value.strip()

    @staticmethod
    def store_item(store_name, item):
        with database_connection() as connection:
            if store_name == "words":
                connection.execute(
                    """
                    INSERT INTO words (id, created_at, word, pronunciation, image)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        item["id"],
                        item["createdAt"],
                        item["word"],
                        item["pronunciation"],
                        item["image"],
                    ),
                )
            else:
                connection.execute(
                    """
                    INSERT INTO quotes (id, created_at, text, author)
                    VALUES (?, ?, ?, ?)
                    """,
                    (item["id"], item["createdAt"], item["text"], item["author"]),
                )

    def read_json_body(self):
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError as error:
            raise ValueError("Neplatná délka požadavku.") from error
        if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
            raise ValueError("Požadavek je prázdný nebo příliš velký.")
        try:
            return json.loads(self.rfile.read(content_length))
        except (json.JSONDecodeError, UnicodeDecodeError) as error:
            raise ValueError("Požadavek neobsahuje platný JSON.") from error

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def serve_static(self, file_name):
        path = ROOT / file_name
        try:
            body = path.read_bytes()
        except OSError:
            self.send_error(404)
            return
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)


def main():
    initialize_database()
    server = ThreadingHTTPServer((HOST, PORT), AppHandler)
    print(f"Gruscionary listening on {HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
