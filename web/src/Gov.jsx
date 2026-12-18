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
const METRIC_LABEL = Object.fromEntries(METRICS)
const RECORD_KIND = { delivery: '나가기 어려움', waiting: '기다리는 중', missed: '못 먹었어요' }
const GRAYS = ['#F4F5F7', '#DDE0E4', '#C3C8CE', '#A3AAB2', '#7D858F']
const n0 = (v) => Math.round(v).toLocaleString('ko-KR')
const shortName = (n) => n.replace('종합사회복지관', '복지관').replace('어르신복지센터', '복지센터').replace('강서구립', '').replace('서울시립', '').replace('서울시', '')

/** 지표 하나 계산. 동별 값(rows)과 요약 */
function computeView(metric, { sites, basis, radius, slot, stats }) {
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
  const rows = DONGS.map((d) => ({ dong: d, value: (real[d.code] || 0) + (sample[d.code] || 0) }))
  const realTotal = Object.values(real).reduce((a, b) => a + b, 0)
  const sampleTotal = Object.values(sample).reduce((a, b) => a + b, 0)
  return { rows, total: sum(rows), unit: '건', realTotal, sampleTotal, kind }
}

export function useGov(active) {
  const [tab, setTab] = useState('status')
  const [metric, setMetric] = useState('far')
  const [basis, setBasis] = useState('recipients')
  const [radius, setRadius] = useState(700)
  const [slot, setSlot] = useState('lunch')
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

  const baseSites = useMemo(() => SITES.filter((s) => !removed.includes(s.id)), [removed])
  const pinSites = useMemo(() => pins.map((p, i) => pinSite(p, i)), [pins])
  const sites = useMemo(() => [...baseSites, ...pinSites], [baseSites, pinSites])
  const ctx = { sites, basis, radius, slot, stats }

  // 여섯 지표를 한 번에 (카드용)
  const all = useMemo(
    () => Object.fromEntries(METRICS.map(([k]) => [k, computeView(k, ctx)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sites, basis, radius, slot, stats],
  )
  const shown = tab === 'place' ? 'far' : metric // 놓아 보기에서는 '먼 곳'으로 칠한다
  const view = all[shown]

  const ranked = useMemo(() => [...view.rows].sort((a, b) => b.value - a.value), [view])
  const scale = useMemo(() => {
    const vals = view.rows.map((r) => r.value)
    const max = Math.max(...vals)
    const min = Math.min(...vals)
    const m = {}
    for (const r of view.rows) {
      const t = max > min ? (r.value - min) / (max - min) : 0
      m[r.dong.code] = max === 0 ? 0 : Math.min(4, Math.floor(t * 4.999))
    }
    return { m, min, max }
  }, [view])

  // 놓아 보기
  const place = useMemo(() => {
    const baseRows = farByDong(SITES, basis)
    const baseline = sum(baseRows)
    const beforePins = sum(farByDong(baseSites, basis))
    const effects = []
    let prev = beforePins
    for (let i = 0; i < pinSites.length; i++) {
      const t = sum(farByDong([...baseSites, ...pinSites.slice(0, i + 1)], basis))
      effects.push(prev - t)
      prev = t
    }
    const curRows = farByDong(sites, basis)
    const changes = curRows
      .map((r, i) => ({ dong: r.dong, before: baseRows[i].value, after: r.value, delta: r.value - baseRows[i].value }))
      .filter((c) => Math.abs(c.delta) > 0.5)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    return { baseline, current: prev, effects, changes, pct: baseline ? ((baseline - prev) / baseline) * 100 : 0 }
  }, [basis, baseSites, pinSites, sites])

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
      if (d && pins.length < 3) setPins([...pins, [x, y]])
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
    if (pins.length >= 3) return
    setBusy(true)
    setTimeout(() => {
      const b = bestSpot(sites, basis, pins)
      if (b) setPins((p) => [...p, b.xy])
      setBusy(false)
    }, 30)
  }

  return {
    tab, setTab, metric, setMetric, shown, basis, setBasis, radius, setRadius, slot, setSlot,
    removed, setRemoved, pins, setPins, selDong, setSelDong, cmpDong, setCmpDong, comparing, setComparing,
    selSite, setSelSite, hover, setHover, pickDong, stats, statsErr, all, view, ranked, scale, place, sites,
    onMapClick, onSiteClick, findBest, busy,
  }
}

// ---------- 지도 층 ----------
export function GovLayer({ gov, s, paths }) {
  const hi = new Set([gov.selDong, gov.cmpDong, gov.hover].filter(Boolean))
  return (
    <g>
      {DONGS.map((d) => (
        <path key={d.code} d={paths[d.code]} fill={GRAYS[gov.scale.m[d.code] ?? 0]} stroke="#fff" strokeWidth={1.2 * s} className="dong gov-dong" />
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
        const off = gov.removed.includes(site.id)
        return (
          <g key={site.id} transform={`translate(${site.xy[0]} ${site.xy[1]}) scale(${s})`} className="tap" onClick={(e) => { e.stopPropagation(); gov.onSiteClick(site) }}>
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

// ---------- 패널 ----------
function Toggle({ value, options, onChange, small }) {
  return (
    <div className={'seg' + (small ? ' sm' : '')}>
      {options.map(([v, label]) => (
        <button key={String(v)} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

function kpiText(k, v, g) {
  const b = BASIS[g.basis].label
  if (k === 'far') return { num: n0(v.total), unit: '명·km', sub: `${b} × 가까운 급식소 거리` }
  if (k === 'unreached')
    return {
      num: n0(v.total), unit: '명',
      sub: g.slot === 'lunch' ? `직선 ${fmtDist(g.radius)} 안에 없는 동 ${v.count}곳` : '저녁·일요일: 20개 동 전부',
    }
  if (k === 'crowded') return { num: n0(v.total), unit: '명', sub: v.top ? `${shortName(v.top.site.name)} 한 곳` : '-' }
  const sub = { delivery: '외출이 어렵다는 기록', waiting: '신청하고 기다리는 기록', missed: '못 먹었다는 기록' }[k]
  return { num: n0(v.total), unit: '건', sub, sample: v.sampleTotal > 0 }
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
        <dt>{METRIC_LABEL[gov.shown]} 순위</dt><dd>{rank}위 / 20</dd>
      </dl>
      {d.wide && <p className="tiny">면적이 넓은 동이라 중심점에서 잰 거리가 실제와 다를 수 있어요.</p>}
    </div>
  )
}

function Legend({ g, unit }) {
  return (
    <div className="legend-row">
      <span>지도 색</span>
      <span className="legend-swatches">
        {GRAYS.map((c) => <i key={c} style={{ background: c }} />)}
      </span>
      <span className="legend-range">{n0(g.scale.min)} → {n0(g.scale.max)}{unit}</span>
    </div>
  )
}

export function GovPanel({ gov }) {
  const g = gov
  const v = g.view
  const isRecord = !!RECORD_KIND[g.shown]
  const site = g.selSite ? SITES.find((s) => s.id === g.selSite) : null
  const siteLoad = site ? loadBySite(g.sites, g.basis).find((l) => l.site.id === site.id) : null
  const max = Math.max(1, ...g.ranked.map((r) => r.value))

  return (
    <div className="gov-panel">
      <Toggle value={g.tab} options={[['status', '현황 보기'], ['place', '급식소 놓아 보기']]} onChange={(t) => { g.setTab(t); g.setSelDong(null); g.setCmpDong(null); g.setSelSite(null) }} />

      {g.tab === 'status' && (
        <>
          {/* 여섯 지표를 한눈에 */}
          <div className="kpis">
            {METRICS.map(([k, label]) => {
              const t = kpiText(k, g.all[k], g)
              return (
                <button key={k} className={'kpi' + (g.metric === k ? ' on' : '')} onClick={() => { g.setMetric(k); g.setSelSite(null) }}>
                  <span className="kpi-label">{label}{t.sample && <em> 예시 포함</em>}</span>
                  <span className="kpi-num">{t.num}<small>{t.unit}</small></span>
                  <span className="kpi-sub">{t.sub}</span>
                </button>
              )
            })}
          </div>

          {/* 지금 고른 지표의 조건 */}
          <div className="gov-controls">
            {(g.metric === 'far' || g.metric === 'unreached' || g.metric === 'crowded') && (
              <Toggle small value={g.basis} options={[['recipients', '수급자 기준'], ['age65', '65세 이상 기준']]} onChange={g.setBasis} />
            )}
            {g.metric === 'unreached' && (
              <div className="row-2">
                <Toggle small value={g.radius} options={[[700, '700m'], [1500, '1.5km'], [2000, '2km']]} onChange={g.setRadius} />
                <Toggle small value={g.slot} options={[['lunch', '월~토 점심'], ['evening', '저녁·일요일']]} onChange={g.setSlot} />
              </div>
            )}
            {isRecord && (
              g.statsErr ? <p className="warn">기록을 불러오지 못했어요.</p> : (
                <p className="warn">
                  {v.sampleTotal > 0 ? `예시 데이터예요. 실제 기록 ${n0(v.realTotal)}건 + 예시 ${n0(v.sampleTotal)}건` : `실제 앱 기록 ${n0(v.realTotal)}건이에요. 예시 데이터는 없어요.`}
                  {g.stats?.source === 'local' ? ' (서버 없이 연 파일이라 이 브라우저의 기록만 세요)' : ''}
                </p>
              )
            )}
          </div>

          {/* 고른 동·급식소 */}
          {g.selDong && (
            <div className="gov-card detail">
              <div className={g.cmpDong ? 'compare' : ''}>
                <DongFacts code={g.selDong} gov={g} />
                {g.cmpDong && <DongFacts code={g.cmpDong} gov={g} />}
              </div>
              <div className="row-btns">
                {!g.cmpDong ? (
                  <button className={'btn sm ' + (g.comparing ? 'yellow' : 'gray')} onClick={() => g.setComparing(!g.comparing)}>
                    {g.comparing ? '비교할 동을 지도나 표에서 눌러요' : '다른 동과 비교하기'}
                  </button>
                ) : (
                  <button className="btn sm gray" onClick={() => g.setCmpDong(null)}>비교 닫기</button>
                )}
                <button className="btn sm gray" onClick={() => { g.setSelDong(null); g.setCmpDong(null); g.setComparing(false) }}>닫기</button>
              </div>
            </div>
          )}
          {site && siteLoad && (
            <div className="gov-card detail">
              <p className="facts-name">{site.name}</p>
              <p className="card-line">맡는 {BASIS[g.basis].label}: <b>{n0(siteLoad.value)}명</b></p>
              <p className="card-muted">맡는 동: {siteLoad.dongs.map((d) => d.name).join(', ') || '없음'}</p>
              <div className="row-btns">
                <button className="btn sm black" onClick={() => { g.setTab('place'); g.setRemoved([...new Set([...g.removed, site.id])]); g.setSelSite(null) }}>
                  이 급식소가 없다면
                </button>
                <button className="btn sm gray" onClick={() => g.setSelSite(null)}>닫기</button>
              </div>
            </div>
          )}

          {/* 전체 순위표 */}
          <div className="table-head">
            <p className="label">{g.metric === 'crowded' ? '급식소별로 맡는 사람' : `동별 순위 · ${METRIC_LABEL[g.metric]}`}</p>
            {g.metric !== 'crowded' && <Legend g={g} unit={v.unit === '명·km' ? '' : v.unit} />}
          </div>
          {g.metric === 'crowded' ? (
            <table className="rank">
              <thead><tr><th className="l">#</th><th className="l">급식소</th><th>맡는 {BASIS[g.basis].label}</th><th>동</th></tr></thead>
              <tbody>
                {v.load.map((l, i) => (
                  <tr key={l.site.id} className={g.selSite === l.site.id ? 'sel' : ''} onClick={() => g.onSiteClick(l.site)}>
                    <td>{i + 1}</td>
                    <td className="name">{shortName(l.site.name)}</td>
                    <td className="barcell"><span className="mini"><span style={{ width: `${(l.value / Math.max(1, v.load[0].value)) * 100}%` }} /></span><b>{n0(l.value)}</b></td>
                    <td>{l.dongs.length}곳</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="rank">
              <thead><tr><th className="l">#</th><th className="l">동</th><th>{METRIC_LABEL[g.metric]}</th><th>수급자</th><th>65세+</th><th>가까운 곳</th></tr></thead>
              <tbody>
                {g.ranked.map((r, i) => {
                  const n = nearestOf(r.dong, g.sites)
                  return (
                    <tr
                      key={r.dong.code}
                      className={(g.selDong === r.dong.code || g.cmpDong === r.dong.code ? 'sel' : '') + (r.value === 0 ? ' zero' : '')}
                      onClick={() => g.pickDong(r.dong.code)}
                      onMouseEnter={() => g.setHover(r.dong.code)}
                      onMouseLeave={() => g.setHover(null)}
                    >
                      <td>{i + 1}</td>
                      <td className="name">{r.dong.name}</td>
                      <td className="barcell"><span className="mini"><span style={{ width: `${(r.value / max) * 100}%` }} /></span><b>{n0(r.value)}</b></td>
                      <td>{n0(r.dong.recipients)}</td>
                      <td>{n0(r.dong.age65)}</td>
                      <td>{n ? fmtDist(n.d) : '-'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          <p className="tiny">공공데이터 기준: 급식소 표준데이터(2026-02-06), 인구 2026년 3분기, 수급자 2025년. 거리는 동 중심점에서 잰 직선거리예요. 표의 줄이나 지도의 동·급식소를 누르면 자세히 보여요.</p>
        </>
      )}

      {g.tab === 'place' && (
        <>
          <p className="hint">지도를 누르면 그 자리에 급식소를 놓아 봐요. 세 곳까지 놓을 수 있어요. 원래 급식소를 누르면 없다고 치고 다시 계산해요.</p>
          <Toggle small value={g.basis} options={[['recipients', '수급자 기준'], ['age65', '65세 이상 기준']]} onChange={g.setBasis} />
          <div className="kpis two">
            <div className="kpi on static">
              <span className="kpi-label">구 전체 먼 곳 합</span>
              <span className="kpi-num">{n0(g.place.current)}<small>명·km</small></span>
              <span className="kpi-sub">원래 {n0(g.place.baseline)}</span>
            </div>
            <div className={'kpi static' + (g.place.pct < 0 ? ' worse' : '')}>
              <span className="kpi-label">달라진 정도</span>
              <span className="kpi-num">{g.place.pct >= 0 ? '−' : '+'}{Math.abs(g.place.pct).toFixed(1)}<small>%</small></span>
              <span className="kpi-sub">{g.place.pct >= 0 ? '줄었어요' : '늘었어요'}</span>
            </div>
          </div>
          {(g.pins.length > 0 || g.removed.length > 0) && (
            <div className="pin-list">
              {g.pins.map((p, i) => (
                <p key={i}><span className="pin-no">{i + 1}</span> 새 자리 {i + 1}: <b>{n0(g.place.effects[i])}</b> 명·km 줄임</p>
              ))}
              {g.removed.length > 0 && <p className="card-muted">없다고 친 급식소: {g.removed.map((id) => shortName(SITES.find((s) => s.id === id).name)).join(', ')}</p>}
            </div>
          )}
          <div className="row-btns">
            <button className="btn sm black" disabled={g.pins.length >= 3 || g.busy} onClick={g.findBest}>
              {g.busy ? '찾는 중…' : g.pins.length >= 3 ? '세 곳을 모두 놓았어요' : '가장 좋은 자리 찾기'}
            </button>
            <button className="btn sm gray" disabled={!g.pins.length && !g.removed.length} onClick={() => { g.setPins([]); g.setRemoved([]) }}>모두 지우기</button>
          </div>

          <div className="table-head">
            <p className="label">동별 변화 · 먼 곳</p>
            <Legend g={g} unit="" />
          </div>
          {g.place.changes.length ? (
            <table className="rank">
              <thead><tr><th className="l">동</th><th>전</th><th>후</th><th>변화</th></tr></thead>
              <tbody>
                {g.place.changes.map((c) => (
                  <tr key={c.dong.code} onMouseEnter={() => g.setHover(c.dong.code)} onMouseLeave={() => g.setHover(null)}>
                    <td className="name">{c.dong.name}</td>
                    <td>{n0(c.before)}</td>
                    <td>{n0(c.after)}</td>
                    <td className={c.delta < 0 ? 'down' : 'up'}>{c.delta < 0 ? '−' : '+'}{n0(Math.abs(c.delta))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="card-muted">아직 달라진 동이 없어요. 지도를 누르거나 가장 좋은 자리 찾기를 눌러 보세요.</p>
          )}
          <p className="tiny">가장 좋은 자리는 강서구 안을 130m 간격으로 훑어 합이 가장 많이 줄어드는 곳이에요. 누를 때마다 그다음으로 좋은 자리를 놓아요. 거리는 동 중심점에서 잰 직선거리라 동 가운데 쪽이 유리하게 나와요.</p>
        </>
      )}
    </div>
  )
}
