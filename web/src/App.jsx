import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import MapView from './MapView'
import Sheet from './Sheet'
import Result from './Result'
import { Helper, Menu, ConfirmReset, SiteCard, InfoCard, Intro } from './Overlays'
import { GovPanel, GovLayer, useGov } from './Gov'
import { Logo, SiteMarker, MarketMarker, Y, BLACK } from './icons'
import {
  APP, DONGS, DONG_BY_CODE, GUS, MARKETS, SITES, SITE_BY_ID, GANGSEO_BBOX, SEOUL_BBOX,
  bboxOfPoints, bboxOfRings, dongAt, fmtDist, proj, ringsPath,
} from './lib/geo'
import {
  QUESTIONS, answerChips, computePlan, currentMeal, DAY_FULL, MEAL_NAMES, headline, nextQuestion, questionList, todayIdx,
} from './lib/rules'
import { clearSaved, emptyWeek, loadSaved, save, sendRecord } from './lib/store'

const DONG_PATHS = Object.fromEntries(DONGS.map((d) => [d.code, ringsPath(d.rings)]))
const DONG_BBOX = Object.fromEntries(DONGS.map((d) => [d.code, bboxOfRings(d.rings)]))
const GU_PATHS = GUS.map((g) => ({ ...g, path: ringsPath(g.rings) }))
const DONG_ORDER = [...DONGS].sort((a, b) => a.name.localeCompare(b.name, 'ko'))

