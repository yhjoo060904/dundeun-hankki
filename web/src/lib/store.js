import { currentMeal, todayIdx, weekStartKey } from './rules'

const KEY = 'dundun.v1'

/** 답은 이 폰(로컬스토리지)에만 저장. 대신 찾은 결과는 저장하지 않는다 */
export function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY))
    if (!s || !s.answers || !s.dong) return null
    const wk = weekStartKey()
    if (!s.week || s.week.key !== wk) s.week = { key: wk, marks: {}, needs: {} } // 월요일이면 새로 시작
    return s
  } catch {
    return null
  }
}
export function save(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* 저장 못 해도 앱은 계속 */
  }
}
export function clearSaved() {
  localStorage.removeItem(KEY)
}
export function emptyWeek() {
  return { key: weekStartKey(), marks: {}, needs: {} }
}

// ---------- 서버 기록: 동, 요일, 끼니, 종류만 보낸다 ----------
export function sendRecord(dong, kind, { proxy = false, day, meal } = {}) {
  const body = {
    dong,
    day: day ?? todayIdx(),
    meal: meal === undefined ? currentMeal() : meal,
    kind,
    proxy,
  }
  fetch('/api/records', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => {})
}
