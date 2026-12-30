"""POST /api/upload: reads a transcript PDF and sends back its courses for the student to check.
POST /api/upload?kind=progress: the same for an Academic Progress Report, but only its test and transfer courses.

The PDF stays in memory for this one request. It is never written to disk, stored or logged,
and nothing is saved to the database here: that happens when the student confirms.
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import jwt

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ingestion"))
from transcript.errors import TranscriptError  # noqa: E402
from transcript.parse import parse  # noqa: E402
from transcript.progress import elsewhere  # noqa: E402
from transcript.redact import redact  # noqa: E402

MAX_BYTES = 4 * 1024 * 1024  # Vercel refuses requests over 4.5 MB before they get here
SENT = ("issued", "first_term", "program", "transfer_units", "test_units", "attempts", "issues")
ISSUER = os.environ["VITE_SUPABASE_URL"].rstrip("/") + "/auth/v1"
KEYS = jwt.PyJWKClient(f"{ISSUER}/.well-known/jwks.json", timeout=10)


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            if not self._signed_in():
                return self._reply(401, {"error": "signed-out"})
            size = self.headers.get("Content-Length", "")
            if not size.isdigit():
                return self._reply(411, {"error": "not_a_pdf"})
            if int(size) > MAX_BYTES:
                return self._reply(413, {"error": "too_large"})
            pdf = self.rfile.read(int(size))
            if parse_qs(urlsplit(self.path).query).get("kind") == ["progress"]:
                return self._reply(200, {"courses": elsewhere(pdf)})
            record = parse(redact(pdf))
            self._reply(200, {key: record[key] for key in SENT})
        except TranscriptError as error:
            self._reply(422, {"error": error.code})
        except Exception as error:
            # The kind of error only. A message could quote the transcript.
            print("api/upload failed", type(error).__name__, file=sys.stderr)
            self._reply(500, {"error": "server"})

    def _signed_in(self) -> bool:
        scheme, _, token = self.headers.get("Authorization", "").partition(" ")
        if scheme != "Bearer" or not token:
            return False
        try:
            key = KEYS.get_signing_key_from_jwt(token)
            claims = jwt.decode(token, key, algorithms=["ES256", "RS256"], audience="authenticated",
                                issuer=ISSUER, options={"require": ["exp", "sub"]})
            return bool(claims["sub"])
        except jwt.PyJWKClientConnectionError:
            raise  # our problem, not a bad token
        except jwt.PyJWTError:
            return False

    def _reply(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    # For `npm run dev`, which passes /api/upload on to this.
    print("Transcript reader on http://localhost:5174")
    HTTPServer(("localhost", 5174), handler).serve_forever()
