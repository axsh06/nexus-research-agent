import hashlib, os, secrets
from contextlib import asynccontextmanager
from pathlib import Path
import psycopg
from psycopg.rows import dict_row
from fastapi import FastAPI, Depends, Request, Response, HTTPException
from pydantic import BaseModel, Field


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
