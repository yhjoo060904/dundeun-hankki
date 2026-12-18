import { useRef, useState } from 'react'
import { Bowl, BowlGlyph } from './icons'
import { fmtDist, SITE_BY_ID } from './lib/geo'
import {
  DAY_NAMES, MEAL_NAMES, cellInPlan, currentMeal, dateLabel, emptyReason, lightReason, priorityLine, siteWhen, todayIdx,
} from './lib/rules'
import { sendRecord } from './lib/store'

function makeIcs(site, day) {
  const now = new Date()
  const d = new Date(now)
  d.setDate(now.getDate() + (day - todayIdx(now)))
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  const t = (hm) => hm.replace(':', '') + '00'
  const stamp = now.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//dundun//KO', 'BEGIN:VEVENT',
    `UID:${ymd}-${site.id}@dundun`, `DTSTAMP:${stamp}`,
    `DTSTART;TZID=Asia/Seoul:${ymd}T${t(site.open)}`, `DTEND;TZID=Asia/Seoul:${ymd}T${t(site.close)}`,
    `SUMMARY:점심 · ${site.name}`, `LOCATION:${site.addr}`,
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:30분 뒤 점심이에요', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n')
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `든든한끼-${DAY_NAMES[day]}요일-점심.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export default function Result(props) {
  const {
    plan, answers, dong, proxy, status, setStatus, applyDate, setApplyDate, applySite, week, setWeek,
    reopened, askDone, setAskDone, animate, openSite, openInfo, openHelper, say,
  } = props
  const [cell, setCell] = useState(null)
  const [checkOpen, setCheckOpen] = useState(false)
  const [slide, setSlide] = useState(0)
  const [weekSeen, setWeekSeen] = useState(false)
  const slidesRef = useRef(null)
  const today = todayIdx()
  const cur = currentMeal()
  const receiving = status === 'receiving'
  const nearest = plan.nearest
  const applied = applySite ? SITE_BY_ID[applySite] : nearest

  const mark = (k, v) => setWeek({ ...week, marks: { ...week.marks, [k]: v } })
  const need = (k, day, meal) => {
    setWeek({ ...week, needs: { ...week.needs, [k]: true } })
    sendRecord(dong, '여기 필요해요', { proxy, day, meal })
    say('남겨 두었어요. 구청 화면에 모여요.')
  }

  // ---------- 다시 열었을 때 노란 카드 (질문 딱 하나) ----------
  let ask = null
  if (reopened && !askDone && plan.meals > 0) {
    if (status === 'none' || status === 'rejected') {
      ask = {
        q: `${nearest.name} 신청해 보셨어요?`,
        a: [
          ['신청했어요', () => { setStatus('applied'); setApplyDate(new Date().toISOString()); sendRecord(dong, '신청함'); sendRecord(dong, '기다리는 중') }],
          ['아직이요', () => {}],
        ],
      }
    } else if (status === 'applied') {
      ask = {
        q: `${dateLabel(applyDate)}에 한 신청, 연락 받으셨어요?`,
        a: [
          ['받고 있어요', () => setStatus('receiving')],
          ['아직 기다려요', () => sendRecord(dong, '기다리는 중')],
          ['안 됐어요', () => { setStatus('rejected'); sendRecord(dong, '안 됐어요') }],
        ],
      }
    } else if (receiving && cellInPlan(plan, today, 1)) {
      const k = `${today}-1`
      ask = {
        q: '오늘 다녀오셨어요?',
        a: [
          ['받았어요', () => mark(k, 'ate')],
          ['못 받았어요', () => { mark(k, 'missed'); sendRecord(dong, '못 먹었어요', { day: today, meal: 1 }) }],
          ['안 갔어요', () => mark(k, 'notgo')],
        ],
      }
    }
  }

  // ---------- 상태 알약 ----------
  let statusPill = null
  if (status === 'applied') statusPill = `${dateLabel(applyDate)} 신청 · 기다리는 중`
  else if (status === 'receiving') statusPill = '받고 있어요'
  else if (status === 'rejected') statusPill = '이번 신청은 안 됐어요'

  // ---------- 21칸 ----------
  let order = 0
  const cells = []
  for (let meal = 0; meal < 3; meal++) {
    const row = []
    for (let day = 0; day < 7; day++) {
      const inPlan = cellInPlan(plan, day, meal)
      const kind = inPlan ? (receiving ? 'full' : 'light') : 'empty'
      const k = `${day}-${meal}`
      const past = day < today || (day === today && meal < cur)
      const now = day === today && meal === cur
      row.push({ day, meal, kind, k, past, now, delay: inPlan && animate && weekSeen ? 120 + order++ * 110 : null })
    }
    cells.push(row)
  }

  const sel = cell && cells[cell.meal][cell.day]

  let panel = null
  if (sel) {
    const { day, meal, kind, k, past, now } = sel
    const when = `${DAY_NAMES[day]}요일 ${MEAL_NAMES[meal]}`
    const m = week.marks[k]
    if ((past || now) && !proxy) {
      panel = (
        <div className="cell-panel">
          <p><b>{when}</b>, 드셨어요?</p>
          <div className="row-btns">
            <button className={'btn sm' + (m === 'ate' ? ' black' : ' gray')} onClick={() => mark(k, 'ate')}>먹었어요</button>
            <button
              className={'btn sm' + (m === 'missed' ? ' orange' : ' gray')}
              onClick={() => {
                if (m !== 'missed') sendRecord(dong, '못 먹었어요', { day, meal })
                mark(k, 'missed')
              }}
            >
              못 먹었어요
            </button>
          </div>
          {m === 'missed' && kind === 'empty' && (
            week.needs[k] ? (
              <p className="muted">여기 필요해요를 남겼어요.</p>
            ) : (
              <button className="btn sm yellow" onClick={() => need(k, day, meal)}>여기 필요해요</button>
            )
          )}
        </div>
      )
    } else if (kind === 'light') {
      panel = (
        <div className="cell-panel">
          <p><b>{when}</b> · {lightReason(plan)}</p>
          <button className="btn sm black" onClick={openHelper}>신청 도우미</button>
        </div>
      )
    } else if (kind === 'full') {
      panel = (
        <div className="cell-panel">
          {plan.kind === 'site' ? (
            <>
              <p><b>{when}</b> · {applied.name} {applied.open}~{applied.close}</p>
              {!past && !now && (
                <button className="btn sm black" onClick={() => { makeIcs(applied, day); say('달력 파일을 내려받았어요. 30분 전에 알려요.') }}>
                  달력에 넣기
                </button>
              )}
            </>
          ) : (
            <p><b>{when}</b> · 배달 시간은 기관에 물어보세요.</p>
          )}
        </div>
      )
    } else {
      panel = (
        <div className="cell-panel">
          <p><b>{when}</b> · {emptyReason(plan, day, meal)}</p>
          {!proxy && !past && !now && (
            week.needs[k] ? (
              <p className="muted">여기 필요해요를 남겼어요. 구청 화면에 모여요.</p>
            ) : (
              <button className="btn sm yellow" onClick={() => need(k, day, meal)}>여기 필요해요</button>
            )
          )}
          {proxy && !past && !now && !week.needs[k] && (
            <button className="btn sm yellow" onClick={() => need(k, day, meal)}>여기 필요해요</button>
          )}
        </div>
      )
    }
  }

  const table = (
    <section className="week">
      <div className="week-grid">
        <span />
        {DAY_NAMES.map((d, i) => (
          <span key={d} className={'wk-day' + (i === today ? ' today' : '')}>{d}</span>
        ))}
        {cells.map((row, meal) => [
          <span key={'m' + meal} className="wk-meal">{MEAL_NAMES[meal]}</span>,
          ...row.map((c) => {
            const m = week.marks[c.k]
            return (
              <button
                key={c.k}
                className={
                  'wk-cell' + (c.day === today ? ' today' : '') + (c.now ? ' now' : '') + (c.past ? ' past' : '') +
                  (cell && cell.day === c.day && cell.meal === c.meal ? ' picked' : '')
                }
                onClick={() => setCell(cell && cell.day === c.day && cell.meal === c.meal ? null : { day: c.day, meal: c.meal })}
                aria-label={`${DAY_NAMES[c.day]} ${MEAL_NAMES[c.meal]}`}
              >
                <Bowl kind={c.kind} size={34} needed={week.needs[c.k]} animDelay={c.delay} />
                <i className={'dot' + (m ? ' ' + m : '')} />
              </button>
            )
          }),
        ])}
      </div>
      {panel || (
        <p className="legend">
          {(receiving ? '찬 그릇은 받고 있는 끼니예요. ' : '연한 그릇은 신청하면 받을 수 있는 끼니예요. ') +
            (proxy ? '그릇을 누르면 이유가 나와요.' : '그릇을 누르면 먹었는지 남길 수 있어요.')}
        </p>
      )}
    </section>
  )

  // ---------- 끼니 말고 받을 수 있는 것 ----------
  const extras = [
    <button key="jd" className="xpill" onClick={() => openInfo('justdream')}>
      <b>그냥드림</b> <span>신청 없이</span>
    </button>,
    answers.reg === 'near' ? (
      <button key="mk" className="xpill" onClick={() => openInfo('market')}>
        <b>푸드마켓</b> <span>주민센터 신청</span>
      </button>
    ) : (
      <button key="mk" className="xpill soft" onClick={() => openInfo('market')}>
        <b>푸드마켓</b> <span>확인 필요</span>
      </button>
    ),
  ]
  if (answers.reg === 'basic' && answers.alone === false)
    extras.push(
      <button key="vc" className="xpill soft" onClick={() => openInfo('voucher')}>
        <b>농식품 바우처</b> <span>확인 필요</span>
      </button>,
    )
  if (answers.age === 'u60' || answers.alone === false)
    extras.push(
      <button key="cc" className="xpill soft" onClick={() => openInfo('childcard')}>
        <b>아동급식카드</b> <span>아이가 있다면</span>
      </button>,
    )

  const extraBox = (
    <section className="extra">
      <p className="label">끼니 말고 받을 수 있는 것</p>
      <div className="xpills">{extras}</div>
      <p className="tiny">그냥드림과 푸드마켓은 둘 중 하나만 받을 수 있어요</p>
    </section>
  )

  // ---------- 0끼: 지금 할 수 있는 것 ----------
  const whatNow = plan.meals === 0 && (
    <section className="now-box">
      <p className="label">지금 할 수 있는 것</p>
      <div className="stack tight">
        <button className="row-act" onClick={() => openInfo('justdream')}>
          <b>그냥드림 코너에 가 보기</b>
          <span>신청 없이 갈 수 있어요 · 월·수·금 15:00~17:00</span>
        </button>
        {plan.empty === 'far' && (
          <button className="row-act" onClick={() => openSite(nearest)}>
            <b>가장 가까운 급식소에 전화로 물어보기</b>
            <span>{nearest.name} · 직선 {fmtDist(nearest.dist)}</span>
          </button>
        )}
        {plan.empty === 'far' && answers.age === 'a65' && (
          <button className="row-act" onClick={() => say('구청이나 동 주민센터에 도시락 배달을 물어보세요')}>
            <b>도시락 배달 물어보기</b>
            <span>구청이나 동 주민센터에서 알려줘요</span>
          </button>
        )}
        <a className="row-act" href="tel:129">
          <b>보건복지상담센터 129 전화하기</b>
          <span>받을 수 있는 지원을 같이 찾아줘요</span>
        </a>
        <button
          className="row-act"
          onClick={() => {
            sendRecord(dong, '여기 필요해요', { proxy, day: today, meal: 1 })
            say('남겨 두었어요. 구청 화면에 모여요.')
          }}
        >
          <b>우리 동네에 급식소가 필요해요</b>
          <span>누군지는 남기지 않고 동 이름만 구청에 모여요</span>
        </button>
      </div>
    </section>
  )

  const nearSection = (
    <>
      <p className="label">가까운 급식소 · 가서 먹어요</p>
      <div className="near">
        {plan.near3.map((s) => (
          <button key={s.id} className="site-row" onClick={() => openSite(s)}>
            <span className="ico"><BowlGlyph /></span>
            <span className="txt">
              <b>{s.name}</b>
              <small>직선 {fmtDist(s.dist)} · {s.label} · {siteWhen(s)}</small>
            </span>
            <span className="see">보기</span>
          </button>
        ))}
      </div>
      <p className="tiny">거리는 모두 출발점에서 잰 직선거리예요.</p>
    </>
  )

  const applySection = (
    <>
      <p className="label">신청하기</p>
      <p className="priority">{priorityLine(answers)}</p>
      <div className="stack">
        {plan.meals > 0 && (
          <button className="btn black" onClick={openHelper}>신청 도우미</button>
        )}
        {(answers.reg === 'no' || answers.reg === 'unknown') && (
          <>
            <button className="btn gray" onClick={() => setCheckOpen(!checkOpen)}>
              받을 수 있는지 확인하기 {checkOpen ? '▴' : '▾'}
            </button>
            {checkOpen && (
              <div className="check-box">
                <p><b>동 주민센터</b></p>
                <p>혼자 살고 한 달 소득이 82만 원쯤 아래면 물어볼 만해요. 재산과 가족 조건도 같이 봐요.</p>
                <a className="btn sm black" href="tel:129">보건복지상담센터 129 전화걸기</a>
                <a className="btn sm gray" href="https://www.bokjiro.go.kr" target="_blank" rel="noreferrer">복지로 복지멤버십</a>
              </div>
            )}
          </>
        )}
      </div>
      {extraBox}
    </>
  )

  const weekSection = (
    <>
      <p className="label">이번 주 끼니</p>
      {table}
      <p className="foot">급식소 정보: 전국무료급식소표준데이터(2026-02-06). 정원과 대기는 공공데이터에 없어요.</p>
    </>
  )

  const slides = []
  if (plan.meals === 0) slides.push({ key: 'now', label: '할 수 있는 것', body: whatNow })
  slides.push({ key: 'near', label: '가까운 급식소', body: nearSection })
  slides.push({ key: 'apply', label: '신청', body: applySection })
  slides.push({ key: 'week', label: '이번 주 끼니표', body: weekSection })

  const go = (i) => {
    const el = slidesRef.current
    const target = el?.children[i]
    if (el && target) el.scrollTo({ top: target.offsetTop, behavior: 'smooth' })
  }
  const onSlidesScroll = (e) => {
    const el = e.currentTarget
    let i = 0
    for (let k = 0; k < el.children.length; k++) if (el.children[k].offsetTop - 4 <= el.scrollTop) i = k
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) i = el.children.length - 1
    if (i !== slide) setSlide(i)
    if (slides[i].key === 'week' && !weekSeen) setWeekSeen(true)
  }

  return (
    <div className="result fill">
      <div className="result-top">
        {ask && (
          <section className="ask">
            <p>{ask.q}</p>
            <div className="row-btns wrap">
              {ask.a.map(([label, fn]) => (
                <button key={label} className="btn sm black" onClick={() => { fn(); setAskDone(true) }}>
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="summary">
          <div className="big-line">
            <span className="of">일주일 21끼 중</span>
            <span className="num">{plan.meals}</span>
            <span className="of">끼</span>
            {plan.pill && status !== 'receiving' && <span className="pill-y">{plan.pill}</span>}
          </div>
          {statusPill && <span className="pill-b">{statusPill}</span>}
          <p className="why">{plan.why}</p>
        </section>
      </div>

      <div className="slides-wrap">
        <div className="slides" ref={slidesRef} onScroll={onSlidesScroll}>
          {slides.map((sl, i) => (
            <section key={sl.key} className="slide">
              {sl.body}
              {i < slides.length - 1 && (
                <button className="next-hint" onClick={() => go(i + 1)}>
                  아래로 넘기면 {slides[i + 1].label} ↓
                </button>
              )}
            </section>
          ))}
        </div>
        <nav className="slide-dots" aria-label="결과 넘기기">
          {slides.map((sl, i) => (
            <button key={sl.key} className={i === slide ? 'on' : ''} onClick={() => go(i)} aria-label={sl.label} />
          ))}
        </nav>
      </div>
    </div>
  )
}
