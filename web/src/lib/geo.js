import APP from '../data/app.json'

export { APP }
export const { dongs: DONGS, sites: SITES, markets: MARKETS, justdream: JUSTDREAM, gus: GUS } = APP
export const DELIVERY_OFFICE = APP.delivery_office
export const DONG_BY_CODE = Object.fromEntries(DONGS.map((d) => [d.code, d]))
export const SITE_BY_ID = Object.fromEntries(SITES.map((s) => [s.id, s]))

const P = APP.meta.proj

export function proj(lon, lat) {
  return [(lon - P.lon0) * P.kx, -(lat - P.lat0) * P.ky]
}
export function unproj(x, y) {
  return [P.lon0 + x / P.kx, P.lat0 - y / P.ky] // [lon, lat]
}

/** 직선거리(m) */
export function haversine(lat1, lon1, lat2, lon2) {
  const r = 6371008.8
  const toR = Math.PI / 180
  const dp = (lat2 - lat1) * toR
  const dl = (lon2 - lon1) * toR
  const a = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dl / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(a))
}

export function pointInRing(x, y, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function dongAt(x, y) {
  return DONGS.find((d) => d.rings.some((r) => pointInRing(x, y, r))) || null
}

export function ringsPath(rings) {
  return rings.map((r) => 'M' + r.map((p) => p[0] + ' ' + p[1]).join('L') + 'Z').join('')
}

export function bboxOfRings(rings) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const r of rings) for (const [x, y] of r) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

export function bboxOfPoints(pts, pad = 0) {
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad]
}

export const GANGSEO_BBOX = bboxOfRings(DONGS.flatMap((d) => d.rings))
export const SEOUL_BBOX = bboxOfRings(GUS.flatMap((g) => g.rings))

export function fmtDist(m) {
  if (m < 1000) return `${Math.round(m)}m`
  return `${(m / 1000).toFixed(1)}km`
}

/** 출발점에서 급식소까지 직선거리 순서 */
export function sitesByDistance(origin, sites = SITES) {
  return sites
    .map((s) => ({ ...s, dist: haversine(origin.lat, origin.lon, s.lat, s.lon) }))
    .sort((a, b) => a.dist - b.dist)
}
