import { useEffect, useMemo, useState } from 'react'
import { DONGS, SITES, dongAt, fmtDist } from './lib/geo'
import {
  BASIS, accessOf, addCurve, bestSpot, distShare, nearestOf, pinSite, quadrant, twoStep,
} from './lib/gov'
import { Y, BLACK, ORANGE } from './icons'
import { fetchStats } from './lib/store'

const GRAYS = ['#F4F5F7', '#DDE0E4', '#C3C8CE', '#A3AAB2', '#7D858F']
const MUTED = '#8B929A'
const GRID_C = '#E6E8EB'
const n0 = (v) => Math.round(v).toLocaleString('ko-KR')
const n1 = (v) => (Math.round(v * 10) / 10).toFixed(1)
const shortName = (n) => n.replace('종합사회복지관', '복지관').replace('어르신복지센터', '복지센터').replace('강서구립', '').replace('서울시립', '').replace('서울시', '')
const MAX_PINS = 5

// 앱 기록 종류 (서버로 오는 건 동·요일·끼니·종류뿐)
const RECORD = { toofar: '너무 멀어요', delivery: '나가기 어려움', waiting: '기다리는 중', missed: '못 먹었어요' }

function recordView(stats, kind) {
  const real = stats?.real?.[kind] || {}
  const sample = stats?.sample?.[kind] || {}
  const rows = DONGS.map((d) => ({ dong: d, value: (real[d.code] || 0) + (sample[d.code] || 0) }))
  const realTotal = Object.values(real).reduce((a, b) => a + b, 0)
  const sampleTotal = Object.values(sample).reduce((a, b) => a + b, 0)
  return { rows, total: realTotal + sampleTotal, realTotal, sampleTotal }
}

/** 신청 전환: 결과 화면까지 본 수(찾아봄) 중 신청했어요(신청함) 비율. 실제 기록만 */
function convView(stats) {
  const seen = stats?.real?.['찾아봄'] || {}
  const applied = stats?.real?.['신청함'] || {}
  const rows = DONGS.map((d) => ({ dong: d, value: seen[d.code] ? (100 * (applied[d.code] || 0)) / seen[d.code] : 0 }))
  const s = Object.values(seen).reduce((a, b) => a + b, 0)
  const a = Object.values(applied).reduce((x, y) => x + y, 0)
  return { rows, seen: s, applied: a, pct: s ? (100 * a) / s : null }
}

