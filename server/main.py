"""든든한끼 기록 서버 (FastAPI + SQLite).

기록(records): 누군지는 받지 않는다. 동, 요일, 끼니, 종류, 대신 찾음 여부만 저장한다.
이웃 식단(posts): 사용자가 '이웃에게 공유하기'를 켠 끼니만 받는다.
  닉네임, 끼니, 식단, 한마디, 줄인 사진, 100m 단위로 뭉갠 위치만 저장한다. 정확한 위치는 받지 않는다.
실행: .venv\\Scripts\\python -m uvicorn main:app --port 8000   (server 폴더에서)
"""
import json
import math
import os
import secrets
import sqlite3
import time
from collections import defaultdict
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

HERE = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(HERE, "records.db")

KINDS = [
    "찾아봄", "혼자 삶", "나가기 어려움", "수급", "차상위", "여기 필요해요",
    "못 먹었어요", "너무 멀어요", "신청함", "기다리는 중", "안 됐어요",
]
DONGS = {
    "1150051000", "1150052000", "1150053000", "1150053500", "1150054000",
    "1150055000", "1150056000", "1150057000", "1150059000", "1150059100",
    "1150059300", "1150060300", "1150060400", "1150060500", "1150061100",
    "1150061500", "1150062000", "1150063000", "1150064000", "1150064100",
}

with open(os.path.join(HERE, "sample_records.json"), encoding="utf-8") as f:
    SAMPLE = json.load(f)


def db():
    con = sqlite3.connect(DB)
    con.execute(
        """CREATE TABLE IF NOT EXISTS records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            dong TEXT NOT NULL,
            day INTEGER NOT NULL,
            meal INTEGER,
            kind TEXT NOT NULL,
            proxy INTEGER NOT NULL DEFAULT 0
        )"""
    )
    con.execute(
        """CREATE TABLE IF NOT EXISTS posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nick TEXT NOT NULL,
            meal INTEGER NOT NULL,
            menu TEXT NOT NULL,
            comment TEXT NOT NULL,
            photo TEXT,
            gx INTEGER NOT NULL,
            gy INTEGER NOT NULL,
            created INTEGER NOT NULL,
            token TEXT NOT NULL,
            reports INTEGER NOT NULL DEFAULT 0
        )"""
    )
    return con


app = FastAPI(title="든든한끼 기록")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class Record(BaseModel):
    model_config = {"extra": "forbid"}  # 정해진 칸 말고는 받지 않는다

    dong: str
    day: int = Field(ge=0, le=6)  # 월0 ~ 일6
    meal: Optional[int] = Field(default=None, ge=0, le=2)  # 아침0 점심1 저녁2
    kind: str
    proxy: bool = False


@app.post("/api/records")
def add_record(r: Record):
    if r.dong not in DONGS:
        raise HTTPException(400, "강서구 동 코드가 아니에요")
    if r.kind not in KINDS:
        raise HTTPException(400, "모르는 기록 종류예요")
    with db() as con:
        con.execute(
            "INSERT INTO records (dong, day, meal, kind, proxy) VALUES (?,?,?,?,?)",
            (r.dong, r.day, r.meal, r.kind, int(r.proxy)),
        )
    return {"ok": True}


@app.get("/api/stats")
def stats():
    """종류 → 동 → 건수. 실제 기록과 예시 기록을 따로 준다."""
    real = defaultdict(lambda: defaultdict(int))
    proxy = defaultdict(int)
    with db() as con:
        for dong, kind, is_proxy, n in con.execute(
            "SELECT dong, kind, proxy, COUNT(*) FROM records GROUP BY dong, kind, proxy"
        ):
            real[kind][dong] += n
            if is_proxy:
                proxy[kind] += n
    sample = defaultdict(lambda: defaultdict(int))
    for s in SAMPLE:
        sample[s["kind"]][s["dong"]] += 1
    return {
        "real": real,
        "real_proxy_total": proxy,
        "sample": sample,
        "sample_kinds": sorted(sample.keys()),
    }


@app.get("/api/health")
def health():
    return {"ok": True}


# ---------- 이웃 식단 ----------
GRID = 100  # 위치는 100m 칸으로 뭉갠다
RADIUS = 1000  # 반경 1km
KEEP_SEC = 3 * 86400  # 사흘 지난 글은 안 보여준다
HIDE_AT = 3  # 신고 3번이면 숨김


class Post(BaseModel):
    model_config = {"extra": "forbid"}

    nick: str = Field(min_length=1, max_length=10)
    meal: int = Field(ge=0, le=2)
    menu: str = Field(default="", max_length=60)
    comment: str = Field(default="", max_length=200)
    photo: Optional[str] = Field(default=None, max_length=400_000)
    x: float = Field(ge=-20000, le=20000)  # 지도 좌표(m). 받자마자 100m 칸으로 뭉갠다
    y: float = Field(ge=-20000, le=20000)


def grid(v):
    return int(round(v / GRID) * GRID)


@app.post("/api/posts")
def add_post(p: Post):
    if p.photo and not p.photo.startswith("data:image/jpeg;base64,"):
        raise HTTPException(400, "사진 형식이 아니에요")
    if not p.menu.strip() and not p.comment.strip() and not p.photo:
        raise HTTPException(400, "올릴 내용이 없어요")
    token = secrets.token_urlsafe(16)
    with db() as con:
        cur = con.execute(
            "INSERT INTO posts (nick, meal, menu, comment, photo, gx, gy, created, token) VALUES (?,?,?,?,?,?,?,?,?)",
            (p.nick.strip(), p.meal, p.menu.strip(), p.comment.strip(), p.photo, grid(p.x), grid(p.y), int(time.time()), token),
        )
    return {"id": cur.lastrowid, "token": token}


@app.get("/api/posts")
def list_posts(x: float, y: float):
    gx0, gy0 = grid(x), grid(y)
    since = int(time.time()) - KEEP_SEC
    out = []
    with db() as con:
        for row in con.execute(
            "SELECT id, nick, meal, menu, comment, photo, gx, gy, created FROM posts WHERE created >= ? AND reports < ?",
            (since, HIDE_AT),
        ):
            pid, nick, meal, menu, comment, photo, gx, gy, created = row
            d = math.hypot(gx - gx0, gy - gy0)
            if d <= RADIUS:
                out.append({"id": pid, "nick": nick, "meal": meal, "menu": menu, "comment": comment,
                            "photo": photo, "gx": gx, "gy": gy, "created": created})
    return out


class Token(BaseModel):
    model_config = {"extra": "forbid"}
    token: str


@app.post("/api/posts/{pid}/delete")
def delete_post(pid: int, t: Token):
    with db() as con:
        cur = con.execute("DELETE FROM posts WHERE id = ? AND token = ?", (pid, t.token))
    if cur.rowcount == 0:
        raise HTTPException(404, "지울 글이 없어요")
    return {"ok": True}


@app.post("/api/posts/{pid}/report")
def report_post(pid: int):
    with db() as con:
        con.execute("UPDATE posts SET reports = reports + 1 WHERE id = ?", (pid,))
    return {"ok": True}
