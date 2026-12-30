import json
import os
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec

os.environ.setdefault("VITE_SUPABASE_URL", "http://localhost:1")
import fake_transcript as fake
import upload
from test_compare import progress_report

KEY = ec.generate_private_key(ec.SECP256R1())


@pytest.fixture
def url(monkeypatch):
    monkeypatch.setattr(upload.KEYS, "get_signing_key_from_jwt", lambda _: SimpleNamespace(key=KEY.public_key()))
    monkeypatch.setattr(jwt, "decode", _decode_with_plain_key(jwt.decode))
    server = HTTPServer(("localhost", 0), upload.handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://localhost:{server.server_port}/api/upload"
    server.shutdown()


def _decode_with_plain_key(real):
    return lambda token, key, **options: real(token, key.key, **options)


def token(key=KEY, **changes):
    claims = {"sub": "someone", "aud": "authenticated", "iss": upload.ISSUER, "exp": time.time() + 60, **changes}
    return jwt.encode(claims, key, algorithm="ES256")


def post(url, body, auth):
    headers = {"Authorization": auth} if auth else {}
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=headers, method="POST")) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_reads_a_transcript_and_sends_nothing_private(url, capfd):
    status, body = post(url, fake.build(), f"Bearer {token()}")
    assert status == 200
    assert set(body) == set(upload.SENT)
    assert len(body["attempts"]) == 6 and body["transfer_units"] == 9.0
    assert not any(p in json.dumps(body) for p in fake.PRIVATE)
    assert capfd.readouterr() == ("", "")


@pytest.mark.parametrize("auth", [
    None, "Bearer", "Bearer nonsense",
    lambda: f"Bearer {token(ec.generate_private_key(ec.SECP256R1()))}",
    lambda: f"Bearer {token(exp=time.time() - 60)}",
    lambda: f"Bearer {token(aud='anon')}",
    lambda: f"Bearer {token(iss='https://elsewhere.example')}"])
def test_turns_away_anyone_not_signed_in(url, auth):
    assert post(url, fake.build(), auth() if callable(auth) else auth) == (401, {"error": "signed-out"})


def test_says_why_a_file_cannot_be_read(url):
    assert post(url, b"hello", f"Bearer {token()}") == (422, {"error": "not_a_pdf"})


def test_reads_only_test_and_transfer_courses_from_a_progress_report(url, capfd):
    status, body = post(f"{url}?kind=progress", progress_report(), f"Bearer {token()}")
    assert status == 200 and [c["code"] for c in body["courses"]] == ["CHEM 121", "BISC 1XX", "BISC 1XX (2)"]
    assert not any(p in json.dumps(body) for p in fake.PRIVATE)
    assert post(f"{url}?kind=progress", fake.build(), f"Bearer {token()}") == (422, {"error": "not_recognized"})
    assert post(f"{url}?kind=progress", progress_report(), None)[0] == 401
    assert capfd.readouterr() == ("", "")


def test_refuses_a_large_file(url, monkeypatch):
    monkeypatch.setattr(upload, "MAX_BYTES", 10)
    assert post(url, b"x" * 11, f"Bearer {token()}") == (413, {"error": "too_large"})


def test_an_unexpected_error_logs_its_kind_only(url, monkeypatch, capfd):
    def boom(_):
        raise ValueError("Tamsin got a D")
    monkeypatch.setattr(upload, "redact", boom)
    assert post(url, b"x", f"Bearer {token()}") == (500, {"error": "server"})
    assert capfd.readouterr().err.strip() == "api/upload failed ValueError"