export function useGov(active) {
  const [tab, setTab] = useState('status')
  const [metric, setMetric] = useState('access')
  const [basis, setBasis] = useState('recipients')
  const [radius, setRadius] = useState(1500) // 2SFCA 기준 거리
  const [removed, setRemoved] = useState([])
  const [pins, setPins] = useState([])
  const [selDong, setSelDong] = useState(null)
  const [cmpDong, setCmpDong] = useState(null)
  const [comparing, setComparing] = useState(false)
  const [selSite, setSelSite] = useState(null)
  const [hover, setHover] = useState(null)
  const [stats, setStats] = useState(null)
  const [statsErr, setStatsErr] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!active) return
    fetchStats()
      .then((j) => { setStats(j); setStatsErr(false) })
      .catch(() => setStatsErr(true))
  }, [active])

  // ---------- 현황: 지금 급식소 16곳 그대로 ----------
  const access = useMemo(() => accessOf(SITES, basis), [basis])
  const dist = useMemo(() => distShare(SITES, basis), [basis])
  const fca = useMemo(() => twoStep(SITES, radius), [radius])
  const quad = useMemo(() => quadrant(SITES), [])
  const records = useMemo(() => Object.fromEntries(Object.entries(RECORD).map(([k, kind]) => [k, recordView(stats, kind)])), [stats])
  const conv = useMemo(() => convView(stats), [stats])

  // ---------- 입지 검토 ----------
  const baseSites = useMemo(() => SITES.filter((s) => !removed.includes(s.id)), [removed])
  const pinSites = useMemo(() => pins.map((p, i) => pinSite(p, i)), [pins])
  const sites = useMemo(() => [...baseSites, ...pinSites], [baseSites, pinSites])
  const place = useMemo(() => {
    const before = accessOf(SITES, basis)
    const after = accessOf(sites, basis)
    const effects = []
    let prev = accessOf(baseSites, basis).avg
    for (let i = 0; i < pinSites.length; i++) {
      const a = accessOf([...baseSites, ...pinSites.slice(0, i + 1)], basis).avg
      effects.push({ dong: dongAt(pins[i][0], pins[i][1]), delta: a - prev })
      prev = a
    }
    const changes = DONGS.map((d, i) => ({
      dong: d,
      before: before.rows[i].near.d,
      after: after.rows[i].near.d,
      delta: after.rows[i].near.d - before.rows[i].near.d,
    }))
      .filter((c) => Math.abs(c.delta) >= 1)
      .sort((a, b) => a.delta - b.delta)
    return { before: before.avg, after: after.avg, pct: ((after.avg - before.avg) / before.avg) * 100, effects, changes, rows: after.rows }
  }, [basis, baseSites, pinSites, sites, pins])
  const [curve, setCurve] = useState(null)
  useEffect(() => {
    if (!active || tab !== 'place') return
    setCurve(null)
    const t = setTimeout(() => setCurve(addCurve(SITES, basis, 5)), 30)
    return () => clearTimeout(t)
  }, [active, tab, basis])

  // ---------- 지도 색 ----------
  const shade = useMemo(() => {
    let rows
    if (tab === 'place') rows = place.rows
    else if (metric === 'access') rows = access.rows
    else if (metric === 'conv') rows = conv.rows
    else rows = records[metric].rows
    const vals = rows.map((r) => r.value)
    const max = Math.max(...vals)
    const min = Math.min(...vals)
    const m = {}
    for (const r of rows) {
      const t = max > min ? (r.value - min) / (max - min) : 0
      m[r.dong.code] = max === 0 ? 0 : Math.min(4, Math.floor(t * 4.999))
    }
    return { m, min, max }
  }, [tab, metric, place, access, conv, records])

  const pickDong = (code) => {
    setSelSite(null)
    if (comparing && selDong && code !== selDong) {
      setCmpDong(code)
      setComparing(false)
    } else {
      setSelDong(code)
      setCmpDong(null)
    }
  }

  const onMapClick = (x, y) => {
    const d = dongAt(x, y)
    if (tab === 'place') {
      if (d && pins.length < MAX_PINS) setPins([...pins, [x, y]])
      return
    }
    if (!d) {
      setSelSite(null)
      setSelDong(null)
      return
    }
    pickDong(d.code)
  }

  const onSiteClick = (site) => {
    if (tab === 'place') {
      if (site.pin) setPins(pins.filter((_, i) => `pin${i}` !== site.id))
      else setRemoved(removed.includes(site.id) ? removed.filter((r) => r !== site.id) : [...removed, site.id])
      return
    }
    setSelDong(null)
    setCmpDong(null)
    setSelSite(site.id)
  }

  const findBest = () => {
    if (pins.length >= MAX_PINS) return
    setBusy(true)
    setTimeout(() => {
      const b = bestSpot(sites, basis, pins)
      if (b) setPins((p) => [...p, b.xy])
      setBusy(false)
    }, 30)
  }

  return {
    tab, setTab, metric, setMetric, basis, setBasis, radius, setRadius,
    removed, setRemoved, pins, setPins, selDong, setSelDong, cmpDong, setCmpDong, comparing, setComparing,
    selSite, setSelSite, hover, setHover, pickDong, stats, statsErr,
    access, dist, fca, quad, records, conv, place, curve, shade, sites,
    onMapClick, onSiteClick, findBest, busy,
  }
}

// ---------- 지도 층 ----------
export function GovLayer({ gov, s, paths }) {
  const hi = new Set([gov.selDong, gov.cmpDong, gov.hover].filter(Boolean))
  return (
    <g>
      {DONGS.map((d) => (
        <path key={d.code} d={paths[d.code]} fill={GRAYS[gov.shade.m[d.code] ?? 0]} stroke="#fff" strokeWidth={1.2 * s} className="dong gov-dong" />
      ))}
      {[...hi].map((c) => (
        <path key={'h' + c} d={paths[c]} fill="none" stroke={c === gov.hover && c !== gov.selDong && c !== gov.cmpDong ? ORANGE : BLACK} strokeWidth={2.6 * s} pointerEvents="none" />
      ))}
      {s < 30 &&
        DONGS.map((d) => (
          <text key={d.code + 't'} x={d.xy[0]} y={d.xy[1]} fontSize={12 * s} className="dong-label gov-label" textAnchor="middle" dominantBaseline="middle" pointerEvents="none">
            {d.name}
          </text>
        ))}
      {SITES.map((site) => {
        const off = gov.tab === 'place' && gov.removed.includes(site.id)
        return (
          <g key={site.id} transform={`translate(${site.xy[0]} ${site.xy[1]}) scale(${s})`} className="tap" onClick={(e) => { e.stopPropagation(); gov.onSiteClick(site) }}>
            <circle r={16} fill="transparent" />
            <circle r={7} fill={off ? '#fff' : Y} stroke={off ? '#9AA1A9' : BLACK} strokeWidth={1.8} strokeDasharray={off ? '3 2' : undefined} />
            {gov.selSite === site.id && <circle r={12} fill="none" stroke={BLACK} strokeWidth={2} />}
          </g>
        )
      })}
      {gov.tab === 'place' &&
        gov.pins.map((p, i) => (
          <g key={'p' + i + p[0]} transform={`translate(${p[0]} ${p[1]}) scale(${s})`} className="tap" onClick={(e) => { e.stopPropagation(); gov.onSiteClick({ id: `pin${i}`, pin: true }) }}>
            <g className="drop">
              <path d="M0 0 C-4 -9 -12 -14 -12 -22 A12 12 0 1 1 12 -22 C12 -14 4 -9 0 0Z" fill={ORANGE} stroke={BLACK} strokeWidth={1.6} />
              <text y={-18} fontSize={12} fontWeight={800} fill="#fff" textAnchor="middle">{i + 1}</text>
            </g>
          </g>
        ))}
    </g>
  )
}