function useWide() {
  const [w, setW] = useState(window.innerWidth >= 900)
  useEffect(() => {
    const f = () => setW(window.innerWidth >= 900)
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  return w
}

export default function App() {
  const saved = useMemo(() => loadSaved(), [])
  const [screen, setScreen] = useState(saved ? 'result' : 'home')
  const [mode, setMode] = useState('self')
  const [nick, setNick] = useState(() => localStorage.getItem('dundun.nick') || '') // 이 폰에만
  const [dong, setDong] = useState(saved?.dong || null)
  const [origin, setOrigin] = useState(saved?.origin || null)
  const [answers, setAnswers] = useState(saved?.answers || {})
  const [status, setStatus] = useState(saved?.status || 'none') // none | applied | receiving | rejected
  const [applyDate, setApplyDate] = useState(saved?.applyDate || null)
  const [applySite, setApplySite] = useState(saved?.applySite || null)
  const [week, setWeek] = useState(saved?.week || emptyWeek())
  const [reopened, setReopened] = useState(!!saved)
  const [askDone, setAskDone] = useState(false)
  const [revealId, setRevealId] = useState(saved ? 0 : null)
  const [stage, setStage] = useState(saved ? 9 : 0)

  const [snap, setSnap] = useState('mid')
  const [sheetH, setSheetH] = useState(0)
  const [headH, setHeadH] = useState(180)
  const [moved, setMoved] = useState(false)
  const [toast, setToast] = useState(null)
  const [overlay, setOverlay] = useState(null)
  const [confirmDong, setConfirmDong] = useState(null)
  const [focus, setFocus] = useState(null) // 카드가 열렸을 때 지도가 그쪽으로
  const [govFrom, setGovFrom] = useState(null)
  const wide = useWide()
  const mapApi = useRef(null)
  const headRef = useRef(null)
  const toastTimer = useRef(null)
  const proxy = mode === 'proxy'
  const gov = useGov(screen === 'gov')

  const say = useCallback((msg) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2600)
  }, [])

  // ---------- 판정 ----------
  const plan = useMemo(() => {
    if (!origin || nextQuestion(answers)) return null
    return computePlan(answers, origin)
  }, [answers, origin])

  // 내 결과만 이 폰에 저장 (대신 찾은 결과는 저장 안 함)
  useEffect(() => {
    if (mode !== 'self' || screen !== 'result' || !plan) return
    save({ answers, dong, origin, status, applyDate, applySite, week, savedAt: Date.now() })
  }, [mode, screen, plan, answers, dong, origin, status, applyDate, applySite, week])

  useLayoutEffect(() => {
    if (!headRef.current) return
    const ro = new ResizeObserver(() => setHeadH(headRef.current.getBoundingClientRect().height))
    ro.observe(headRef.current)
    return () => ro.disconnect()
  }, [])

  // ---------- 지도 목표 ----------
  const target = useMemo(() => {
    if (focus) return focus
    if (screen === 'home') return { key: 'seoul', bbox: SEOUL_BBOX }
    if (screen === 'pick' || screen === 'gov') return { key: screen + 'gs', bbox: GANGSEO_BBOX }
    if ((screen === 'q' || screen === 'confirm') && dong) {
      const b = DONG_BBOX[dong]
      const pts = [[b[0], b[1]], [b[2], b[3]]]
      if (origin) pts.push([origin.x, origin.y])
      // 답을 누를 때마다 지도가 조금씩 물러나 결과 장면으로 이어진다
      const step = screen === 'q' ? Object.keys(answers).length : 0
      return { key: 'dong' + dong + (origin ? origin.x : '') + '-' + step, bbox: bboxOfPoints(pts, 120 + step * 220), dur: step ? 700 : 900 }
    }
    if ((screen === 'reveal' || screen === 'result') && plan && origin) {
      const r = plan.travel.radius
      const pts = [[origin.x - r, origin.y - r], [origin.x + r, origin.y + r], ...plan.near3.map((s) => s.xy)]
      return { key: 'res' + origin.x + origin.y + r, bbox: bboxOfPoints(pts, r > 1000 ? 260 : 160) }
    }
    return { key: 'gs', bbox: GANGSEO_BBOX }
  }, [screen, dong, origin, plan, focus, answers])

  const insets = useMemo(() => {
    if (screen === 'gov' && wide) return { top: 120, bottom: 16, left: 16, right: 536 }
    return { top: headH + 8, bottom: sheetH + 12, left: 12, right: 12 }
  }, [screen, wide, headH, sheetH])

  // ---------- 흐름 ----------
  const resetFlow = () => {
    setDong(null)
    setOrigin(null)
    setAnswers({})
    setStatus('none')
    setApplyDate(null)
    setApplySite(null)
    setWeek(emptyWeek())
    setReopened(false)
    setAskDone(false)
    setFocus(null)
    setOverlay(null)
  }

  const goHome = () => {
    resetFlow()
    setMode('self')
    setScreen('home')
    setSnap('mid')
  }
  const startSelf = () => {
    resetFlow()
    setMode('self')
    setScreen('pick')
    setSnap('mid')
  }
  const startProxy = () => {
    resetFlow()
    setMode('proxy')
    setScreen('pick')
    setSnap('mid')
  }
  const backToMine = () => {
    const s = loadSaved()
    resetFlow()
    setMode('self')
    if (s) {
      setDong(s.dong); setOrigin(s.origin); setAnswers(s.answers); setStatus(s.status || 'none')
      setApplyDate(s.applyDate || null); setApplySite(s.applySite || null); setWeek(s.week)
      setReopened(true); setStage(9); setRevealId(0); setScreen('result')
    } else setScreen('home')
    setSnap('mid')
  }

  const chooseOrigin = (d, xy) => {
    const [x, y] = xy
    const [lon, lat] = [APP.meta.proj.lon0 + x / APP.meta.proj.kx, APP.meta.proj.lat0 - y / APP.meta.proj.ky]
    setDong(d.code)
    setOrigin({ x, y, lat, lon })
    setAnswers({})
    setScreen('q')
    setSnap('mid')
  }

  const onPickName = (d) => chooseOrigin(d, d.xy)

  const onLocate = () => {
    if (!navigator.geolocation) {
      say('이 폰에서는 위치를 못 찾아요. 지도에서 골라 주세요.')
      return
    }
    say('위치를 찾고 있어요')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords
        const [x, y] = proj(lon, lat)
        const d = dongAt(x, y)
        setToast(null)
        if (!d) {
          setConfirmDong({ outside: true })
          setScreen('confirm')
          return
        }
        setDong(d.code)
        setOrigin({ x, y, lat, lon })
        setConfirmDong({ code: d.code })
        setScreen('confirm')
      },
      () => say('위치를 못 찾았어요. 지도를 누르거나 동 이름을 골라 주세요.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }

  const answer = (key, v) => {
    const next = { ...answers, [key]: v }
    // 앞 답이 바뀌면 건너뛰는 질문 답은 지운다
    if (key === 'age' || key === 'reg') {
      const list = questionList(next)
      for (const k of ['alone', 'move']) if (!list.includes(k)) delete next[k]
    }
    setAnswers(next)
    if (!nextQuestion(next)) startReveal(next)
  }

  const prevQuestion = () => {
    const list = questionList(answers)
    const answered = list.filter((k) => answers[k] != null)
    if (!answered.length) {
      setScreen('pick')
      setDong(null)
      setOrigin(null)
      return
    }
    const last = answered[answered.length - 1]
    const next = { ...answers }
    delete next[last]
    setAnswers(next)
  }

  // ---------- 결과가 펼쳐지는 장면 ----------
  const timers = useRef([])
  const startReveal = (a) => {
    timers.current.forEach(clearTimeout)
    setScreen('reveal')
    setSnap('min')
    setStage(0)
    setRevealId(Date.now())
    const seq = [
      [950, 1], // 원이 퍼짐
      [1800, 2], // 첫째 급식소
      [2150, 3],
      [2500, 4],
      [2900, 5], // 거리 표시 + 제목
      [3900, 6], // 아래 창이 다시 올라옴
    ]
    seq.forEach(([t, s]) =>
      timers.current.push(
        setTimeout(() => {
          setStage(s)
          if (s === 6) {
            setScreen('result')
            setSnap('mid')
          }
        }, t),
      ),
    )
    // 기록: 누군지는 안 보내고 동·요일·끼니·종류만
    const pr = mode === 'proxy'
    sendRecord(dong, '찾아봄', { proxy: pr })
    if (a.alone === true) sendRecord(dong, '혼자 삶', { proxy: pr })
    if (a.move === 'home') sendRecord(dong, '나가기 어려움', { proxy: pr })
    if (a.reg === 'basic') sendRecord(dong, '수급', { proxy: pr })
    if (a.reg === 'near') sendRecord(dong, '차상위', { proxy: pr })
  }
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  // ---------- 지도 누르기 ----------
  const onMapClick = (x, y) => {
    if (screen === 'home') {
      // 구는 각자 onClick에서 처리. 바깥 누름은 무시
      return
    }
    if (screen === 'pick') {
      const d = dongAt(x, y)
      if (!d) {
        say('강서구 안을 눌러 주세요')
        return
      }
      chooseOrigin(d, [x, y])
      return
    }
    if (screen === 'gov') gov.onMapClick(x, y)
  }

  const onGuClick = (e, g) => {
    if (screen !== 'home') return
    e.stopPropagation()
    if (g.name === '강서구') startSelf()
    else say(`${g.name}는 아직 준비 중이에요. 강서구부터 시작했어요.`)
  }

  const openSite = (s) => {
    setOverlay({ type: 'site', id: s.id })
    const pts = [s.xy]
    if (origin) pts.push([origin.x, origin.y])
    setFocus({ key: 'site' + s.id, bbox: bboxOfPoints(pts, 260) })
  }
  const openInfo = (kind) => {
    setOverlay({ type: kind })
    if (kind === 'market') {
      const pts = MARKETS.map((m) => m.xy)
      if (origin) pts.push([origin.x, origin.y])
      setFocus({ key: 'mk', bbox: bboxOfPoints(pts, 300) })
    }
  }
  const closeOverlay = () => {
    setOverlay(null)
    setFocus(null)
  }

  const enterGov = () => {
    setGovFrom({ screen, snap })
    setOverlay(null)
    setFocus(null)
    setScreen('gov')
    setSnap('mid')
  }
  const exitGov = () => {
    setScreen(govFrom?.screen === 'gov' ? 'home' : govFrom?.screen || 'home')
    setSnap(govFrom?.snap || 'mid')
  }

  const resetConditions = () => {
    clearSaved()
    const keepDong = dong
    resetFlow()
    setMode('self')
    setScreen('pick')
    setSnap('mid')
    void keepDong
  }

  // ---------- 헤더 문구 ----------
  const dongName = dong ? DONG_BY_CODE[dong].name : ''
  let title = ''
  let sub = ''
  if (screen === 'home') {
    title = '이번 주,\n어디서 식사하실까요?'
    sub = nick ? `${nick}님, 강서구에서 식사할 수 있는 곳을 알려드려요` : '강서구에서 식사할 수 있는 곳을 알려드려요'
  } else if (screen === 'pick') {
    title = proxy ? '그분은 어디 사세요?' : '어디 사세요?'
    sub = proxy ? '대신 찾은 결과는 이 폰에 저장하지 않아요' : '지도에서 집 위치를 눌러요'
  } else if (screen === 'confirm') {
    if (confirmDong?.outside) {
      title = '아직 준비 중이에요'
      sub = '강서구만 돼요'
    } else {
      title = `${DONG_BY_CODE[confirmDong.code].name}에 사세요?`
      sub = '지금 계신 곳으로 찾았어요'
    }
  } else if (screen === 'q') {
    title = dongName
    sub = answerChips(answers) || (proxy ? '그분 이야기를 들려주세요' : '몇 가지만 여쭐게요')
  } else if (screen === 'reveal') {
    title = stage >= 5 && plan ? `가장 가까운 곳 ${fmtDist(plan.nearest.dist)}` : dongName
    sub = stage >= 5 ? '직선거리예요' : answerChips(answers)
  } else if (screen === 'result' && plan) {
    const h = headline(plan, status)
    if (reopened && !proxy) {
      title = `오늘 ${MEAL_NAMES[currentMeal()]}, ${h}`
      sub = `${DAY_FULL[todayIdx()]} · ${dongName}`
    } else {
      title = `${dongName}, ${h}`
      sub = answerChips(answers)
    }
  } else if (screen === 'gov') {
    title = '강서구 현황'
    sub = '구청 화면 · 공공데이터와 앱 기록'
  }

  const showGovBtn = screen !== 'q' && screen !== 'reveal' && screen !== 'confirm' && screen !== 'gov'
  const showMenu = screen === 'result'
  const sel = (screen === 'q' || screen === 'confirm' || screen === 'reveal' || screen === 'result') && dong

  // ---------- 지도 그리기 ----------
  const render = (s) => {
    const fs = 13 * s
    const showDongLabels = s < 30
    const inResult = (screen === 'reveal' || screen === 'result') && plan
    const top3 = inResult ? plan.near3 : []
    const top3ids = new Set(top3.map((t) => t.id))
    return (
      <>
        {/* 서울 25개 구 */}
        <g className={'gus' + (screen === 'home' ? '' : ' faded')}>
          {GU_PATHS.map((g) => (
            <path
              key={g.name}
              d={g.path}
              className={'gu' + (g.name === '강서구' ? ' gs' : '')}
              fill={g.name === '강서구' ? (screen === 'home' ? Y : 'none') : '#F3F4F6'}
              stroke={g.name === '강서구' && screen === 'home' ? Y : '#C9CDD2'}
              strokeWidth={1.2 * s}
              onClick={(e) => onGuClick(e, g)}
            />
          ))}
          {screen === 'home' &&
            GU_PATHS.map((g) => (
              <text
                key={g.name + 't'}
                x={g.label[0]}
                y={g.label[1]}
                fontSize={(g.name === '강서구' ? 15 : 12) * s}
                className={'gu-label' + (g.name === '강서구' ? ' strong' : '')}
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {g.name}
              </text>
            ))}
        </g>

        {/* 강서구 20개 동 */}
        {screen === 'gov' ? (
          <GovLayer gov={gov} s={s} paths={DONG_PATHS} />
        ) : (
          <g className={'dongs' + (screen === 'home' ? ' hidden' : '')}>
            {DONGS.map((d) => (
              <path
                key={d.code}
                d={DONG_PATHS[d.code]}
                fill={sel === d.code ? Y : '#F8F9FA'}
                stroke={sel === d.code ? BLACK : '#BFC5CC'}
                strokeWidth={(sel === d.code ? 2.2 : 1) * s}
                className={sel === d.code ? 'dong sel' : 'dong'}
              />
            ))}
            {sel && (
              <path d={DONG_PATHS[sel]} fill="none" stroke={BLACK} strokeWidth={2.2 * s} pointerEvents="none" />
            )}
            {showDongLabels &&
              DONGS.map((d) => (
                <text
                  key={d.code + 't'}
                  x={d.xy[0]}
                  y={d.xy[1] + (sel === d.code && origin && Math.hypot(origin.x - d.xy[0], origin.y - d.xy[1]) < 30 * s ? -26 * s : 0)}
                  fontSize={s > 14 ? 10.5 * s : fs}
                  className={'dong-label' + (sel === d.code ? ' strong' : '')}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  pointerEvents="none"
                >
                  {d.name}
                </text>
              ))}
          </g>
        )}

        {/* 결과: 점선 원 */}
        {inResult && stage >= 1 && (
          <g transform={`translate(${origin.x} ${origin.y})`} pointerEvents="none">
            <g className="grow" key={'c' + revealId}>
              <circle r={plan.travel.radius} fill="rgba(255,212,59,0.22)" stroke={BLACK} strokeWidth={2 * s} strokeDasharray={`${7 * s} ${6 * s}`} />
            </g>
            <text y={-plan.travel.radius - 10 * s} fontSize={13 * s} className="map-tag" textAnchor="middle">
              {plan.travel.label}
            </text>
          </g>
        )}

        {/* 급식소 */}
        {screen !== 'home' && screen !== 'gov' &&
          SITES.map((site) => {
            if (top3ids.has(site.id)) return null
            return inResult ? (
              <g key={site.id} transform={`translate(${site.xy[0]} ${site.xy[1]}) scale(${s})`} className="tap" onClick={(e) => { e.stopPropagation(); openSite(site) }}>
                <circle r={18} fill="transparent" />
                <SiteMarker r={10} dim />
              </g>
            ) : (
              <circle key={site.id} cx={site.xy[0]} cy={site.xy[1]} r={5 * s} fill="#A9B0B8" pointerEvents="none" />
            )
          })}

        {/* 푸드마켓 */}
        {inResult && stage >= 5 &&
          MARKETS.map((m) => (
            <g key={m.id} transform={`translate(${m.xy[0]} ${m.xy[1]}) scale(${s})`} className="tap pop-in" onClick={(e) => { e.stopPropagation(); openInfo('market') }}>
              <MarketMarker r={15} />
              <text y={30} fontSize={12} className="map-tag" textAnchor="middle">푸드마켓</text>
            </g>
          ))}

        {/* 출발점과 가까운 세 곳을 잇는 선 */}
        {inResult &&
          top3.map((site, i) =>
            stage >= 2 + i ? (
              <line
                key={'l' + site.id + revealId}
                x1={origin.x}
                y1={origin.y}
                x2={site.xy[0]}
                y2={site.xy[1]}
                stroke={BLACK}
                strokeWidth={2.4 * s}
                pathLength="1"
                className="draw"
                pointerEvents="none"
              />
            ) : null,
          )}
        {inResult &&
          top3.map((site, i) =>
            stage >= 2 + i ? (
              <g key={site.id + 'm'} transform={`translate(${site.xy[0]} ${site.xy[1]}) scale(${s})`} className="tap" onClick={(e) => { e.stopPropagation(); openSite(site) }}>
                <g className="pop" key={revealId}>
                  <SiteMarker r={17} />
                </g>
              </g>
            ) : null,
          )}

        {/* 출발점 */}
        {origin && screen !== 'home' && screen !== 'pick' && screen !== 'gov' && !(screen === 'confirm' && confirmDong?.outside) && (
          <g transform={`translate(${origin.x} ${origin.y}) scale(${s})`} pointerEvents="none">
            <circle r={13} fill="#fff" />
            <circle r={9} fill={BLACK} />
          </g>
        )}
        {/* 가장 가까운 곳 거리: 선 가운데 */}
        {inResult && stage >= 5 && (
          <g
            transform={`translate(${origin.x + (top3[0].xy[0] - origin.x) * 0.55} ${origin.y + (top3[0].xy[1] - origin.y) * 0.55}) scale(${s}) translate(0 -16)`}
            className="pop-in"
            pointerEvents="none"
          >
            <rect x={-32} y={-12} width={64} height={24} rx={12} fill="#fff" stroke={BLACK} strokeWidth={1.6} />
            <text y={5} fontSize={13.5} fontWeight={800} textAnchor="middle" fill={BLACK}>
              {fmtDist(top3[0].dist)}
            </text>
          </g>
        )}

      </>
    )
  }

  // ---------- 아래 창 내용 ----------
  let sheet = null
  if (screen === 'home') {
    sheet = (
      <div className="stack">
        <p className="q-title">누구의 식사를 찾으세요?</p>
        <button className="btn black" onClick={startSelf}>나의 식사</button>
        <button className="btn gray" onClick={startProxy}>다른 어르신 도와드리기</button>
      </div>
    )
  } else if (screen === 'pick') {
    sheet = (
      <div className="stack">
        {!proxy && (
          <button className="btn yellow" onClick={onLocate}>내 위치로 찾기</button>
        )}
        <p className="label">이름으로 골라도 돼요</p>
        <div className="pills-scroll" onPointerDown={(e) => e.stopPropagation()}>
          {DONG_ORDER.map((d) => (
            <button key={d.code} className="pill" onClick={() => onPickName(d)}>
              {d.name}
            </button>
          ))}
        </div>
        <button className="btn ghost" onClick={goHome}>처음으로</button>
      </div>
    )
  } else if (screen === 'confirm') {
    sheet = confirmDong?.outside ? (
      <div className="stack">
        <p className="q-title">해당 지역은 아직 준비 중이에요. 강서구만 돼요.</p>
        <button className="btn black" onClick={() => { setOrigin(null); setDong(null); setScreen('pick') }}>지도에서 고를게요</button>
      </div>
    ) : (
      <div className="stack">
        <button className="btn black" onClick={() => { setAnswers({}); setScreen('q') }}>네, 맞아요</button>
        <button className="btn gray" onClick={() => { setOrigin(null); setDong(null); setScreen('pick') }}>아니요, 다시 고를게요</button>
      </div>
    )
  } else if (screen === 'q') {
    const qk = nextQuestion(answers)
    const list = questionList(answers)
    const q = qk && QUESTIONS[qk]
    if (q)
      sheet = (
        <div className="stack" key={qk}>
          <div className="progress">
            {list.map((k) => (
              <span key={k} className={answers[k] != null || k === qk ? 'on' : ''} />
            ))}
          </div>
          <p className="q-title">{proxy ? q.proxy : q.self}</p>
          {q.hint && <p className="hint">{q.hint}</p>}
          {q.options.map((o) => (
            <button key={String(o.v)} className="btn answer" onClick={() => answer(qk, o.v)}>
              {proxy ? o.proxy : o.self}
            </button>
          ))}
          <button className="link" onClick={prevQuestion}>이전으로</button>
        </div>
      )
  } else if (screen === 'reveal') {
    sheet = <div className="reveal-wait" />
  } else if (screen === 'result' && plan) {
    sheet = (
      <Result
        key={revealId}
        plan={plan}
        answers={answers}
        dong={dong}
        proxy={proxy}
        status={status}
        setStatus={setStatus}
        applyDate={applyDate}
        setApplyDate={setApplyDate}
        applySite={applySite}
        week={week}
        setWeek={setWeek}
        reopened={reopened && !proxy}
        askDone={askDone}
        setAskDone={setAskDone}
        setSnap={setSnap}
        openSite={openSite}
        openInfo={openInfo}
        openHelper={() => setOverlay({ type: 'helper' })}
        say={say}
      />
    )
  } else if (screen === 'gov') {
    sheet = <GovPanel gov={gov} wide={wide} />
  }

  const ov = overlay
  return (
    <div className={'app' + (screen === 'gov' ? ' gov' : '')}>
      <MapView
        target={target}
        insets={insets}
        onMapClick={onMapClick}
        onMovedChange={setMoved}
        render={render}
        apiRef={mapApi}
      />

      <header className="head" ref={headRef}>
        <div className="head-row">
          <button className="brand" onClick={screen === 'gov' ? exitGov : undefined} tabIndex={screen === 'gov' ? 0 : -1} style={{ pointerEvents: screen === 'gov' ? 'auto' : 'none' }}>
            <Logo />
            <span>든든한끼</span>
          </button>
          <div className="head-btns">
            {showMenu && (
              <button className="chip-btn" onClick={() => setOverlay({ type: 'menu' })}>메뉴</button>
            )}
            {showGovBtn && (
              <button className="chip-btn" onClick={enterGov}>구청 화면</button>
            )}
            {screen === 'gov' && (
              <button className="chip-btn" onClick={exitGov}>나가기</button>
            )}
          </div>
        </div>
        <h1 className="title" key={title}>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </header>

      {moved && screen !== 'reveal' && (
        <button
          className="recenter"
          style={screen === 'gov' && wide ? { bottom: 24, left: 'calc((100% - 520px) / 2)' } : { bottom: sheetH + 14 }}
          onClick={() => {
            mapApi.current?.recenter()
          }}
        >
          지도 제자리로
        </button>
      )}

      <Sheet
        snap={snap}
        onSnap={setSnap}
        onHeight={setSheetH}
        contentKey={screen + (nextQuestion(answers) || '')}
        wide={screen === 'gov' && wide}
        maxMid={0.62}
      >
        {sheet}
      </Sheet>

      {toast && <div className="toast" key={toast}>{toast}</div>}

      {!nick && (
        <Intro
          onStart={(n) => {
            try { localStorage.setItem('dundun.nick', n) } catch { /* 저장 못 해도 계속 */ }
            setNick(n)
          }}
        />
      )}

      {ov?.type === 'site' && (
        <SiteCard
          site={SITE_BY_ID[ov.id]}
          origin={origin}
          answers={answers}
          dong={dong}
          proxy={proxy}
          onClose={closeOverlay}
          say={say}
          onApply={
            screen === 'result' && plan && plan.kind === 'site' && plan.near3.some((x) => x.id === ov.id)
              ? () => setOverlay({ type: 'helper', site: ov.id })
              : null
          }
        />
      )}
      {ov && ['market', 'justdream', 'voucher', 'childcard'].includes(ov.type) && (
        <InfoCard kind={ov.type} origin={origin} answers={answers} dong={dong} onClose={closeOverlay} />
      )}
      {ov?.type === 'helper' && plan && (
        <Helper
          plan={plan}
          answers={answers}
          dongName={dongName}
          proxy={proxy}
          initialSite={ov.site || applySite}
          onClose={() => setOverlay(null)}
          onApplied={(siteId) => {
            const today = new Date().toISOString()
            setStatus('applied')
            setApplyDate(today)
            setApplySite(siteId)
            setAskDone(true)
            sendRecord(dong, '신청함', { proxy })
            sendRecord(dong, '기다리는 중', { proxy })
            setOverlay(null)
            say('신청한 날을 남겨 두었어요')
          }}
        />
      )}
      {ov?.type === 'menu' && plan && (
        <Menu
          proxy={proxy}
          onClose={() => setOverlay(null)}
          onProxy={startProxy}
          onReset={() => setOverlay({ type: 'confirmReset' })}
          onMine={backToMine}
        />
      )}
      {ov?.type === 'confirmReset' && (
        <ConfirmReset onCancel={() => setOverlay(null)} onOk={resetConditions} />
      )}

      <p className="attrib">{APP.meta.attribution}</p>
    </div>
  )
}
