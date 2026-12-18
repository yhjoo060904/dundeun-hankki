import { DONGS, SITES, dongAt, haversine, pointInRing, unproj } from './geo'

export const BASIS = {
  recipients: { label: '수급자', unit: '명' },
  age65: { label: '65세 이상', unit: '명' },
}

/** 동 중심점에서 가장 가까운 곳(직선거리) */
export function nearestOf(dong, sites) {
  let best = null
  for (const s of sites) {
    const d = haversine(dong.lat, dong.lon, s.lat, s.lon)
    if (!best || d < best.d) best = { d, site: s }
  }
  return best
}

/** 먼 곳: 동마다 사람 수 × 가장 가까운 급식소까지 km */
export function farByDong(sites, basis) {
  return DONGS.map((d) => {
    const n = nearestOf(d, sites)
    return { dong: d, value: n ? (d[basis] * n.d) / 1000 : 0, near: n }
  })
}
export const sum = (rows) => rows.reduce((a, r) => a + r.value, 0)

/** 평균 접근 거리(m) = 수요 가중 거리 합 ÷ 사람 수 */
export function accessOf(sites, basis) {
  const rows = farByDong(sites, basis)
  const people = DONGS.reduce((a, d) => a + d[basis], 0)
  const total = sum(rows) // 명·km
  return { rows, total, people, avg: (total * 1000) / people }
}

/** 가장 가까운 급식소가 t 안에 있는 사람 비율(누적) */
export const DIST_STEPS = [300, 500, 700, 1000, 1500, 2000]
export function distShare(sites, basis) {
  const people = DONGS.reduce((a, d) => a + d[basis], 0)
  const near = DONGS.map((d) => ({ n: d[basis], d: nearestOf(d, sites).d }))
  return DIST_STEPS.map((t) => ({ t, pct: (100 * near.filter((x) => x.d <= t).reduce((a, x) => a + x.n, 0)) / people }))
}

/** 2SFCA: 정원 데이터가 없어 급식소 한 곳의 공급을 1로 본다. 수급자 1만 명당 닿는 급식소 */
export function twoStep(sites, radius) {
  const dist = DONGS.map((d) => sites.map((s) => haversine(d.lat, d.lon, s.lat, s.lon)))
  const R = sites.map((_, j) => {
    const demand = DONGS.reduce((a, d, i) => a + (dist[i][j] <= radius ? d.recipients : 0), 0)
    return demand ? 1 / demand : 0
  })
  const rows = DONGS.map((d, i) => ({
    dong: d,
    value: 1e4 * sites.reduce((a, _, j) => a + (dist[i][j] <= radius ? R[j] : 0), 0),
    count: sites.filter((_, j) => dist[i][j] <= radius).length,
  }))
  const demandBySite = Object.fromEntries(sites.map((s, j) => [s.id, R[j] ? 1 / R[j] : 0]))
  return { rows, demandBySite }
}

/** 필요·접근 사분면: 가로 = 가장 가까운 급식소 거리, 세로 = 수급률 */
export function quadrant(sites) {
  const pts = DONGS.map((d) => ({ dong: d, x: nearestOf(d, sites).d, y: (100 * d.recipients) / d.pop }))
  const xs = pts.map((p) => p.x).sort((a, b) => a - b)
  const xMid = (xs[9] + xs[10]) / 2 // 20개 동 중앙값
  const yAvg = (100 * DONGS.reduce((a, d) => a + d.recipients, 0)) / DONGS.reduce((a, d) => a + d.pop, 0)
  return { pts: pts.map((p) => ({ ...p, hot: p.x > xMid && p.y > yAvg })), xMid, yAvg }
}

// ---------- 놓아 보기: 130m 간격 후보 ----------
let GRID = null
export function grid130() {
  if (GRID) return GRID
  const pts = []
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const d of DONGS) for (const r of d.rings) for (const [x, y] of r) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
  }
  for (let x = x0; x <= x1; x += 130) {
    for (let y = y0; y <= y1; y += 130) {
      if (DONGS.some((d) => d.rings.some((r) => pointInRing(x, y, r)))) {
        const [lon, lat] = unproj(x, y)
        pts.push({ xy: [x, y], lat, lon })
      }
    }
  }
  GRID = pts
  return pts
}

export function pinSite(xy, i) {
  const [lon, lat] = unproj(xy[0], xy[1])
  return { id: `pin${i}`, name: `새 자리 ${i + 1}`, lat, lon, xy, pin: true, days: [0, 1, 2, 3, 4, 5], meals: [1] }
}

/** 지금 상태에서 합을 가장 많이 줄이는 자리 */
export function bestSpot(baseSites, basis, taken = []) {
  let best = null
  const baseRows = farByDong(baseSites, basis)
  for (const c of grid130()) {
    if (taken.some((t) => Math.hypot(t[0] - c.xy[0], t[1] - c.xy[1]) < 1)) continue
    let total = 0
    for (const r of baseRows) {
      const d = haversine(r.dong.lat, r.dong.lon, c.lat, c.lon)
      const km = Math.min(r.near ? r.near.d : Infinity, d) / 1000
      total += r.dong[basis] * km
    }
    if (!best || total < best.total) best = { xy: c.xy, total }
  }
  return best
}

/** 가장 좋은 자리를 하나씩 더 놓을 때 평균 접근 거리 (0곳 ~ n곳) */
export function addCurve(baseSites, basis, n = 5) {
  const out = [{ k: 0, avg: accessOf(baseSites, basis).avg, dong: null, xy: null }]
  let sites = baseSites
  const taken = []
  for (let k = 1; k <= n; k++) {
    const b = bestSpot(sites, basis, taken)
    if (!b) break
    taken.push(b.xy)
    sites = [...sites, pinSite(b.xy, k - 1)]
    out.push({ k, avg: accessOf(sites, basis).avg, dong: dongAt(b.xy[0], b.xy[1]), xy: b.xy })
  }
  return out
}

export const ORIGINAL_SITES = SITES
