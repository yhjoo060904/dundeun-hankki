"""든든한끼 앱 데이터 만들기.

data/source 의 원본만 읽어서 web/src/data/app.json 과 server/sample_records.json 을 만든다.
값을 새로 지어내지 않는다. 계산하는 것은 좌표 변환(미터)과 검증용 거리뿐이다.

실행: py -I scripts/build_data.py
"""
import csv
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "source")
OUT_WEB = os.path.join(ROOT, "web", "src", "data", "app.json")
OUT_SAMPLE = os.path.join(ROOT, "server", "sample_records.json")

# 강서구 가운데쯤을 원점으로 하는 평면(미터). 화면 SVG 좌표로 그대로 쓴다.
LAT0, LON0 = 37.5509, 126.8380
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 110940.0


def proj(lon, lat):
    return [round((lon - LON0) * KX, 1), round(-(lat - LAT0) * KY, 1)]


def haversine(lat1, lon1, lat2, lon2):
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def point_in_ring(x, y, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def rings_of(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"][0]]
    return [poly[0] for poly in geom["coordinates"]]


def load(name):
    p = os.path.join(SRC, name)
    if name.endswith(".csv"):
        with open(p, encoding="utf-8-sig") as f:
            return list(csv.DictReader(f))
    with open(p, encoding="utf-8") as f:
        return json.load(f)


checks = []


def check(label, expect, actual):
    ok = expect == actual
    checks.append((label, expect, actual, ok))


# ---------- 동 경계 + 동 통계 ----------
geo = load("3_dong_boundary.geojson")
pop_rows = {r["dong_code"]: r for r in load("B_dong_population.csv")}
doc_rows = {r["dong_name"]: r for r in load("dong_stats_2025.csv")}  # 준비서 4장 확인값

dongs = []
for f in geo["features"]:
    code, name = f["properties"]["code"], f["properties"]["name"]
    p = pop_rows[code]
    assert p["dong_name"] == name, (code, name, p["dong_name"])
    rings = [[proj(lon, lat) for lon, lat in ring] for ring in rings_of(f["geometry"])]
    lat, lon = float(p["center_lat"]), float(p["center_lon"])
    dongs.append({
        "code": code,
        "name": name,
        "lat": lat,
        "lon": lon,
        "xy": proj(lon, lat),
        "rings": rings,
        "pop": int(p["population"]),
        "age65": int(p["age_65_plus"]),
        "recipients": int(p["recipients"]),
        "wide": name in ("공항동", "방화2동", "가양1동"),  # 준비서: 면적이 넓어 중심점 거리 주의
    })

check("강서구 동 수", 20, len(dongs))
check("동 이름 맞추기(통계표↔경계)", 20, sum(1 for d in dongs if d["name"] in doc_rows))
check("동별 인구 합 = 구 소계", 554644, sum(d["pop"] for d in dongs))
check("동별 65세 이상 합", 117811, sum(d["age65"] for d in dongs))
check("동별 수급자 합 + 기타 464", 35923, sum(d["recipients"] for d in dongs) + 464)
check("통계값이 준비서 4장과 같음", True, all(
    int(doc_rows[d["name"]]["pop"]) == d["pop"] and int(doc_rows[d["name"]]["age65"]) == d["age65"]
    and int(doc_rows[d["name"]]["recipients"]) == d["recipients"] for d in dongs))


def dong_at(x, y):
    for d in dongs:
        if any(point_in_ring(x, y, r) for r in d["rings"]):
            return d["code"]
    return None


# ---------- 급식소 16곳 (표준데이터 원본 그대로) ----------
# 출처: 강서구청 누리집 > 어르신복지 > 저소득 어르신 급식지원사업 (gangseo.seoul.kr/welfare/wel030405)
# 식사배달: 65세 이상 거동불편 어르신, 1식 4,500원 주7회 · 담당 어르신복지과 02-2600-6382
DELIVERY_NAMES = {
    "등촌1종합사회복지관", "등촌4종합사회복지관", "등촌7종합사회복지관", "등촌9종합사회복지관",
    "가양4종합사회복지관", "가양5종합사회복지관", "가양7종합사회복지관",
    "방화2종합사회복지관", "방화6종합사회복지관", "방화11종합사회복지관", "강서구립봉제산어르신복지센터",
}
DELIVERY_OFFICE = {"name": "강서구청 어르신복지과", "phone": "02-2600-6382",
                   "source": "강서구청 누리집 저소득 어르신 급식지원사업"}
# 표준데이터와 강서구청 수행기관 표의 번호가 다른 곳: 구청 표를 따른다
PHONE_FIX = {"등촌9종합사회복지관": "02-2658-3320"}  # 표준데이터 02-2658-3330
supports = load("1_supports.json")
sites = []
for s in supports:
    if s["kind"] != "경로식당":
        continue
    xy = proj(s["lon"], s["lat"])
    sites.append({
        "id": s["id"],
        "name": s["name"],
        "addr": s["addr"],
        "lat": s["lat"],
        "lon": s["lon"],
        "xy": xy,
        "phone": PHONE_FIX.get(s["name"], s["phone"]),
        "days": s["days"],
        "meals": s["meals"],
        "open": s["open"],
        "close": s["close"],
        "target": s["target_text"],
        "min_age": s["min_age"],
        "apply_at": s["apply_at"],
        "dong": dong_at(*xy),
        "source": s["source"],
        # 강서구청 '저소득 어르신 급식지원사업' 수행기관 표에서 식사배달을 하는 곳
        "delivery": s["name"] in DELIVERY_NAMES,
    })

check("급식소 수", 16, len(sites))
check("식사배달 기관 이름이 모두 급식소 목록에 있음", 11, sum(1 for s in sites if s["delivery"]))
check("급식소 16곳 모두 강서구 경계 안", 16, sum(1 for s in sites if s["dong"]))
check("급식소 동 판정이 원본과 같음", True, all(
    s["dong"] == next(x["dong"] for x in supports if x["id"] == s["id"]) for s in sites))
check("화요일 점심 여는 곳", 16, sum(1 for s in sites if 1 in s["days"] and 1 in s["meals"]))
check("일요일 점심 여는 곳", 0, sum(1 for s in sites if 6 in s["days"] and 1 in s["meals"]))
check("좌표 범위(위도 37.52~37.60, 경도 126.76~126.89)", True,
      all(37.52 <= s["lat"] <= 37.60 and 126.76 <= s["lon"] <= 126.89 for s in sites))

near_ok = True
for d in dongs:
    near = min(haversine(d["lat"], d["lon"], s["lat"], s["lon"]) for s in sites)
    if abs(near - int(doc_rows[d["name"]]["doc_nearest_m"])) > 15:
        near_ok = False
        print("  거리 불일치", d["name"], round(near), doc_rows[d["name"]]["doc_nearest_m"])
    inside = sum(1 for s in sites if s["dong"] == d["code"])
    if inside != int(doc_rows[d["name"]]["doc_sites_in_dong"]):
        near_ok = False
        print("  동 안 급식소 수 불일치", d["name"], inside)
check("중심점→가장 가까운 급식소 거리·동 안 급식소 수 = 준비서 4장(±15m)", True, near_ok)

# ---------- 푸드마켓·그냥드림 (A_support_resources: 구청 안내 대조, 주소 지오코딩 좌표) ----------
a_rows = {r["id"]: r for r in load("A_support_resources.csv")}
manual = {s["id"]: s for s in supports if s["kind"] != "경로식당"}  # 준비서 3장 손입력값


def market(aid, mid, short):
    a, m = a_rows[aid], manual[mid]
    xy = proj(float(a["lon"]), float(a["lat"]))
    return {
        "id": aid,
        "name": m["name"],
        "short": short,
        "addr": m["addr"],
        "lat": float(a["lat"]),
        "lon": float(a["lon"]),
        "xy": xy,
        "phone": a["phone"] or None,
        "days": m["days"],
        "open": m["open"],
        "close": m["close"],
        "break": m.get("break"),
        "apply_at": a["apply_at"],
        "assigned": json.loads(a["assigned_dongs"]) if a["assigned_dongs"] else [],
        "note": a["note"].split(" / ")[0],
        "coord_note": "주소로 찾은 위치",
        "source": m["source"],
        "dong": dong_at(*xy),
    }


markets = [
    market("market_deungchon", 17, "등촌점"),
    market("market_gonghang", 18, "공항점"),
]
check("푸드마켓 주소가 준비서와 같음", True,
      markets[0]["addr"].endswith("강서로62길 19") and markets[1]["addr"].endswith("공항대로2가길 5"))
check("푸드마켓 좌표가 강서구 안", 2, sum(1 for m in markets if m["dong"]))

jd_a, jd1, jd2 = a_rows["justdream_deungchon"], manual[19], manual[20]
justdream = [
    {
        "id": "justdream_deungchon",
        "name": jd1["name"],
        "addr": jd1["addr"],
        "lat": float(jd_a["lat"]), "lon": float(jd_a["lon"]),
        "phone": jd_a["phone"] or None,
        "days": jd1["days"], "open": jd1["open"], "close": jd1["close"],
        "note": jd1["target_text"],
        "source": jd1["source"],
    },
    {
        "id": "justdream_dungji",
        "name": jd2["name"],
        "addr": None,  # 준비서: 미확인
        "lat": None, "lon": None, "phone": None,
        "days": jd2["days"], "open": jd2["open"], "close": jd2["close"],
        "note": jd2["target_text"],
        "source": jd2["source"],
    },
]

# ---------- 서울 25개 구 (첫 화면 지도) ----------
gu_geo = load("seoul_gu_2013_kostat.json")
gus = []
for f in gu_geo["features"]:
    rings = [[proj(lon, lat) for lon, lat in ring] for ring in rings_of(f["geometry"])]
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    gus.append({"name": f["properties"]["name"], "rings": rings,
                "label": [round((min(xs) + max(xs)) / 2), round((min(ys) + max(ys)) / 2)]})
check("서울 구 수", 25, len(gus))

# ---------- 예시 기록 (6_sample_logs: 가상 기기 400대, 화면에 '예시 데이터' 표시) ----------
logs = load("6_sample_logs.json")
KIND_MAP = {
    ("조회", None): "찾아봄",
    ("버튼 누름", "필요 남기기"): "여기 필요해요",
    ("끼니 체크", "못 먹음"): "못 먹었어요",
}
sample = []
for l in logs:
    k = KIND_MAP.get((l["kind"], l["result"]))
    if k:
        sample.append({"dong": l["dong"], "day": l["day"], "meal": l["meal"], "kind": k})

# ---------- 저장 ----------
app = {
    "meta": {
        "proj": {"lat0": LAT0, "lon0": LON0, "kx": KX, "ky": KY},
        "attribution": "행정동 경계: 통계청 SGIS, 가공 vuski/admdongkor · 구 경계: 통계청(2013), southkorea/seoul-maps",
        "sources": [
            "급식소: 전국무료급식소표준데이터 2026-02-06",
            "인구: 서울시 등록인구 2026년 3분기 · 수급자: 서울시 국민기초생활보장 수급자 2025년",
            "푸드마켓·그냥드림: 서울시·강서구 안내(일부 확인), 좌표는 주소로 찾은 위치",
        ],
    },
    "dongs": dongs,
    "sites": sites,
    "markets": markets,
    "justdream": [j for j in justdream if j["addr"]],  # 주소 확인 못 한 곳은 화면에 안 냄
    "delivery_office": DELIVERY_OFFICE,
    "gus": gus,
}
os.makedirs(os.path.dirname(OUT_WEB), exist_ok=True)
with open(OUT_WEB, "w", encoding="utf-8") as f:
    json.dump(app, f, ensure_ascii=False, separators=(",", ":"))
with open(OUT_SAMPLE, "w", encoding="utf-8") as f:
    json.dump(sample, f, ensure_ascii=False)

print("검증")
for label, expect, actual, ok in checks:
    print(f"  {'OK ' if ok else 'FAIL'} {label}: 기대 {expect} / 실제 {actual}")
print(f"예시 기록 {len(sample)}건 → {OUT_SAMPLE}")
print(f"앱 데이터 → {OUT_WEB} ({os.path.getsize(OUT_WEB)//1024}KB)")
if not all(c[3] for c in checks):
    sys.exit(1)
