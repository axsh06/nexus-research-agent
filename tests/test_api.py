from app.main import api
from fastapi.testclient import TestClient


def test_health():
    with TestClient(api) as c:
        assert c.get("/health").json()["status"] == "ok"
