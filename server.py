import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent
DATABASE_PATH = Path(os.environ.get("DATABASE_PATH", "/data/gruscionary.sqlite3"))
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8080"))
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "0").lower() in {"1", "true", "yes"}
SESSION_TTL = 8 * 60 * 60
MAX_REQUEST_BYTES = 4 * 1024 * 1024
MAX_IMAGE_CHARS = 3 * 1024 * 1024
USERNAME = os.environ.get("APP_USERNAME", "")
PASSWORD = os.environ.get("APP_PASSWORD", "")
PASSWORD_SALT = secrets.token_bytes(32)
PASSWORD_HASH = hashlib.pbkdf2_hmac(
    "sha256", PASSWORD.encode("utf-8"), PASSWORD_SALT, 600_000
)
LOGIN_ATTEMPTS = {}
LOGIN_ATTEMPTS_LOCK = threading.Lock()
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
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                expires_at INTEGER NOT NULL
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


def valid_login(username, password, client_ip):
    now = time.time()
    with LOGIN_ATTEMPTS_LOCK:
        attempts = [stamp for stamp in LOGIN_ATTEMPTS.get(client_ip, []) if now - stamp < 300]
        LOGIN_ATTEMPTS[client_ip] = attempts
        if len(attempts) >= 5:
            return False

    password_hash = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), PASSWORD_SALT, 600_000
    )
    valid = hmac.compare_digest(username.encode("utf-8"), USERNAME.encode("utf-8"))
    valid = hmac.compare_digest(password_hash, PASSWORD_HASH) and valid

    with LOGIN_ATTEMPTS_LOCK:
        if valid:
            LOGIN_ATTEMPTS.pop(client_ip, None)
        else:
            LOGIN_ATTEMPTS.setdefault(client_ip, []).append(now)
    return valid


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
        # Do not log request bodies, which may contain login credentials.
        super().log_message(format_string, *args)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/session":
            self.handle_session_status()
            return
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
        if path == "/api/login":
            self.handle_login()
            return
        if path == "/api/logout":
            self.handle_logout()
            return
        if path in {"/api/words", "/api/quotes"}:
            if not self.require_session():
                return
            try:
                body = self.read_json_body()
                store_name = path.rsplit("/", 1)[1]
                item = self.validate_item(store_name, body)
                self.store_item(store_name, item)
                self.send_json(201, item)
            except ValueError as error:
                self.send_json(400, {"error": str(error)})
            except sqlite3.Error:
                self.send_json(500, {"error": "Databázi se nepodařilo uložit záznam."})
            return
        self.send_json(404, {"error": "Požadovaná cesta nebyla nalezena."})

    def do_DELETE(self):
        if not self.require_session():
            return
        match = re.fullmatch(r"/api/(words|quotes)/([A-Za-z0-9_-]{1,64})", urlsplit(self.path).path)
        if not match:
            self.send_json(404, {"error": "Požadovaný záznam nebyl nalezen."})
            return
        store_name, item_id = match.groups()
        try:
            with database_connection() as connection:
                connection.execute(f"DELETE FROM {store_name} WHERE id = ?", (item_id,))
            self.send_json(200, {"deleted": True})
        except sqlite3.Error:
            self.send_json(500, {"error": "Záznam se nepodařilo odebrat."})

    def handle_session_status(self):
        try:
            session = self.get_session()
            self.send_json(200, {"authenticated": session is not None})
        except sqlite3.Error:
            self.send_json(500, {"error": "Stav přihlášení se nepodařilo ověřit."})

    def handle_login(self):
        try:
            body = self.read_json_body()
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
            return

        if not isinstance(body, dict):
            self.send_json(400, {"error": "Zadejte uživatelské jméno a heslo."})
            return
        username = body.get("username")
        password = body.get("password")
        if not isinstance(username, str) or not isinstance(password, str):
            self.send_json(400, {"error": "Zadejte uživatelské jméno a heslo."})
            return
        if len(username) > 64 or len(password) > 1024:
            self.send_json(400, {"error": "Uživatelské jméno nebo heslo je příliš dlouhé."})
            return
        if not valid_login(username, password, self.client_address[0]):
            self.send_json(401, {"error": "Nesprávné uživatelské jméno nebo heslo."})
            return

        token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(token.encode("ascii")).hexdigest()
        expires_at = int(time.time()) + SESSION_TTL
        with database_connection() as connection:
            connection.execute(
                "INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)",
                (token_hash, expires_at),
            )
        self.send_json(
            200,
            {"authenticated": True},
            cookie=self.session_cookie(token, SESSION_TTL),
        )

    def handle_logout(self):
        token = self.get_cookie_token()
        if token:
            token_hash = hashlib.sha256(token.encode("ascii")).hexdigest()
            with database_connection() as connection:
                connection.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
        self.send_json(200, {"authenticated": False}, cookie=self.session_cookie("", 0))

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
        created_at = body.get("createdAt", int(time.time() * 1000))
        if not isinstance(item_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", item_id):
            raise ValueError("Neplatný identifikátor záznamu.")
        if not isinstance(created_at, int) or isinstance(created_at, bool):
            raise ValueError("Neplatné datum záznamu.")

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
                    ON CONFLICT(id) DO UPDATE SET
                      created_at=excluded.created_at,
                      word=excluded.word,
                      pronunciation=excluded.pronunciation,
                      image=excluded.image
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
                    ON CONFLICT(id) DO UPDATE SET
                      created_at=excluded.created_at,
                      text=excluded.text,
                      author=excluded.author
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

    def require_session(self):
        try:
            if self.get_session() is not None:
                return True
        except sqlite3.Error:
            self.send_json(500, {"error": "Přihlášení se nepodařilo ověřit."})
            return False
        self.send_json(401, {"error": "Pro pokračování se přihlaste."})
        return False

    def get_session(self):
        token = self.get_cookie_token()
        if not token:
            return None
        token_hash = hashlib.sha256(token.encode("ascii")).hexdigest()
        now = int(time.time())
        with database_connection() as connection:
            row = connection.execute(
                "SELECT expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?",
                (token_hash, now),
            ).fetchone()
            connection.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        return row

    def get_cookie_token(self):
        for cookie in self.headers.get("Cookie", "").split(";"):
            name, separator, value = cookie.strip().partition("=")
            if separator and name == "gruscionary_session":
                try:
                    value.encode("ascii")
                    return value
                except UnicodeEncodeError:
                    return None
        return None

    def session_cookie(self, token, max_age):
        secure = "; Secure" if COOKIE_SECURE else ""
        return (
            f"gruscionary_session={token}; HttpOnly; SameSite=Strict; "
            f"Path=/; Max-Age={max_age}{secure}"
        )

    def send_json(self, status, payload, cookie=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        if cookie:
            self.send_header("Set-Cookie", cookie)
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
    if not USERNAME or len(USERNAME) > 64:
        raise SystemExit("Set APP_USERNAME to a non-empty username (maximum 64 characters).")
    if len(PASSWORD) < 12:
        raise SystemExit("Set APP_PASSWORD to a password with at least 12 characters.")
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
