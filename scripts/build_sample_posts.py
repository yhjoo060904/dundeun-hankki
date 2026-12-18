"""이웃 식단 예시 글 만들기 (가상 데이터).

개발을 강서구 밖에서 하고 있어서 실제 글이 없다. 강서구 20개 동 둘레에 예시 글을 흩어 놓는다.
화면에는 반드시 '예시'로 표시한다. 사진 대신 그림(색 조합)만 넣는다. 배포 전에 지운다.
실행: py -I scripts/build_sample_posts.py
"""
import json
import os
import random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
app = json.load(open(os.path.join(ROOT, "web", "src", "data", "app.json"), encoding="utf-8"))
rnd = random.Random(20261219)

NICKS = ["봄날", "느티나무", "해바라기", "까치", "들국화", "산책길", "보리차", "솔바람", "동백", "은행잎",
         "호박꽃", "참새", "연두", "목련", "강바람", "단풍", "민들레", "소나무"]
MEALS = {
    0: [("누룽지, 김치, 계란말이", "아침은 가볍게 먹었어요"), ("죽, 장조림", "속이 편했어요"),
        ("토스트, 우유", ""), ("밥, 된장국, 김", "따뜻하게 먹었어요"), ("고구마, 두유", "")],
    1: [("잡곡밥, 미역국, 시금치나물, 생선구이", "복지관 점심 맛있었어요"), ("비빔밥, 콩나물국", "나물이 많았어요"),
        ("카레라이스, 깍두기", "오랜만에 카레"), ("밥, 소고기무국, 멸치볶음", "국이 따뜻해서 좋았어요"),
        ("수제비", "비 와서 수제비 먹었어요"), ("밥, 제육볶음, 상추", "")],
    2: [("밥, 김치찌개, 두부부침", "이웃이 반찬 나눠줬어요"), ("국수", "간단하게 먹었어요"),
        ("밥, 북엇국, 오이무침", ""), ("떡국", "든든했어요"), ("밥, 된장찌개, 호박전", "호박전 부쳤어요")],
}
PALETTE = ["#F2C14E", "#E76F51", "#8AB17D", "#F4A261", "#B5651D", "#E9C46A", "#6A994E", "#C1121F", "#F1FAEE"]

posts = []
n = 0
for d in app["dongs"]:
    cx, cy = d["xy"]
    for _ in range(rnd.randint(2, 3)):
        n += 1
        meal = rnd.choice([0, 1, 1, 2])
        menu, comment = rnd.choice(MEALS[meal])
        # 동 중심에서 0~700m 안쪽 아무 데나, 100m 칸으로 뭉갠 위치
        r, a = rnd.uniform(0, 700), rnd.uniform(0, 6.283)
        import math
        gx = int(round((cx + r * math.cos(a)) / 100) * 100)
        gy = int(round((cy + r * math.sin(a)) / 100) * 100)
        posts.append({
            "id": f"s{n}", "sample": True, "nick": rnd.choice(NICKS), "meal": meal,
            "menu": menu, "comment": comment,
            "dish": rnd.sample(PALETTE, 3) if rnd.random() < 0.75 else None,
            "gx": gx, "gy": gy, "ago": rnd.choice([0, 0, 1, 2]),
        })

out = os.path.join(ROOT, "web", "src", "data", "sample_posts.json")
json.dump(posts, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
print(f"예시 글 {len(posts)}개 → {out}")
