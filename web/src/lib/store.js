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
  localStorage.removeItem(DIARY)
}

// ---------- 식단표: 오늘 하루치만 이 폰에 저장 (사진·식단·코멘트는 서버로 안 보낸다) ----------
const DIARY = 'dundun.diary'
export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export function loadDiary() {
  try {
    const s = JSON.parse(localStorage.getItem(DIARY))
    if (s && s.date === todayKey()) return s
  } catch {
    /* 없으면 새로 */
  }
  return { date: todayKey(), meals: {} } // 날이 바뀌면 지난 기록은 버린다
}
/** 저장 못 하면(사진이 너무 크면) false */
export function saveDiary(d) {
  try {
    localStorage.setItem(DIARY, JSON.stringify(d))
    return true
  } catch {
    return false
  }
}
/** 사진을 긴 변 640px JPEG로 줄인다 */
export function shrinkPhoto(file, max = 640) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      resolve(c.toDataURL('image/jpeg', 0.72))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('사진을 못 읽었어요'))
    }
    img.src = url
  })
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
