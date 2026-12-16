import asyncio
import hashlib
import json
import logging
import os
import secrets
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from uuid import UUID, uuid4

import httpx
import psycopg
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from . import agent


def db():
    return psycopg.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=5432 if os.getenv("DB_HOST") else 55442,
        user="postgres",
        dbname="postgres",
        password=os.getenv("DB_PASSWORD", "nexus-local"),
        row_factory=dict_row,
        connect_timeout=4,
    )


@asynccontextmanager
async def lifespan(api):
    with db() as c:
        c.execute("CREATE EXTENSION IF NOT EXISTS vector")
        c.execute(Path(__file__).with_name("schema.sql").read_text())
        c.execute(
            "update runs set status='paused',revision=revision+1 where status='running'"
        )
    yield


api = FastAPI(title="Nexus Research", lifespan=lifespan)


@api.get("/health")
def health():
    with db() as c:
        return c.execute(
            "SELECT 'ok' AS status, vector_dims('[1]'::vector) AS dimensions"
        ).fetchone()


class Credentials(BaseModel):
    login: str = Field(pattern=r"^[a-zA-Z0-9_.-]{3,40}$")
    password: str = Field(min_length=10, max_length=128)


def digest_token(request):
    return hashlib.sha256(request.cookies.get("nexus", "").encode()).hexdigest()


def user(request: Request):
    with db() as c:
        session = c.execute(
            "SELECT owner FROM sessions WHERE digest=%s AND expires>now()",
            (digest_token(request),),
        ).fetchone()
        if not session:
            raise HTTPException(401, "Sign in")
        return session["owner"]


@api.post("/auth/{action}")
def auth(action: str, data: Credentials, response: Response):
    login = data.login.lower()
    with db() as c:
        account = c.execute(
            "SELECT * FROM accounts WHERE login=%s", (login,)
        ).fetchone()
        salt = account["salt"] if account else secrets.token_bytes(16)
        hashed = hashlib.scrypt(
            data.password.encode(), salt=salt, n=32768, r=8, p=1, maxmem=67108864
        )
        if action == "register":
            account = c.execute(
                "INSERT INTO accounts(login,salt,password_hash) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING RETURNING id",
                (login, salt, hashed),
            ).fetchone()
            if not account:
                raise HTTPException(409, "Login already taken")
        elif (
            action != "login"
            or not account
            or not secrets.compare_digest(account["password_hash"], hashed)
        ):
            raise HTTPException(401, "Invalid credentials")
        token = secrets.token_urlsafe(32)
        c.execute("DELETE FROM sessions WHERE expires<=now()")
        c.execute(
            "INSERT INTO sessions(digest,owner) VALUES(%s,%s)",
            (hashlib.sha256(token.encode()).hexdigest(), account["id"]),
        )
        response.set_cookie(
            "nexus",
            token,
            max_age=604800,
            httponly=True,
            samesite="strict",
            secure=os.getenv("PUBLIC") == "1",
        )
        return {"login": login}


@api.delete("/session")
def logout(request: Request, response: Response):
    with db() as c:
        c.execute("DELETE FROM sessions WHERE digest=%s", (digest_token(request),))
    response.delete_cookie("nexus")
    return {"ok": True}


pool = ThreadPoolExecutor(max_workers=2)
base = "/api/v1/research"
rate = deque()
lock = Lock()


@api.middleware("http")
async def guard(request, call_next):
    if request.method not in ("GET", "HEAD"):
        if request.headers.get("sec-fetch-site") == "cross-site":
            return JSONResponse({}, 403)
        if int(request.headers.get("content-length", 0)) > 16000:
            return JSONResponse({}, 413)
        with lock:
            now = time.monotonic()
            while rate and rate[0] < now - 60:
                rate.popleft()
            if len(rate) >= 100:
                return JSONResponse({}, 429)
            rate.append(now)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
    return response


def one(uid, rid):
    with db() as c:
        row = c.execute(
            "select * from runs where owner=%s and id=%s", (uid, rid)
        ).fetchone()
        if not row:
            raise HTTPException(404)
        return row


def worker(uid, rid, rev):
    start = time.monotonic()
    state = one(uid, rid)["state"]
    elapsed = state.get("elapsed", 0)

    def save(status):
        state["elapsed"] = elapsed + round((time.monotonic() - start) * 1000)
        with db() as c:
            return c.execute(
                "update runs set state=%s,status=%s where id=%s and owner=%s and revision=%s and status='running'",
                (Jsonb(state), status, rid, uid, rev),
            ).rowcount

    try:
        last = state.get("steps", ["start"])[-1]
        node = {
            "start": "plan",
            "plan": "search",
            "search": "check",
            "write": "review",
            "review": "review",
        }.get(last)
        for update in agent.graph(node or agent.route(state)).stream(
            state, stream_mode="updates"
        ):
            name, delta = next(iter(update.items()))
            state.update(delta or {})
            state.setdefault("steps", []).append(name)
            if not save("running"):
                return
            if state["elapsed"] >= agent.LIMIT[state["mode"]][3] * 1000:
                save("timeout")
                return
        if not state["claims"]:
            save("empty")
            return
        try:
            vectors = agent.embed([x["quote"] for x in state["claims"]])
            with db() as c:
                for claim, v in zip(state["claims"], vectors, strict=True):
                    c.execute(
                        "insert into passages values(%s,%s,%s::vector) on conflict do nothing",
                        (rid, claim["source"], str(v)),
                    )
        except (httpx.HTTPError, ValueError, KeyError, psycopg.Error):
            state.setdefault("warnings", []).append("Semantic index unavailable")
        save("done")
    except Exception as e:  # noqa: BLE001 - isolate failures at the background job boundary
        logging.getLogger(__name__).error(
            "Research %s failed (%s)", rid, type(e).__name__
        )
        save("failed")


