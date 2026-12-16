from fastapi.testclient import TestClient

from app.main import api


def test_health():
    with TestClient(api) as c:
        assert c.get("/health").json()["status"] == "ok"
