import secrets
import time

import pytest
from fastapi.testclient import TestClient

from app import agent
from app.main import api, base


def register(c):
    creds = {"login": secrets.token_hex(6), "password": secrets.token_hex(10)}
    assert c.post("/auth/register", json=creds).status_code == 200
    return creds


@pytest.fixture
def mock(monkeypatch):
    def lookup(tool, q):
        return [
            {
                "url": "https://example.org/" + tool,
                "title": q,
                "body": "A controlled evidence passage about solar energy used in this test.",
                "kind": tool,
            }
        ]

    monkeypatch.setattr(agent, "lookup", lookup)
    monkeypatch.setattr(agent, "embed", lambda texts: [[1.0, 0.0] for _ in texts])
    monkeypatch.setattr(
        agent,
        "llm",
        lambda p, s: (
            {
                "findings": [
                    {"text": "Solar energy", "source": 1},
                    {"text": "Invalid", "source": 99},
                ],
                "tools": [{"tool": "en", "query": "Solar energy"}],
                "supported": [True],
            },
            10,
        ),
    )


@pytest.mark.parametrize("mode", agent.LIMIT)
def test_workflow(mode, mock):
    s = agent.graph().invoke(agent.Input(topic="Energy", mode=mode).model_dump())
    count, cap, retries, _ = agent.LIMIT[mode]
    assert len(s["calls"]) <= count and len(s["sources"]) <= cap
    assert len({x["url"] for x in s["sources"]}) == len(s["sources"])
    assert s["rounds"] <= retries + 1
    assert s["summary"] == "Solar energy [1]"
    assert s["tokens"] == 30


def test_unavailable(monkeypatch, mock):
    monkeypatch.setattr(agent, "lookup", lambda *_: [])
    s = agent.graph().invoke(agent.Input(topic="Missing", mode="deep").model_dump())
    assert s["summary"] == "" and s["warnings"] and len(s["calls"]) <= 15


def test_quote_rejection():
    with pytest.raises(ValueError):
        agent.review(
            {
                "sources": [{"body": "truth"}],
                "claims": [{"source": 1, "quote": "unrelated"}],
            }
        )


def test_isolation_and_chat(mock):
    with TestClient(api) as c:
        assert c.get(base).status_code == 401
        creds = register(c)
        assert c.post(base, json={"topic": "a", "mode": "unknown"}).status_code == 422
        rid = c.post(base, json={"topic": "Energy", "mode": "quick"}).json()["id"]
        path = base + "/" + rid
        assert '"done"' in c.get(path + "/events").text
        assert "Solar energy" in c.get(path + "/export").text
        assert c.post(path + "/favorite").json()["favorite"]
        assert c.post(path + "/chat", json={"question": "Solar?"}).json()["claims"]
        c.delete("/session")
        register(c)
        assert c.get(path).status_code == 404 and c.get(base).json() == []
        c.delete(path)
        c.delete("/account")
        assert c.post("/auth/login", json=creds).is_success
        assert c.get(path).is_success
        c.delete("/account")


def test_pause_resume(mock, monkeypatch):
    old = agent.lookup

    def slow(*args):
        time.sleep(0.15)
        return old(*args)

    monkeypatch.setattr(agent, "lookup", slow)
    with TestClient(api) as c:
        register(c)
        path = (
            base
            + "/"
            + c.post(base, json={"topic": "Energy", "mode": "quick"}).json()["id"]
        )
        assert c.post(path + "/cancel").json()["status"] == "paused"
        assert c.post(path + "/resume").is_success
        assert '"done"' in c.get(path + "/events").text
        c.delete("/account")


def test_unsupported_number_is_removed(mock):
    result = agent.review(
        {
            "draft": [
                {
                    "quote": "No numerical data",
                    "source": 1,
                    "text": "Growth of 73 percent",
                }
            ],
            "claims": [],
        }
    )
    assert result["summary"] == "" and result["warnings"]