@api.get("/api/v1/analytics")
def analytics(uid: int = Depends(user)):
    with db() as c:
        return c.execute(
            """select login,count(r.id) as total,count(*) filter(where status='done') as completed,
        coalesce(sum((state->>'tokens')::int),0) tokens,coalesce(sum(jsonb_array_length(state->'sources')),0) sources
        from accounts a left join runs r on r.owner=a.id where a.id=%s group by login""",
            (uid,),
        ).fetchone()


@api.delete("/account")
def remove(uid: int = Depends(user)):
    with db() as c:
        c.execute("delete from accounts where id=%s", (uid,))
    return {"ok": True}


@api.post(base, status_code=202)
def create(q: agent.Input, uid: int = Depends(user)):
    rid = uuid4()
    with db() as c:
        c.execute("select pg_advisory_xact_lock(%s)", (uid,))
        if c.execute(
            "select 1 from runs where owner=%s and status='running'", (uid,)
        ).fetchone():
            raise HTTPException(409, "Research in progress")
        c.execute(
            "insert into runs(id,owner,state,status) values(%s,%s,%s,'running')",
            (rid, uid, Jsonb(q.model_dump())),
        )
    pool.submit(worker, uid, rid, 0)
    return {"id": rid}


@api.get(base)
def history(uid: int = Depends(user)):
    with db() as c:
        return c.execute(
            "select id,created,status,favorite,state from runs where owner=%s order by created desc",
            (uid,),
        ).fetchall()


@api.get(base + "/{rid}")
def detail(rid: UUID, uid: int = Depends(user)):
    return one(uid, rid)


@api.get(base + "/{rid}/events")
def events(rid: UUID, uid: int = Depends(user)):
    one(uid, rid)

    async def stream():
        while True:
            try:
                row = await asyncio.to_thread(one, uid, rid)
            except HTTPException:
                return
            yield "data: " + json.dumps(row, default=str) + "\n\n"
            if row["status"] != "running":
                return
            await asyncio.sleep(0.7)

    return StreamingResponse(stream(), media_type="text/event-stream")


@api.post(base + "/{rid}/cancel")
def cancel(rid: UUID, uid: int = Depends(user)):
    with db() as c:
        c.execute(
            "update runs set status='paused',revision=revision+1 where owner=%s and id=%s and status='running'",
            (uid, rid),
        )
    return one(uid, rid)


@api.post(base + "/{rid}/resume")
def resume(rid: UUID, uid: int = Depends(user)):
    with db() as c:
        c.execute("select pg_advisory_xact_lock(%s)", (uid,))
        if c.execute(
            "select 1 from runs where owner=%s and status='running'", (uid,)
        ).fetchone():
            raise HTTPException(409)
        row = c.execute(
            "update runs set status='running',revision=revision+1 where owner=%s and id=%s and status in ('paused','failed') returning revision",
            (uid, rid),
        ).fetchone()
        if not row:
            raise HTTPException(409)
    pool.submit(worker, uid, rid, row["revision"])
    return {"id": rid}


@api.delete(base + "/{rid}")
def delete(rid: UUID, uid: int = Depends(user)):
    with db() as c:
        c.execute("delete from runs where owner=%s and id=%s", (uid, rid))
    return {"ok": True}


@api.post(base + "/{rid}/favorite")
def favorite(rid: UUID, uid: int = Depends(user)):
    with db() as c:
        c.execute(
            "update runs set favorite=not favorite where owner=%s and id=%s", (uid, rid)
        )
    return one(uid, rid)


@api.get(base + "/{rid}/sources")
def sources(rid: UUID, uid: int = Depends(user)):
    return one(uid, rid)["state"].get("sources", [])


@api.get(base + "/{rid}/report")
def report(rid: UUID, uid: int = Depends(user)):
    return one(uid, rid)["state"]


@api.get(base + "/{rid}/export")
def export(rid: UUID, uid: int = Depends(user)):
    s = report(rid, uid)
    text = "# " + s["topic"] + "\n\n" + s.get("summary", "")
    for x in s.get("claims", []):
        src = s["sources"][x["source"] - 1]
        text += f"\n\n> {x['quote']}\n\n[{x['source']}] {src['url']}"
    return Response(text, media_type="text/markdown")


class Question(BaseModel):
    question: str = Field(min_length=2, max_length=500)
    memory: bool = False


@api.post(base + "/{rid}/chat")
def chat(rid: UUID, q: Question, uid: int = Depends(user)):
    row = one(uid, rid)
    vector = agent.embed([q.question])[0]
    with db() as c:
        hits = c.execute(
            """select state->'sources'->(source-1) as passage from passages join runs on runs.id=run
        where owner=%s and (run=%s or %s) order by embedding <=> %s::vector limit 3""",
            (uid, rid, q.memory, str(vector)),
        ).fetchall()
    state = {
        "topic": q.question,
        "lang": row["state"]["lang"],
        "sources": [x["passage"] for x in hits],
    }
    state.update(agent.check(state))
    state.update(agent.write(state))
    state.update(agent.review(state))
    return state


api.mount(
    "/nexus-research-agent",
    StaticFiles(directory=Path(__file__).resolve().parents[1] / "docs", html=True),
    name="assets",
)
api.mount(
    "/",
    StaticFiles(directory=Path(__file__).resolve().parents[1] / "docs", html=True),
    name="ui",
)
