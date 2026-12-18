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
// 서버가 없으면(HTML 파일 하나로 열었을 때) 이 브라우저 안에 같은 모양으로 쌓는다
const LOCAL_LOG = 'dundun.records'

function saveLocal(body) {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_LOG) || '[]')
    list.push(body)
    localStorage.setItem(LOCAL_LOG, JSON.stringify(list))
  } catch {
    /* 무시 */
  }
}

export function sendRecord(dong, kind, { proxy = false, day, meal } = {}) {
  const body = {
    dong,
    day: day ?? todayIdx(),
    meal: meal === undefined ? currentMeal() : meal,
    kind,
    proxy,
  }
  if (location.protocol === 'file:') {
    saveLocal(body)
    return
  }
  fetch('/api/records', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
    .then((r) => {
      if (!r.ok) throw new Error()
    })
    .catch(() => saveLocal(body))
}

/** 서버가 있으면 서버 집계, 없으면 이 브라우저 기록 + 예시 기록으로 같은 모양을 만든다 */
export async function fetchStats() {
  if (location.protocol !== 'file:') {
    try {
      const r = await fetch('/api/stats')
      if (r.ok) return { ...(await r.json()), source: 'server' }
    } catch {
      /* 아래로 */
    }
  }
  const { default: SAMPLE } = await import('../../../server/sample_records.json')
  const real = {}
  const sample = {}
  const add = (m, rec) => {
    m[rec.kind] = m[rec.kind] || {}
    m[rec.kind][rec.dong] = (m[rec.kind][rec.dong] || 0) + 1
  }
  let local = []
  try {
    local = JSON.parse(localStorage.getItem(LOCAL_LOG) || '[]')
  } catch {
    /* 무시 */
  }
  local.forEach((rec) => add(real, rec))
  SAMPLE.forEach((rec) => add(sample, rec))
  return { real, sample, source: 'local' }
}
