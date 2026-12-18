import { DONGS, SITES, haversine, pointInRing, unproj } from './geo'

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

/** 닿지 않는 곳: 기준 거리 안에 급식소가 없는 동의 사람 수. 저녁·일요일은 여는 곳이 없다 */
export function unreachedByDong(sites, basis, radius, slot) {
  const open = slot === 'lunch' ? sites.filter((s) => !s.days || (s.days.includes(0) && s.meals.includes(1))) : []
  return DONGS.map((d) => {
    const n = nearestOf(d, open)
    const reached = n && n.d <= radius
    return { dong: d, value: reached ? 0 : d[basis], near: n }
  })
}

/** 붐비는 급식소: 동을 가장 가까운 급식소에 묶었을 때 한 곳이 맡는 사람 수 */
export function loadBySite(sites, basis) {
  const map = new Map(sites.map((s) => [s.id, { site: s, value: 0, dongs: [] }]))
  for (const d of DONGS) {
    const n = nearestOf(d, sites)
    if (!n) continue
    const row = map.get(n.site.id)
    row.value += d[basis]
    row.dongs.push(d)
  }
  return [...map.values()]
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

export const ORIGINAL_SITES = SITES
