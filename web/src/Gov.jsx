import { useEffect, useMemo, useState } from 'react'
import { DONGS, SITES, dongAt, fmtDist } from './lib/geo'
import { BASIS, bestSpot, farByDong, loadBySite, nearestOf, pinSite, sum, unreachedByDong } from './lib/gov'
import { Y, BLACK, ORANGE } from './icons'
import { fetchStats } from './lib/store'

const METRICS = [
  ['far', '먼 곳'],
  ['unreached', '닿지 않는 곳'],
  ['crowded', '붐비는 급식소'],
  ['delivery', '배달 필요'],
  ['waiting', '대기 중'],
  ['missed', '거른 끼니'],
]
const RECORD_KIND = { delivery: '나가기 어려움', waiting: '기다리는 중', missed: '못 먹었어요' }
const GRAYS = ['#F4F5F7', '#DDE0E4', '#C3C8CE', '#A3AAB2', '#7D858F']
const n0 = (v) => Math.round(v).toLocaleString('ko-KR')

export function useGov(active) {
  const [tab, setTab] = useState('status')
  const [metricSel, setMetric] = useState('far')
  const metric = metricSel
  const [basis, setBasis] = useState('recipients')
  const [radius, setRadius] = useState(700)
  const [slot, setSlot] = useState('lunch')
  const [removed, setRemoved] = useState([])
  const [pins, setPins] = useState([])
  const [selDong, setSelDong] = useState(null)
  const [cmpDong, setCmpDong] = useState(null)
  const [comparing, setComparing] = useState(false)
  const [selSite, setSelSite] = useState(null)
  const [stats, setStats] = useState(null)
  const [statsErr, setStatsErr] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!active) return
    fetchStats()
      .then((j) => { setStats(j); setStatsErr(false) })
      .catch(() => setStatsErr(true))
  }, [active, metric])

  const baseSites = useMemo(() => SITES.filter((s) => !removed.includes(s.id)), [removed])
  const pinSites = useMemo(() => pins.map((p, i) => pinSite(p, i)), [pins])
  const sites = useMemo(() => [...baseSites, ...pinSites], [baseSites, pinSites])

  // 동별 값 (지도 색칠과 막대). 놓아 보기에서는 '먼 곳' 기준으로 칠한다
  const view = useMemo(() => {
    const metric = tab === 'place' ? 'far' : metricSel
    if (metric === 'far') {
      const rows = farByDong(sites, basis)
      return { rows, total: sum(rows), unit: '명·km' }
    }
    if (metric === 'unreached') {
      const rows = unreachedByDong(sites, basis, radius, slot)
      return { rows, total: sum(rows), unit: '명', count: rows.filter((r) => r.value > 0).length }
    }
    if (metric === 'crowded') {
      const load = loadBySite(sites, basis).sort((a, b) => b.value - a.value)
      const bySite = Object.fromEntries(load.map((l) => [l.site.id, l.value]))
      const rows = DONGS.map((d) => {
        const n = nearestOf(d, sites)
        return { dong: d, value: n ? bySite[n.site.id] : 0, near: n }
      })
      return { rows, load, total: load[0]?.value || 0, unit: '명', top: load[0] }
    }
    const kind = RECORD_KIND[metric]
    const real = stats?.real?.[kind] || {}
    const sample = stats?.sample?.[kind] || {}
    const rows = DONGS.map((d) => ({ dong: d, value: (real[d.code] || 0) + (sample[d.code] || 0), real: real[d.code] || 0 }))
    const realTotal = Object.values(real).reduce((a, b) => a + b, 0)
    const sampleTotal = Object.values(sample).reduce((a, b) => a + b, 0)
    return { rows, total: sum(rows), unit: '건', realTotal, sampleTotal, kind }
  }, [tab, metricSel, sites, basis, radius, slot, stats])

  const ranked = useMemo(() => [...view.rows].sort((a, b) => b.value - a.value), [view])
  const shade = useMemo(() => {
    const vals = view.rows.map((r) => r.value)
    const max = Math.max(...vals)
    const min = Math.min(...vals)
    const m = {}
    for (const r of view.rows) {
      const t = max > min ? (r.value - min) / (max - min) : 0
      m[r.dong.code] = max === 0 ? 0 : Math.min(4, Math.floor(t * 4.999))
    }
    return m
  }, [view])

  // 놓아 보기 계산
  const place = useMemo(() => {
    const baseline = sum(farByDong(SITES, basis))
    const beforePins = sum(farByDong(baseSites, basis))
    const effects = []
    let prev = beforePins
    for (let i = 0; i < pinSites.length; i++) {
      const t = sum(farByDong([...baseSites, ...pinSites.slice(0, i + 1)], basis))
      effects.push(prev - t)
      prev = t
    }
    const current = prev
    const baseRows = farByDong(SITES, basis)
    const curRows = farByDong(sites, basis)
    let most = null
    curRows.forEach((r, i) => {
      const delta = r.value - baseRows[i].value
      if (!most || Math.abs(delta) > Math.abs(most.delta)) most = { dong: r.dong, delta, before: baseRows[i].value, after: r.value }
    })
    return { baseline, current, effects, most, pct: baseline ? ((baseline - current) / baseline) * 100 : 0 }
  }, [basis, baseSites, pinSites, sites])

  const onMapClick = (x, y) => {
    const d = dongAt(x, y)
    if (tab === 'place') {
      if (!d) return
      if (pins.length >= 3) return
      setPins([...pins, [x, y]])
      return
    }
    if (!d) {
      setSelSite(null)
      setSelDong(null)
      return
    }
    pickDong(d.code)
  }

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

  const onSiteClick = (site) => {
    if (tab === 'place') {
      if (site.pin) {
        setPins(pins.filter((_, i) => `pin${i}` !== site.id))
        return
      }
      setRemoved(removed.includes(site.id) ? removed.filter((r) => r !== site.id) : [...removed, site.id])
      return
    }
    setSelDong(null)
    setCmpDong(null)
    setSelSite(site.id)
  }

  const findBest = () => {
    if (pins.length >= 3) return
    setBusy(true)
    setTimeout(() => {
      const b = bestSpot(sites, basis, pins)
      if (b) setPins((p) => [...p, b.xy])
      setBusy(false)
    }, 30)
  }

  return {
    tab, setTab, metric, setMetric, basis, setBasis, radius, setRadius, slot, setSlot,
    removed, setRemoved, pins, setPins, selDong, setSelDong, cmpDong, setCmpDong, comparing, setComparing,
    selSite, setSelSite, pickDong, stats, statsErr, view, ranked, shade, place, sites, onMapClick, onSiteClick, findBest, busy,
  }
}

