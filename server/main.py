"""든든한끼 기록 서버 (FastAPI + SQLite).

누군지는 받지 않는다. 동, 요일, 끼니, 종류, 대신 찾음 여부만 저장한다.
실행: .venv\\Scripts\\python -m uvicorn main:app --port 8000   (server 폴더에서)
"""
import json
import os
import sqlite3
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
