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

// ---------- 이웃 식단: '이웃에게 공유하기'를 켠 끼니만 올린다 ----------
// 위치는 폰에서 먼저 100m 칸으로 뭉갠 뒤 보낸다. 정확한 위치는 폰 밖으로 나가지 않는다.
export const POST_RADIUS = 1000
const GRID = 100
const MY_POSTS = 'dundun.myposts' // 내가 올린 글 id·지우기 열쇠
const LOCAL_POSTS = 'dundun.posts' // 서버 없이 열었을 때 이 브라우저 안에만
const HIDDEN = 'dundun.hidden'
const grid = (v) => Math.round(v / GRID) * GRID
const readJson = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d
  } catch {
    return d
  }
}
const writeJson = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
    return true
  } catch {
    return false
  }
}
const hasServer = () => location.protocol !== 'file:'

export function myPostIds() {
  return new Set(readJson(MY_POSTS, []).map((p) => String(p.id)))
}

/** 글 올리기 → { id, token } (실패하면 null) */
export async function sharePost({ nick, meal, menu, comment, photo, x, y }) {
  const body = { nick, meal, menu: menu || '', comment: comment || '', photo: photo || null, x: grid(x), y: grid(y) }
  let res = null
  if (hasServer()) {
    try {
      const r = await fetch('/api/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (r.ok) res = await r.json()
    } catch {
      /* 아래로 */
    }
  }
  if (!res) {
    const id = 'l' + Date.now() + meal
    const list = readJson(LOCAL_POSTS, [])
    list.push({ id, nick, meal, menu: body.menu, comment: body.comment, photo: body.photo, gx: body.x, gy: body.y, created: Math.floor(Date.now() / 1000) })
    if (!writeJson(LOCAL_POSTS, list)) return null
    res = { id, token: 'local' }
  }
  writeJson(MY_POSTS, [...readJson(MY_POSTS, []), { id: res.id, token: res.token }])
  return res
}

export async function unsharePost(id, token) {
  writeJson(MY_POSTS, readJson(MY_POSTS, []).filter((p) => String(p.id) !== String(id)))
  if (String(id).startsWith('l')) {
    writeJson(LOCAL_POSTS, readJson(LOCAL_POSTS, []).filter((p) => p.id !== id))
    return
  }
  try {
    await fetch(`/api/posts/${id}/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
  } catch {
    /* 무시 */
  }
}

export function hidePost(id) {
  writeJson(HIDDEN, [...readJson(HIDDEN, []), String(id)])
}
export function reportPost(id) {
  hidePost(id)
  if (hasServer() && !String(id).startsWith('s') && !String(id).startsWith('l'))
    fetch(`/api/posts/${id}/report`, { method: 'POST' }).catch(() => {})
}

/** 출발점 둘레 1km 글: 실제 글 + 예시 글, 가까운 순 */
export async function fetchPosts(x, y) {
  let real = null
  if (hasServer()) {
    try {
      const r = await fetch(`/api/posts?x=${grid(x)}&y=${grid(y)}`)
      if (r.ok) real = await r.json()
    } catch {
      /* 아래로 */
    }
  }
  if (!real) real = readJson(LOCAL_POSTS, []).filter((p) => p.created > Date.now() / 1000 - 3 * 86400)
  const { default: SAMPLE } = await import('../data/sample_posts.json')
  const hidden = new Set(readJson(HIDDEN, []))
  const gx = grid(x)
  const gy = grid(y)
  const now = Date.now() / 1000
  const all = [
    ...real.map((p) => ({ ...p, ago: Math.floor((now - p.created) / 86400) })),
    ...SAMPLE,
  ]
    .map((p) => ({ ...p, dist: Math.hypot(p.gx - gx, p.gy - gy) }))
    .filter((p) => p.dist <= POST_RADIUS && !hidden.has(String(p.id)))
    .sort((a, b) => a.dist - b.dist || a.ago - b.ago)
  return { posts: all, realCount: all.filter((p) => !p.sample).length, sampleCount: all.filter((p) => p.sample).length }
}