// ---------- 작은 부품 ----------
function Toggle({ value, options, onChange }) {
  return (
    <div className="seg-w">
      {options.map(([v, label]) => (
        <button key={String(v)} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

function Section({ title, sub, right, children }) {
  return (
    <section className="g-sec">
      <div className="g-sec-head">
        <div>
          <h4>{title}</h4>
          {sub && <p>{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

function Legend({ shade, unit }) {
  return (
    <div className="legend-row">
      <span>지도 색</span>
      <span className="legend-swatches">
        {GRAYS.map((c) => <i key={c} style={{ background: c }} />)}
      </span>
      <span className="legend-range">{n0(shade.min)} → {n0(shade.max)}{unit}</span>
    </div>
  )
}

// ---------- 접근 거리 분포 (누적 막대) ----------
function DistChart({ data, label }) {
  const W = 480, H = 190, L = 34, R = 8, T = 22, B = 26
  const bw = (W - L - R) / data.length
  const y = (p) => T + (H - T - B) * (1 - p / 100)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`접근 거리 분포: ${data.map((d) => `${fmtDist(d.t)} 안 ${Math.round(d.pct)}%`).join(', ')}`}>
      {[0, 25, 50, 75, 100].map((p) => (
        <g key={p}>
          <line x1={L} x2={W - R} y1={y(p)} y2={y(p)} stroke={GRID_C} />
          <text x={L - 6} y={y(p) + 4} fontSize={11} fill={MUTED} textAnchor="end">{p}%</text>
        </g>
      ))}
      {data.map((d, i) => {
        const x = L + i * bw + 8
        const w = bw - 16
        return (
          <g key={d.t} className="bar-g">
            <title>{`${label} 중 가장 가까운 급식소가 직선 ${fmtDist(d.t)} 안: ${n1(d.pct)}%`}</title>
            <rect x={L + i * bw} y={T} width={bw} height={H - T - B} fill="transparent" />
            <path d={`M${x} ${y(0)} V${y(d.pct) + 4} Q${x} ${y(d.pct)} ${x + 4} ${y(d.pct)} H${x + w - 4} Q${x + w} ${y(d.pct)} ${x + w} ${y(d.pct) + 4} V${y(0)} Z`} fill={d.t === 700 ? BLACK : '#5A626B'} />
            <text x={x + w / 2} y={y(d.pct) - 6} fontSize={12} fontWeight={800} fill={BLACK} textAnchor="middle">{Math.round(d.pct)}%</text>
            <text x={x + w / 2} y={H - 8} fontSize={11.5} fill={MUTED} textAnchor="middle">{fmtDist(d.t)}</text>
          </g>
        )
      })}
    </svg>
  )
}

// ---------- 2SFCA (가로 막대, 큰 순) ----------
function FcaChart({ rows, onPick, sel }) {
  const sorted = [...rows].sort((a, b) => b.value - a.value)
  const max = Math.max(1, ...sorted.map((r) => r.value))
  const W = 480, rowH = 19, L = 66, R = 36, T = 4
  const H = T + rowH * sorted.length + 4
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="동별 수급자 1만 명당 닿는 급식소">
      {sorted.map((r, i) => {
        const yy = T + i * rowH
        const w = ((W - L - R) * r.value) / max
        const on = sel === r.dong.code
        return (
          <g key={r.dong.code} className="bar-g tap" onClick={() => onPick(r.dong.code)}>
            <title>{`${r.dong.name}: 수급자 1만 명당 ${n1(r.value)}곳 (기준 거리 안 급식소 ${r.count}곳)`}</title>
            <rect x={0} y={yy} width={W} height={rowH} fill={on ? '#FFF1B8' : 'transparent'} />
            <text x={L - 8} y={yy + 13.5} fontSize={11.5} fontWeight={on ? 800 : 600} fill={BLACK} textAnchor="end">{r.dong.name}</text>
            {r.value > 0 && <rect x={L} y={yy + 4} width={Math.max(2, w)} height={rowH - 8} rx={3} fill={r.value === 0 ? GRID_C : BLACK} />}
            <text x={L + w + 6} y={yy + 13.5} fontSize={11.5} fill={r.value === 0 ? BLACK : MUTED} fontWeight={r.value === 0 ? 800 : 600}>{n1(r.value)}</text>
          </g>
        )
      })}
    </svg>
  )
}

// ---------- 필요·접근 사분면 ----------
/** 이름표가 서로·점과 겹치지 않게 자리를 고른다 (오른쪽 → 왼쪽 → 위 → 아래 → 비스듬히) */
function placeLabels(items, W, T, bottom) {
  const boxes = items.map((it) => ({ x0: it.x - 6, x1: it.x + 6, y0: it.y - 6, y1: it.y + 6 }))
  const hit = (b) => boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)
  const out = []
  const order = [...items].sort((a, b) => (b.hot ? 1 : 0) - (a.hot ? 1 : 0))
  for (const it of order) {
    const w = it.name.length * 10.6 + 2
    const cands = [
      [8, 4, 'start'], [-8, 4, 'end'], [0, -9, 'middle'], [0, 16, 'middle'],
      [8, -7, 'start'], [8, 15, 'start'], [-8, -7, 'end'], [-8, 15, 'end'],
      [14, -15, 'start'], [-14, -15, 'end'], [14, 24, 'start'], [-14, 24, 'end'],
    ]
    let pick = null
    for (const [dx, dy, anchor] of cands) {
      const lx = it.x + dx
      const x0 = anchor === 'start' ? lx : anchor === 'end' ? lx - w : lx - w / 2
      const b = { x0, x1: x0 + w, y0: it.y + dy - 10, y1: it.y + dy + 2 }
      if (b.x0 < 2 || b.x1 > W - 2 || b.y0 < T || b.y1 > bottom) continue
      if (!hit(b)) { pick = { dx, dy, anchor, b }; break }
    }
    if (!pick) pick = { dx: 8, dy: 4, anchor: 'start', b: null }
    if (pick.b) boxes.push(pick.b)
    out.push({ code: it.code, ...pick })
  }
  return Object.fromEntries(out.map((o) => [o.code, o]))
}

function QuadChart({ quad, onPick, sel }) {
  const W = 480, H = 400, L = 40, R = 14, T = 14, B = 38
  const xMax = Math.ceil(Math.max(...quad.pts.map((p) => p.x)) / 500) * 500
  const yMax = Math.ceil(Math.max(...quad.pts.map((p) => p.y)) / 5) * 5
  const x = (v) => L + ((W - L - R) * v) / xMax
  const y = (v) => T + (H - T - B) * (1 - v / yMax)
  const xt = []
  for (let v = 0; v <= xMax; v += 500) xt.push(v)
  const yt = []
  for (let v = 0; v <= yMax; v += 5) yt.push(v)
  const lab = placeLabels(quad.pts.map((p) => ({ code: p.dong.code, name: p.dong.name, x: x(p.x), y: y(p.y), hot: p.hot })), W, T, H - B)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="필요·접근 사분면">
      <rect x={x(quad.xMid)} y={T} width={x(xMax) - x(quad.xMid)} height={y(quad.yAvg) - T} fill="#FFE9D9" />
      <text x={W - R - 4} y={T + 14} fontSize={11} fontWeight={800} fill={ORANGE} textAnchor="end">수급률 높고 먼 동</text>
      {yt.map((v) => (
        <g key={'y' + v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={GRID_C} />
          <text x={L - 6} y={y(v) + 4} fontSize={11} fill={MUTED} textAnchor="end">{v}%</text>
        </g>
      ))}
      {xt.map((v) => (
        <text key={'x' + v} x={x(v)} y={H - B + 16} fontSize={11} fill={MUTED} textAnchor="middle">{v === 0 ? '0' : fmtDist(v)}</text>
      ))}
      <text x={(L + W - R) / 2} y={H - 4} fontSize={11.5} fill={MUTED} textAnchor="middle">가장 가까운 급식소 거리 (직선)</text>
      <line x1={x(quad.xMid)} x2={x(quad.xMid)} y1={T} y2={H - B} stroke={BLACK} strokeDasharray="4 3" strokeWidth={1.2} />
      <line x1={L} x2={W - R} y1={y(quad.yAvg)} y2={y(quad.yAvg)} stroke={BLACK} strokeDasharray="4 3" strokeWidth={1.2} />
      <text x={x(quad.xMid) + 4} y={T + 12} fontSize={10.5} fill={BLACK}>거리 중앙값 {fmtDist(quad.xMid)}</text>
      <text x={L + 4} y={y(quad.yAvg) - 5} fontSize={10.5} fill={BLACK}>구 평균 {n1(quad.yAvg)}%</text>
      {quad.pts.map((p) => {
        const on = sel === p.dong.code
        const lb = lab[p.dong.code]
        return (
          <g key={p.dong.code} className="tap" onClick={() => onPick(p.dong.code)}>
            <title>{`${p.dong.name}: 가장 가까운 급식소 ${fmtDist(p.x)}, 수급률 ${n1(p.y)}%`}</title>
            <circle cx={x(p.x)} cy={y(p.y)} r={12} fill="transparent" />
            <circle cx={x(p.x)} cy={y(p.y)} r={on ? 6.5 : 5} fill={p.hot ? ORANGE : '#6B737C'} stroke="#fff" strokeWidth={2} />
            <text
              x={x(p.x) + lb.dx} y={y(p.y) + lb.dy} fontSize={10.5} textAnchor={lb.anchor}
              fontWeight={p.hot || on ? 800 : 500} fill={p.hot ? BLACK : MUTED} className="q-label"
            >
              {p.dong.name}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

// ---------- 추가 입지 효과 곡선 ----------
function CurveChart({ curve, label }) {
  const W = 480, H = 210, L = 44, R = 30, T = 26, B = 40
  const vals = curve.map((c) => c.avg)
  const yMax = Math.ceil(Math.max(...vals) / 100) * 100
  const yMin = Math.max(0, Math.floor(Math.min(...vals) / 100) * 100)
  const x = (k) => L + 22 + ((W - L - R - 22) * k) / 5
  const y = (v) => T + (H - T - B) * (1 - (v - yMin) / (yMax - yMin))
  const yt = []
  for (let v = yMin; v <= yMax; v += 100) yt.push(v)
  const d = curve.map((c, i) => `${i ? 'L' : 'M'}${x(c.k)} ${y(c.avg)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`추가 입지 효과: ${curve.map((c) => `${c.k}곳 ${Math.round(c.avg)}m`).join(', ')}`}>
      {yt.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={GRID_C} />
          <text x={L - 6} y={y(v) + 4} fontSize={11} fill={MUTED} textAnchor="end">{v}m</text>
        </g>
      ))}
      <path d={d} fill="none" stroke={BLACK} strokeWidth={2} strokeLinejoin="round" />
      {curve.map((c) => (
        <g key={c.k} className="bar-g">
          <title>{c.k === 0 ? `지금 ${label} 평균 접근 거리 ${Math.round(c.avg)}m` : `${c.k}곳 더(${c.dong?.name || ''} 근처): ${Math.round(c.avg)}m`}</title>
          <circle cx={x(c.k)} cy={y(c.avg)} r={14} fill="transparent" />
          <circle cx={x(c.k)} cy={y(c.avg)} r={5} fill={c.k === 0 ? BLACK : ORANGE} stroke="#fff" strokeWidth={2} />
          <text x={x(c.k)} y={y(c.avg) - 10} fontSize={11.5} fontWeight={800} fill={BLACK} textAnchor="middle">{Math.round(c.avg)}m</text>
          <text x={x(c.k)} y={H - B + 16} fontSize={11} fill={MUTED} textAnchor="middle">{c.k === 0 ? '지금' : `+${c.k}곳`}</text>
          {c.dong && <text x={x(c.k)} y={H - B + 30} fontSize={10.5} fill={BLACK} fontWeight={700} textAnchor="middle">{c.dong.name}</text>}
        </g>
      ))}
    </svg>
  )
}

// ---------- 동별 표 ----------
const COLS = [
  ['name', '동', 'l'],
  ['recipients', '수급자(명)'],
  ['rate', '수급률(%)'],
  ['age65', '65세 이상(명)'],
  ['aging', '고령화율(%)'],
  ['inside', '동 안 급식소(곳)'],
  ['nearName', '가장 가까운 급식소', 'l'],
  ['dist', '거리(m)'],
  ['weighted', '수요 가중 거리(명·km)'],
]
function tableRows(basis) {
  return DONGS.map((d) => {
    const n = nearestOf(d, SITES)
    return {
      code: d.code, name: d.name, recipients: d.recipients, rate: (100 * d.recipients) / d.pop,
      age65: d.age65, aging: (100 * d.age65) / d.pop, inside: SITES.filter((s) => s.dong === d.code).length,
      nearName: n.site.name, dist: n.d, weighted: (d[basis] * n.d) / 1000,
    }
  })
}
const cellText = (k, r) =>
  k === 'rate' || k === 'aging' ? n1(r[k]) : k === 'weighted' ? n1(r[k]) : k === 'name' ? r.name : k === 'nearName' ? shortName(r.nearName) : n0(r[k])

function downloadCsv(rows, basis) {
  const head = COLS.map(([k, label]) => (k === 'weighted' ? `${label}·${BASIS[basis].label} 기준` : label))
  const lines = [head, ...rows.map((r) => COLS.map(([k]) => (k === 'rate' || k === 'aging' || k === 'weighted' ? n1(r[k]) : k === 'dist' ? Math.round(r.dist) : r[k])))]
  const csv = '\uFEFF' + lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = '강서구_동별_급식_접근성.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function DongTable({ g }) {
  const [sort, setSort] = useState({ k: 'weighted', dir: -1 })
  const rows = useMemo(() => tableRows(g.basis), [g.basis])
  const sorted = useMemo(() => {
    const out = [...rows]
    out.sort((a, b) => {
      const va = a[sort.k]
      const vb = b[sort.k]
      return (typeof va === 'string' ? va.localeCompare(vb, 'ko') : va - vb) * sort.dir
    })
    return out
  }, [rows, sort])
  return (
    <Section
      title="동별 표"
      sub={`칸 제목을 누르면 정렬돼요. 수요 가중 거리는 ${BASIS[g.basis].label} × 가장 가까운 급식소 거리예요.`}
      right={<button className="g-btn" onClick={() => downloadCsv(sorted, g.basis)}>CSV 내려받기</button>}
    >
      <div className="table-scroll">
        <table className="rank wide">
          <thead>
            <tr>
              {COLS.map(([k, label, l]) => (
                <th key={k} className={(l ? 'l ' : '') + 'sortable' + (sort.k === k ? ' on' : '')} onClick={() => setSort({ k, dir: sort.k === k ? -sort.dir : typeof rows[0][k] === 'string' ? 1 : -1 })}>
                  {label}{sort.k === k ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr
                key={r.code}
                className={g.selDong === r.code || g.cmpDong === r.code ? 'sel' : ''}
                onClick={() => g.pickDong(r.code)}
                onMouseEnter={() => g.setHover(r.code)}
                onMouseLeave={() => g.setHover(null)}
              >
                {COLS.map(([k, , l]) => (
                  <td key={k} className={k === 'name' ? 'name' : l ? 'l' : ''}>{cellText(k, r)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

// ---------- 고른 동 ----------
function DongFacts({ code, g }) {
  const d = DONGS.find((x) => x.code === code)
  const n = nearestOf(d, SITES)
  const inside = SITES.filter((s) => s.dong === code).length
  const fca = g.fca.rows.find((r) => r.dong.code === code)
  return (
    <div className="facts">
      <p className="facts-name">{d.name}</p>
      <dl>
        <dt>수급자</dt><dd>{n0(d.recipients)}명 · {n1((100 * d.recipients) / d.pop)}%</dd>
        <dt>65세 이상</dt><dd>{n0(d.age65)}명 · {n1((100 * d.age65) / d.pop)}%</dd>
        <dt>동 안 급식소</dt><dd>{inside}곳</dd>
        <dt>가장 가까운 급식소</dt><dd>{shortName(n.site.name)} · {fmtDist(n.d)}</dd>
        <dt>1만 명당 닿는 급식소</dt><dd>{n1(fca.value)} ({fmtDist(g.radius)})</dd>
      </dl>
      {d.wide && <p className="tiny">면적이 넓은 동이라 가운데 점에서 잰 거리가 실제와 다를 수 있어요.</p>}
    </div>
  )
}

// ---------- 카드 ----------
function kpis(g) {
  const b = BASIS[g.basis].label
  const rec = (k, label, sub) => {
    const v = g.records[k]
    return { k, label, num: n0(v.total), unit: '건', sub, sample: v.sampleTotal > 0 }
  }
  return [
    { k: 'access', label: '접근성', num: n0(g.access.avg), unit: 'm', cap: `${b} 평균 접근 거리`, sub: `수요 가중 거리 합 ${n0(g.access.total)} 명·km` },
    rec('toofar', '접근 불편 응답', '급식소 카드 "여긴 너무 멀어요"'),
    {
      k: 'conv', label: '신청 전환', num: g.conv.pct == null ? '–' : n1(g.conv.pct), unit: g.conv.pct == null ? '' : '%',
      sub: g.conv.pct == null ? '결과 화면 본 기록이 아직 없어요' : `결과 본 ${n0(g.conv.seen)}건 중 신청 ${n0(g.conv.applied)}건`,
    },
    rec('delivery', '거동 불편 수요', '외출이 어렵다는 응답'),
    rec('waiting', '신청 대기', '신청하고 기다리는 중'),
    rec('missed', '결식 기록', '못 먹었다는 기록'),
  ]
}

const SOURCES = (
  <footer className="g-sources">
    <p className="label">기준일과 출처</p>
    <ul>
      <li>수급자: 2025년 동별 통계</li>
      <li>인구·65세 이상: 2026년 3분기 등록인구</li>
      <li>급식소: 전국무료급식소표준데이터 2026-02-06 기준</li>
      <li>거리는 동 가운데 점에서 잰 직선거리</li>
    </ul>
  </footer>
)

export function GovPanel({ gov }) {
  const g = gov
  const site = g.selSite ? SITES.find((s) => s.id === g.selSite) : null
  const basisLabel = BASIS[g.basis].label
  const cards = kpis(g)
  const anySample = cards.some((c) => c.sample)
  const metricUnit = g.metric === 'access' ? '명·km' : g.metric === 'conv' ? '%' : '건'

  return (
    <div className="gov-panel">
      <div className="g-top">
        <Toggle value={g.tab} options={[['status', '현황'], ['place', '입지 검토']]} onChange={(t) => { g.setTab(t); g.setSelDong(null); g.setCmpDong(null); g.setSelSite(null) }} />
        <Toggle value={g.basis} options={[['recipients', '수급자 기준'], ['age65', '65세 이상 기준']]} onChange={g.setBasis} />
      </div>

      {g.tab === 'status' && (
        <>
          <div className="kpis">
            {cards.map((c) => (
              <button key={c.k} className={'kpi' + (g.metric === c.k ? ' on' : '') + (c.sample ? ' has-sample' : '')} onClick={() => { g.setMetric(c.k); g.setSelSite(null) }}>
                {c.sample && <span className="kpi-band">예시 데이터 포함</span>}
                <span className="kpi-label">{c.label}</span>
                <span className="kpi-num">{c.num}<small>{c.unit}</small></span>
                {c.cap && <span className="kpi-cap">{c.cap}</span>}
                <span className="kpi-sub">{c.sub}</span>
              </button>
            ))}
          </div>
          {anySample && (
            <p className="g-note">
              {g.statsErr
                ? '기록을 불러오지 못했어요.'
                : `예시 데이터 포함 카드는 실제 앱 기록에 예시 기록을 더한 숫자예요.${g.stats?.source === 'local' ? ' (서버 없이 연 파일이라 이 브라우저의 기록만 세요)' : ''}`}
            </p>
          )}
          <div className="legend-line">
            <Legend shade={g.shade} unit={metricUnit === '명·km' ? '' : metricUnit} />
            <span className="tiny">카드를 누르면 지도 색이 바뀌어요</span>
          </div>

          {g.selDong && (
            <div className="gov-card detail">
              <div className={g.cmpDong ? 'compare' : ''}>
                <DongFacts code={g.selDong} g={g} />
                {g.cmpDong && <DongFacts code={g.cmpDong} g={g} />}
              </div>
              <div className="row-btns">
                {!g.cmpDong ? (
                  <button className={'g-btn ' + (g.comparing ? 'hl' : '')} onClick={() => g.setComparing(!g.comparing)}>
                    {g.comparing ? '비교할 동을 지도나 표에서 눌러요' : '다른 동과 비교하기'}
                  </button>
                ) : (
                  <button className="g-btn" onClick={() => g.setCmpDong(null)}>비교 닫기</button>
                )}
                <button className="g-btn" onClick={() => { g.setSelDong(null); g.setCmpDong(null); g.setComparing(false) }}>닫기</button>
              </div>
            </div>
          )}
          {site && (
            <div className="gov-card detail">
              <p className="facts-name">{site.name}</p>
              <p className="card-muted">{site.addr}</p>
              <p className="card-line">
                직선 {fmtDist(g.radius)} 안 수급자 합 <b>{n0(g.fca.demandBySite[site.id])}명</b>
              </p>
              <div className="row-btns">
                <button className="g-btn dark" onClick={() => { g.setTab('place'); g.setRemoved([...new Set([...g.removed, site.id])]); g.setSelSite(null) }}>
                  이 급식소가 없다면
                </button>
                <button className="g-btn" onClick={() => g.setSelSite(null)}>닫기</button>
              </div>
            </div>
          )}

          <Section title="접근 거리 분포" sub={`${basisLabel} 중 가장 가까운 급식소가 이 거리 안에 있는 비율 (누적)`}>
            <DistChart data={g.dist} label={basisLabel} />
          </Section>

          <Section
            title="수급자 1만 명당 닿는 급식소 (2SFCA)"
            sub="급식소마다 기준 거리 안 동들의 수급자를 더해 1을 그 합으로 나누고, 동마다 기준 거리 안 급식소들의 값을 더해 1만을 곱했어요. 정원 데이터가 없어서 급식소마다 같은 크기(공급 1)로 봤어요."
            right={<Toggle value={g.radius} options={[[1000, '1km'], [1500, '1.5km'], [2000, '2km']]} onChange={g.setRadius} />}
          >
            <FcaChart rows={g.fca.rows} onPick={g.pickDong} sel={g.selDong} />
          </Section>

          <Section
            title="필요·접근 사분면"
            sub="가로는 가장 가까운 급식소 거리, 세로는 수급률(동 수급자 ÷ 동 인구). 점선은 20개 동 거리 중앙값과 구 평균 수급률이에요."
          >
            <QuadChart quad={g.quad} onPick={g.pickDong} sel={g.selDong} />
            <p className="g-note">
              수급률 높고 먼 동: <b>{g.quad.pts.filter((p) => p.hot).map((p) => p.dong.name).join(', ')}</b>
            </p>
          </Section>

          <DongTable g={g} />
          {SOURCES}
        </>
      )}

      {g.tab === 'place' && (
        <>
          <p className="g-note">지도를 누르면 그 자리에 급식소를 놓아 봐요. 다섯 곳까지 놓을 수 있어요. 원래 급식소를 누르면 없다고 치고 다시 계산해요.</p>
          <div className="kpi static big">
            <span className="kpi-label">{basisLabel} 평균 접근 거리</span>
            <span className="kpi-num">
              {n0(g.place.before)}m <span className="arrow">→</span> {n0(g.place.after)}m
              <small className={g.place.pct > 0 ? 'up' : ''}>{g.place.pct <= 0 ? '−' : '+'}{Math.abs(g.place.pct).toFixed(1)}%</small>
            </span>
          </div>
          {(g.pins.length > 0 || g.removed.length > 0) && (
            <div className="pin-list">
              {g.place.effects.map((e, i) => (
                <p key={i}><span className="pin-no">{i + 1}</span> {e.dong ? `${e.dong.name} 근처` : '새 자리'} · 평균 {e.delta <= 0 ? '−' : '+'}{n0(Math.abs(e.delta))}m</p>
              ))}
              {g.removed.length > 0 && <p className="card-muted">없다고 친 급식소: {g.removed.map((id) => shortName(SITES.find((s) => s.id === id).name)).join(', ')}</p>}
            </div>
          )}
          <div className="row-btns">
            <button className="g-btn dark" disabled={g.pins.length >= MAX_PINS || g.busy} onClick={g.findBest}>
              {g.busy ? '찾는 중…' : g.pins.length >= MAX_PINS ? '다섯 곳을 모두 놓았어요' : '가장 좋은 자리 찾기'}
            </button>
            <button className="g-btn" disabled={!g.pins.length && !g.removed.length} onClick={() => { g.setPins([]); g.setRemoved([]) }}>모두 지우기</button>
          </div>

          <Section title="추가 입지 효과" sub={`지금 급식소 16곳에 가장 좋은 자리를 하나씩 더 놓을 때 ${basisLabel} 평균 접근 거리`}>
            {g.curve ? <CurveChart curve={g.curve} label={basisLabel} /> : <p className="g-note">계산하는 중…</p>}
          </Section>

          <Section title="동별 변화" sub="가장 가까운 급식소 거리 (직선)">
            {g.place.changes.length ? (
              <table className="rank">
                <thead><tr><th className="l">동</th><th>전</th><th>후</th><th>변화</th></tr></thead>
                <tbody>
                  {g.place.changes.map((c) => (
                    <tr key={c.dong.code} onMouseEnter={() => g.setHover(c.dong.code)} onMouseLeave={() => g.setHover(null)}>
                      <td className="name">{c.dong.name}</td>
                      <td>{n0(c.before)}m</td>
                      <td>{n0(c.after)}m</td>
                      <td className={c.delta < 0 ? 'down' : 'up'}>{c.delta < 0 ? '−' : '+'}{n0(Math.abs(c.delta))}m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="g-note">아직 달라진 동이 없어요. 지도를 누르거나 가장 좋은 자리 찾기를 눌러 보세요.</p>
            )}
          </Section>
          <p className="tiny">가장 좋은 자리는 강서구 안을 130m 간격으로 훑어 평균 접근 거리가 가장 많이 줄어드는 곳이에요. 동 가운데 점에서 잰 직선거리라 동 가운데 쪽이 유리하게 나와요.</p>
          {SOURCES}
        </>
      )}
    </div>
  )
}