// ---------- 지도 층 ----------
export function GovLayer({ gov, s, paths }) {
  const hi = new Set([gov.selDong, gov.cmpDong].filter(Boolean))
  return (
    <g>
      {DONGS.map((d) => (
        <path
          key={d.code}
          d={paths[d.code]}
          fill={GRAYS[gov.shade[d.code] ?? 0]}
          stroke={hi.has(d.code) ? BLACK : '#fff'}
          strokeWidth={(hi.has(d.code) ? 2.5 : 1.2) * s}
          className="dong gov-dong"
        />
      ))}
      {[...hi].map((c) => (
        <path key={'h' + c} d={paths[c]} fill="none" stroke={BLACK} strokeWidth={2.5 * s} pointerEvents="none" />
      ))}
      {s < 30 &&
        DONGS.map((d) => (
          <text key={d.code + 't'} x={d.xy[0]} y={d.xy[1]} fontSize={12 * s} className="dong-label" textAnchor="middle" dominantBaseline="middle" pointerEvents="none">
            {d.name}
          </text>
        ))}
      {SITES.map((site) => {
        const off = gov.removed.includes(site.id)
        return (
          <g
            key={site.id}
            transform={`translate(${site.xy[0]} ${site.xy[1]}) scale(${s})`}
            className="tap"
            onClick={(e) => { e.stopPropagation(); gov.onSiteClick(site) }}
          >
            <circle r={16} fill="transparent" />
            <circle r={7} fill={off ? '#fff' : Y} stroke={off ? '#9AA1A9' : BLACK} strokeWidth={1.8} strokeDasharray={off ? '3 2' : undefined} />
            {gov.selSite === site.id && <circle r={12} fill="none" stroke={BLACK} strokeWidth={2} />}
          </g>
        )
      })}
      {gov.pins.map((p, i) => (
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

// ---------- 오른쪽(또는 아래) 창 ----------
function Toggle({ value, options, onChange }) {
  return (
    <div className="seg">
      {options.map(([v, label]) => (
        <button key={String(v)} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

function Bars({ items, unit }) {
  const max = Math.max(1, ...items.map((i) => i.value))
  return (
    <div className="bars">
      {items.map((it) => (
        <button key={it.key} className="bar-row" onClick={it.onClick}>
          <span className="bar-name">{it.name}</span>
          <span className="bar-track"><span style={{ width: `${(it.value / max) * 100}%` }} /></span>
          <span className="bar-val">{n0(it.value)}{unit}</span>
        </button>
      ))}
    </div>
  )
}

function DongFacts({ code, gov }) {
  const d = DONGS.find((x) => x.code === code)
  const n = nearestOf(d, gov.sites)
  const inside = SITES.filter((s) => s.dong === code && !gov.removed.includes(s.id)).length
  const rank = gov.ranked.findIndex((r) => r.dong.code === code) + 1
  return (
    <div className="facts">
      <p className="facts-name">{d.name}</p>
      <dl>
        <dt>수급자</dt><dd>{n0(d.recipients)}명</dd>
        <dt>65세 이상</dt><dd>{n0(d.age65)}명</dd>
        <dt>동 안의 급식소</dt><dd>{inside}곳</dd>
        <dt>가장 가까운 급식소</dt><dd>{n ? `직선 ${fmtDist(n.d)}` : '없음'}</dd>
        <dt>순위</dt><dd>{rank}위 / 20</dd>
      </dl>
      {d.wide && <p className="tiny">면적이 넓은 동이라 중심점에서 잰 거리가 실제와 다를 수 있어요.</p>}
    </div>
  )
}

export function GovPanel({ gov }) {
  const g = gov
  const v = g.view
  const metric = g.tab === 'place' ? 'far' : g.metric
  const metricLabel = Object.fromEntries(METRICS)[metric]
  const isRecord = !!RECORD_KIND[metric]

  let big = null
  let explain = ''
  let items = []
  if (metric === 'crowded') {
    big = v.top ? `${n0(v.top.value)}명` : '-'
    explain = `가장 많이 맡는 곳: ${v.top?.site.name}. 동마다 가장 가까운 급식소에 묶어서 센 ${BASIS[g.basis].label} 수예요.`
    items = v.load.slice(0, 5).map((l) => ({ key: l.site.id, name: l.site.name.replace('종합사회복지관', '복지관'), value: l.value, onClick: () => g.onSiteClick(l.site) }))
  } else {
    big = `${n0(v.total)}${v.unit}`
    if (metric === 'far') explain = `동마다 ${BASIS[g.basis].label} 수 × 동 중심점에서 가장 가까운 급식소까지 직선 km를 더했어요.`
    if (metric === 'unreached')
      explain = g.slot === 'lunch'
        ? `직선 ${fmtDist(g.radius)} 안에 급식소가 없는 동 ${v.count}곳의 ${BASIS[g.basis].label} 수예요.`
        : `저녁과 일요일엔 강서구 급식소가 모두 쉬어요. 20개 동 전부 닿지 않아요.`
    if (isRecord) explain = `앱에 쌓인 '${v.kind}' 기록을 동별로 셌어요. 누군지는 받지 않아요.`
    items = g.ranked.slice(0, 5).map((r) => ({ key: r.dong.code, name: r.dong.name, value: r.value, onClick: () => g.pickDong(r.dong.code) }))
  }

  const site = g.selSite ? SITES.find((s) => s.id === g.selSite) : null
  const siteLoad = site ? loadBySite(g.sites, g.basis).find((l) => l.site.id === site.id) : null

  return (
    <div className="gov-panel">
      <Toggle value={g.tab} options={[['status', '현황 보기'], ['place', '급식소 놓아 보기']]} onChange={(t) => { g.setTab(t); g.setSelDong(null); g.setCmpDong(null); g.setSelSite(null) }} />

      {g.tab === 'status' && (
        <>
          <div className="pills-scroll" onPointerDown={(e) => e.stopPropagation()}>
            {METRICS.map(([k, label]) => (
              <button key={k} className={'pill' + (g.metric === k ? ' on' : '')} onClick={() => g.setMetric(k)}>
                {label}
              </button>
            ))}
          </div>

          {(g.metric === 'far' || g.metric === 'unreached' || g.metric === 'crowded') && (
            <Toggle value={g.basis} options={[['recipients', '수급자 기준'], ['age65', '65세 이상 기준']]} onChange={g.setBasis} />
          )}
          {g.metric === 'unreached' && (
            <>
              <Toggle value={g.radius} options={[[700, '700m'], [1500, '1.5km'], [2000, '2km']]} onChange={g.setRadius} />
              <Toggle value={g.slot} options={[['lunch', '월~토 점심'], ['evening', '저녁·일요일']]} onChange={g.setSlot} />
            </>
          )}

          <div className="big-stat">
            <p className="label">{metricLabel}</p>
            <p className="num">{big}</p>
            <p className="tiny">{explain}</p>
            {isRecord && (
              g.statsErr ? <p className="warn">기록 서버에 연결하지 못했어요.</p> : (
                <p className="warn">
                  {(v.sampleTotal > 0 ? `예시 데이터예요. 실제 기록 ${n0(v.realTotal)}건 + 예시 ${n0(v.sampleTotal)}건` : `실제 앱 기록 ${n0(v.realTotal)}건이에요. 예시 데이터는 없어요.`) + (g.stats?.source === 'local' ? ' (서버 없이 연 파일이라 이 브라우저의 기록만 세요)' : '')}
                </p>
              )
            )}
          </div>

          <Bars items={items} unit={metric === 'crowded' ? '명' : v.unit} />

          {g.selDong && (
            <div className="gov-card">
              <div className={g.cmpDong ? 'compare' : ''}>
                <DongFacts code={g.selDong} gov={g} />
                {g.cmpDong && <DongFacts code={g.cmpDong} gov={g} />}
              </div>
              {!g.cmpDong && (
                <button className={'btn sm ' + (g.comparing ? 'yellow' : 'gray')} onClick={() => g.setComparing(!g.comparing)}>
                  {g.comparing ? '지도에서 비교할 동을 눌러요' : '다른 동과 비교하기'}
                </button>
              )}
              {g.cmpDong && <button className="btn sm gray" onClick={() => g.setCmpDong(null)}>비교 닫기</button>}
            </div>
          )}

          {site && siteLoad && (
            <div className="gov-card">
              <p className="facts-name">{site.name}</p>
              <p className="card-line">맡는 {BASIS[g.basis].label}: <b>{n0(siteLoad.value)}명</b></p>
              <p className="card-muted">맡는 동: {siteLoad.dongs.map((d) => d.name).join(', ') || '없음'}</p>
              <button className="btn sm black" onClick={() => { g.setTab('place'); g.setRemoved([...new Set([...g.removed, site.id])]); g.setSelSite(null) }}>
                이 급식소가 없다면
              </button>
            </div>
          )}
          <p className="tiny">공공데이터 기준: 급식소 표준데이터(2026-02-06), 인구 2026년 3분기, 수급자 2025년. 거리는 동 중심점에서 잰 직선거리예요.</p>
        </>
      )}

      {g.tab === 'place' && (
        <>
          <p className="hint">지도를 누르면 그 자리에 급식소를 놓아 봐요. 세 곳까지 놓을 수 있어요. 원래 급식소를 누르면 없다고 치고 다시 계산해요.</p>
          <Toggle value={g.basis} options={[['recipients', '수급자 기준'], ['age65', '65세 이상 기준']]} onChange={g.setBasis} />
          <div className="big-stat">
            <p className="label">구 전체 먼 곳 합</p>
            <p className="num">{n0(g.place.current)}<small>명·km</small></p>
            <p className={'delta' + (g.place.pct < 0 ? ' up' : '')}>
              {g.place.pct >= 0 ? `${g.place.pct.toFixed(1)}% 줄었어요` : `${(-g.place.pct).toFixed(1)}% 늘었어요`} · 원래 {n0(g.place.baseline)}
            </p>
          </div>
          {g.pins.length > 0 && (
            <div className="pin-list">
              {g.pins.map((p, i) => (
                <p key={i}><span className="pin-no">{i + 1}</span> 새 자리 {i + 1}: <b>{n0(g.place.effects[i])}</b> 명·km 줄임</p>
              ))}
            </div>
          )}
          {g.removed.length > 0 && <p className="card-muted">없다고 친 급식소: {g.removed.map((id) => SITES.find((s) => s.id === id).name).join(', ')}</p>}
          {g.place.most && Math.abs(g.place.most.delta) > 0.5 && (
            <p className="card-line">
              가장 많이 달라진 동: <b>{g.place.most.dong.name}</b> {n0(g.place.most.before)} → {n0(g.place.most.after)}
            </p>
          )}
          <div className="stack">
            <button className="btn black" disabled={g.pins.length >= 3 || g.busy} onClick={g.findBest}>
              {g.busy ? '찾는 중…' : g.pins.length >= 3 ? '세 곳을 모두 놓았어요' : '가장 좋은 자리 찾기'}
            </button>
            <button className="btn gray" disabled={!g.pins.length && !g.removed.length} onClick={() => { g.setPins([]); g.setRemoved([]) }}>모두 지우기</button>
          </div>
          <p className="tiny">가장 좋은 자리는 강서구 안을 130m 간격으로 훑어 합이 가장 많이 줄어드는 곳이에요. 누를 때마다 그다음으로 좋은 자리를 놓아요. 거리는 동 중심점에서 잰 직선거리라 동 가운데 쪽이 유리하게 나와요.</p>
        </>
      )}
    </div>
  )
}
