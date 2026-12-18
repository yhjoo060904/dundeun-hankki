import { useEffect, useRef, useState } from 'react'
import { Bowl, BowlGlyph } from './icons'
import { DELIVERY_OFFICE, JUSTDREAM, fmtDist, SITE_BY_ID } from './lib/geo'
import {
  DAY_FULL, DAY_NAMES, MEAL_NAMES, cellInPlan, currentMeal, dateLabel, daysText, priorityLine, siteWhen, todayIdx,
} from './lib/rules'
import { POST_RADIUS, fetchPosts, hidePost, loadDiary, myPostIds, reportPost, saveDiary, sendRecord, sharePost, shrinkPhoto, unsharePost } from './lib/store'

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

const JD = JUSTDREAM[0]

export default function Result(props) {
  const {
    plan, answers, dong, proxy, status, setStatus, applyDate, setApplyDate, applySite, week, setWeek,
    reopened, askDone, setAskDone, openSite, openInfo, openHelper, say, setSnap, nick, origin,
  } = props
  const [view, setView] = useState('main') // main | near | apply | diary | feed
  const [feed, setFeed] = useState(null) // 이웃 식단
  const [saving, setSaving] = useState(false)
  const [checkOpen, setCheckOpen] = useState(false)
  const [diary, setDiaryState] = useState(() => (proxy ? { meals: {} } : loadDiary()))
  const [dirty, setDirty] = useState(false) // 저장하기 누르기 전 고친 내용
  const rootRef = useRef(null)
  const today = todayIdx()
  const cur = currentMeal()
  const receiving = status === 'receiving'
  const nearest = plan.nearest
  const applied = applySite ? SITE_BY_ID[applySite] : nearest
  const delivery = plan.kind === 'delivery'

  useEffect(() => {
    rootRef.current?.closest('.sheet-scroll')?.scrollTo(0, 0)
  }, [view])

  const go = (v) => {
    setView(v)
    if (v === 'diary' || v === 'feed') setSnap('max')
    if (v === 'feed') {
      setFeed(null)
      fetchPosts(origin.x, origin.y).then(setFeed)
    }
    else if (v === 'main') setSnap('mid')
  }

  // ---------- 식단표 저장 (대신 찾기면 저장 안 함) ----------
  // 화면에서 고치기만 하고, '식단표 저장하기'를 눌러야 폰에 남는다
  const setMeal = (meal, patch, persist = false) => {
    const next = { ...diary, meals: { ...diary.meals, [meal]: patch == null ? undefined : { ...(diary.meals[meal] || {}), ...patch } } }
    if (patch == null) delete next.meals[meal]
    setDiaryState(next)
    if (persist) {
      if (!proxy) saveDiary(next)
    } else setDirty(true)
  }
  // 저장할 때 '이웃에게 공유하기'를 켠 끼니만 올리고, 끄거나 고친 끼니는 내리고 다시 올린다
  const saveAll = async () => {
    if (proxy || saving) return
    setSaving(true)
    const posted = { ...(diary.posted || {}) }
    let up = 0
    let fail = 0
    for (const meal of [0, 1, 2]) {
      const e = diary.meals[meal]
      const want = !!(e?.ate === true && e.share && (e.menu?.trim() || e.comment?.trim() || e.photo))
      const sig = want ? `${e.menu}|${e.comment}|${e.photo ? e.photo.length : 0}` : null
      const old = posted[meal]
      if (old && old.sig !== sig) {
        await unsharePost(old.id, old.token)
        delete posted[meal]
      }
      if (want && !posted[meal]) {
        const r = await sharePost({ nick, meal, menu: e.menu, comment: e.comment, photo: e.photo, x: origin.x, y: origin.y })
        if (r) {
          posted[meal] = { id: r.id, token: r.token, sig }
          up++
        } else fail++
      }
    }
    const next = { ...diary, posted }
    setDiaryState(next)
    setSaving(false)
    if (saveDiary(next)) {
      setDirty(false)
      say(fail ? '저장했지만 이웃 공유는 못 했어요. 다시 눌러 주세요' : up ? `저장했어요. ${up}끼를 이웃에게 공유했어요` : '식단표를 저장했어요')
      if (fail) setDirty(true)
    } else say('사진이 너무 커서 저장하지 못했어요. 사진을 지우고 다시 저장해 주세요')
  }
  const missed = (meal, persist) => {
    if (diary.meals[meal]?.ate !== false) sendRecord(dong, '못 먹었어요', { day: today, meal })
    setMeal(meal, { ate: false, menu: '', comment: '', photo: null }, persist)
  }
  const need = (day, meal) => {
    setWeek({ ...week, needs: { ...week.needs, [`${day}-${meal}`]: true } })
    sendRecord(dong, '여기 필요해요', { proxy, day, meal })
    say('남겨 두었어요. 구청 화면에 모여요.')
  }

  // ---------- 알림 자리: 다시 열었을 때 노란 카드 (질문 딱 하나) ----------
  let ask = null
  if (reopened && !askDone && plan.meals > 0) {
    if (status === 'none' || status === 'rejected') {
      ask = {
        q: `${delivery ? plan.deliv3[0].name + '에 식사배달' : nearest.name} 신청해 보셨어요?`,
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
    } else if (receiving && cellInPlan(plan, today, 1) && diary.meals[1] == null) {
      ask = {
        q: delivery ? '오늘 점심 도시락 받으셨어요?' : '오늘 점심 다녀오셨어요?',
        a: [
          ['받았어요', () => setMeal(1, { ate: true }, true)],
          ['못 받았어요', () => missed(1, true)],
          ['안 갔어요', () => {}],
        ],
      }
    }
  }

  let statusPill = null
  if (status === 'applied') statusPill = `${dateLabel(applyDate)} 신청 · 기다리는 중`
  else if (status === 'receiving') statusPill = '받고 있어요'
  else if (status === 'rejected') statusPill = '이번 신청은 안 됐어요'

  const alerts = (
    <div className="alerts">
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
      <section className="notice">
        {statusPill && (
          <div className="pills">
            <span className="pill-b">{statusPill}</span>
          </div>
        )}
        <p className="why">{plan.why}</p>
        {plan.meals > 0 && (status === 'none' || status === 'rejected') && !ask && (
          <button className="nudge" onClick={openHelper}>
            <b>신청 도우미로 신청해 보세요</b>
            <span>어디에 걸고 뭐라고 말할지 알려드려요 ›</span>
          </button>
        )}
        {plan.meals === 0 && (
          <button className="nudge" onClick={() => go('apply')}>
            <b>지금 할 수 있는 것 보기</b>
            <span>그냥드림 · 전화 상담 129 ›</span>
          </button>
        )}
      </section>
    </div>
  )

  // ---------- 오늘 끼니 상태 (식단표 버튼에 작게) ----------
  const mealState = (meal) => {
    const e = diary.meals[meal]
    if (e?.ate === true) return 'ate'
    if (e?.ate === false) return 'missed'
    return 'ask'
  }
  const STATE_WORD = { ate: '먹음', missed: '못 먹음', ask: '' }

  const main = (
    <>
      {alerts}
      <nav className="opts" aria-label="결과 보기">
        <button className="opt" onClick={() => go('near')}>
          <span className="opt-ico"><BowlGlyph /></span>
          <span className="opt-txt">
            <b>가까운 급식소</b>
            <small>가장 가까운 곳 · 직선 {fmtDist(nearest.dist)} · {nearest.label}</small>
          </span>
          <span className="opt-go">›</span>
        </button>
        <button className="opt" onClick={() => go('apply')}>
          <span className="opt-ico pen">✎</span>
          <span className="opt-txt">
            <b>신청</b>
            <small>{plan.meals > 0 ? '신청 도우미 · 받을 수 있는지 확인 · 그냥드림' : '지금 할 수 있는 것 · 그냥드림 · 129'}</small>
          </span>
          <span className="opt-go">›</span>
        </button>
        <button className="opt" onClick={() => go('diary')}>
          <span className="opt-ico cal">{new Date().getMonth() + 1}/{new Date().getDate()}</span>
          <span className="opt-txt">
            <b>식단표</b>
            <small className="meal-dots">
              {MEAL_NAMES.map((m, i) => (
                <span key={m} className={'md ' + mealState(i)}>{m} {proxy ? '' : STATE_WORD[mealState(i)]}</span>
              ))}
            </small>
          </span>
          <span className="opt-go">›</span>
        </button>
        <button className="opt" onClick={() => go('feed')}>
          <span className="opt-ico nb">♥</span>
          <span className="opt-txt">
            <b>이웃 식단</b>
            <small>{POST_RADIUS / 1000}km 안 이웃들이 공유한 식단</small>
          </span>
          <span className="opt-go">›</span>
        </button>
      </nav>
    </>
  )

  const back = (title) => (
    <div className="sub-head">
      <button
        className="back"
        onClick={() => {
          if (view === 'diary' && dirty) say('아직 저장 안 했어요. 다시 들어오면 쓴 내용이 그대로 있어요')
          go('main')
        }}
      >
        ← 돌아가기
      </button>
      <h2>{title}</h2>
    </div>
  )

  // ---------- 가까운 급식소 ----------
  const nearView = (
    <>
      {back('가까운 급식소')}
      <p className="label">가서 먹는 곳 · 가까운 순</p>
      <div className="near">
        {plan.near3.map((s) => (
          <button key={s.id} className="site-row" onClick={() => openSite(s)}>
            <span className="ico"><BowlGlyph /></span>
            <span className="txt">
              <b>{s.name}</b>
              <small>직선 {fmtDist(s.dist)} · {s.label} · {siteWhen(s)} {s.open}~{s.close}</small>
            </span>
            <span className="see">보기</span>
          </button>
        ))}
      </div>
      <p className="tiny">거리는 모두 출발점에서 잰 직선거리예요. 정원과 대기는 공공데이터에 없어서 전화로 물어봐야 해요.</p>
      <p className="foot">급식소 정보: 전국무료급식소표준데이터(2026-02-06)</p>
    </>
  )

  // ---------- 신청 ----------
  const deliveryBox = (delivery || (answers.age === 'a65' && plan.empty === 'far')) && (
    <section className="now-box">
      <p className="label">식사배달 하는 곳 · 가까운 순</p>
      <p className="tiny">65세 이상 거동이 불편한 어르신이 대상이에요. 신청하면 조사 후 선정되고, 기다릴 수 있어요.</p>
      <div className="stack tight">
        {plan.deliv3.map((s) => (
          <a key={s.id} className="row-act" href={`tel:${s.phone}`}>
            <b>{s.name}</b>
            <span>직선 {fmtDist(s.dist)} · 전화 {s.phone}</span>
          </a>
        ))}
        <a className="row-act" href={`tel:${DELIVERY_OFFICE.phone}`}>
          <b>{DELIVERY_OFFICE.name}</b>
          <span>어느 기관에 신청할지 모르면 · 전화 {DELIVERY_OFFICE.phone}</span>
        </a>
      </div>
      <p className="foot">출처: {DELIVERY_OFFICE.source}</p>
    </section>
  )

  const whatNow = plan.meals === 0 && (
    <section className="now-box">
      <p className="label">지금 할 수 있는 것</p>
      <div className="stack tight">
        {JD && (
          <button className="row-act" onClick={() => openInfo('justdream')}>
            <b>그냥드림 코너에 가 보기</b>
            <span>신청 없이 갈 수 있어요 · {daysText(JD.days)} {JD.open}~{JD.close}</span>
          </button>
        )}
        {plan.empty === 'far' && (
          <button className="row-act" onClick={() => openSite(nearest)}>
            <b>가장 가까운 급식소에 전화로 물어보기</b>
            <span>{nearest.name} · 직선 {fmtDist(nearest.dist)}</span>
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

  const extras = []
  if (JD)
    extras.push(
      <button key="jd" className="xpill" onClick={() => openInfo('justdream')}>
        <b>그냥드림</b> <span>신청 없이</span>
      </button>,
    )
  extras.push(
    answers.reg === 'near' ? (
      <button key="mk" className="xpill" onClick={() => openInfo('market')}>
        <b>푸드마켓</b> <span>주민센터 신청</span>
      </button>
    ) : (
      <button key="mk" className="xpill soft" onClick={() => openInfo('market')}>
        <b>푸드마켓</b> <span>확인 필요</span>
      </button>
    ),
  )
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

  const applyView = (
    <>
      {back('신청')}
      {statusPill && <span className="pill-b self-start">{statusPill}</span>}
      {whatNow}
      {plan.meals > 0 && (
        <>
          <p className="priority">{priorityLine(answers)}</p>
          <button className="btn black" onClick={openHelper}>신청 도우미</button>
        </>
      )}
      {deliveryBox}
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
      <section className="extra">
        <p className="label">끼니 말고 받을 수 있는 것</p>
        <div className="xpills">{extras}</div>
        {JD && <p className="tiny">그냥드림과 푸드마켓은 둘 중 하나만 받을 수 있어요</p>}
      </section>
    </>
  )

  // ---------- 식단표: 오늘 하루 아침·점심·저녁 ----------
  const onPhoto = async (meal, file) => {
    if (!file) return
    try {
      setMeal(meal, { photo: await shrinkPhoto(file) })
    } catch {
      say('사진을 못 읽었어요. 다른 사진으로 해 주세요')
    }
  }

  const slot = (meal) => {
    const inPlan = cellInPlan(plan, today, meal)
    const bowl = inPlan ? (receiving ? 'full' : 'light') : 'empty'
    const e = diary.meals[meal]
    const needed = week.needs[`${today}-${meal}`]
    let info = null
    if (inPlan && receiving) info = delivery ? '도시락 배달 받는 끼니예요.' : `${applied.name} ${applied.open}~${applied.close}`
    const calBtn = inPlan && receiving && !delivery && meal >= cur && !e && (
      <button className="btn sm gray" onClick={() => { makeIcs(applied, today); say('달력 파일을 내려받았어요. 30분 전에 알려요.') }}>
        달력에 넣기
      </button>
    )

    let body = null
    if (proxy) {
      body = null
    } else if (!e) {
      body = (
        <>
          <p className="ask-line">{MEAL_NAMES[meal]} 드셨어요?</p>
          <div className="row-btns">
            <button className="btn sm black" onClick={() => setMeal(meal, { ate: true })}>먹었어요</button>
            <button className="btn sm gray" onClick={() => missed(meal)}>못 먹었어요</button>
          </div>
          {calBtn}
        </>
      )
    } else if (e.ate === false) {
      body = (
        <>
          <p className="ask-line orange">못 드셨어요</p>
          {!inPlan && (needed ? (
            <p className="muted">여기 필요해요를 남겼어요. 구청 화면에 모여요.</p>
          ) : (
            <button className="btn sm yellow" onClick={() => need(today, meal)}>이 시간에 급식이 필요해요</button>
          ))}
          <button className="link left" onClick={() => setMeal(meal, null)}>다시 고르기</button>
        </>
      )
    } else {
      body = (
        <>
          <p className="ask-line">드셨어요 ✓</p>
          <label className="fld">
            <span>무엇을 드셨어요?</span>
            <input
              type="text"
              value={e.menu || ''}
              placeholder="예: 밥, 된장국, 김치"
              maxLength={60}
              onChange={(ev) => setMeal(meal, { menu: ev.target.value })}
            />
          </label>
          {e.photo ? (
            <div className="photo">
              <img src={e.photo} alt={`${MEAL_NAMES[meal]} 사진`} />
              <div className="row-btns">
                <label className="btn sm gray file">
                  사진 바꾸기
                  <input type="file" accept="image/*" onChange={(ev) => onPhoto(meal, ev.target.files[0])} />
                </label>
                <button className="btn sm gray" onClick={() => setMeal(meal, { photo: null })}>사진 지우기</button>
              </div>
            </div>
          ) : (
            <label className="btn sm gray file">
              사진 올리기
              <input type="file" accept="image/*" onChange={(ev) => onPhoto(meal, ev.target.files[0])} />
            </label>
          )}
          <label className="fld">
            <span>한마디 <small>(안 써도 돼요)</small></span>
            <textarea
              rows={2}
              value={e.comment || ''}
              placeholder="예: 국이 짰어요"
              maxLength={200}
              onChange={(ev) => setMeal(meal, { comment: ev.target.value })}
            />
          </label>
          <label className={'share' + (e.share ? ' on' : '')}>
            <input type="checkbox" checked={!!e.share} onChange={(ev) => setMeal(meal, { share: ev.target.checked })} />
            <span className="sw" />
            <span className="share-txt">
              <b>이웃에게 공유하기</b>
              <small>{diary.posted?.[meal] ? '공유하고 있어요 · 끄고 저장하면 내려요' : '저장하면 1km 안 이웃이 닉네임·식단·사진·한마디를 봐요'}</small>
            </span>
          </label>
          <button className="link left" onClick={() => setMeal(meal, null)}>다시 고르기</button>
        </>
      )
    }

    return (
      <section key={meal} className={'slot' + (meal === cur ? ' now' : '')}>
        <div className="slot-head">
          <Bowl kind={bowl} size={38} needed={needed} />
          <div>
            <b>{MEAL_NAMES[meal]}{meal === cur && <em>지금</em>}</b>
            {info && <small>{info}</small>}
          </div>
        </div>
        {body && <div className="slot-body">{body}</div>}
      </section>
    )
  }

  const now = new Date()
  const diaryView = (
    <>
      {back('식단표')}
      <p className="label">오늘 · {now.getMonth() + 1}월 {now.getDate()}일 {DAY_FULL[today]}</p>
      {[0, 1, 2].map(slot)}
      {!proxy && (
        <div className="save-bar">
          <button className={'btn ' + (dirty ? 'black' : 'gray')} onClick={saveAll} disabled={!dirty || saving}>
            {saving ? '저장하는 중…' : dirty ? '식단표 저장하기' : '저장했어요 ✓'}
          </button>
        </div>
      )}
      <p className="tiny">
        {proxy
          ? '대신 찾을 때는 식단표를 저장하지 않아요.'
          : '저장하기를 누르면 이 폰에 저장돼요. 이웃에게 공유하기를 켠 끼니만 서버로 올라가고, 위치는 100m 단위로만 남아요. 식단표는 내일이 되면 새로 시작해요.'}
      </p>
    </>
  )

  const agoText = (d) => (d <= 0 ? '오늘' : d === 1 ? '어제' : `${d}일 전`)
  const distText = (d) => (d < 100 ? '100m 안' : `약 ${Math.round(d / 100) * 100}m`)
  const mine = myPostIds()
  const feedView = (
    <>
      {back('이웃 식단')}
      <p className="tiny">
        출발점에서 {POST_RADIUS / 1000}km 안 이웃이 공유한 식단이에요. 위치는 100m 단위로만 알 수 있어요. 거리는 직선거리예요.
      </p>
      {feed && feed.sampleCount > 0 && (
        <p className="sample-note">예시 데이터예요. 실제 글 {feed.realCount}개 + 예시 {feed.sampleCount}개</p>
      )}
      {!feed && <p className="muted">불러오는 중…</p>}
      {feed && feed.posts.length === 0 && <p className="muted">아직 근처에 올라온 식단이 없어요.</p>}
      {feed &&
        feed.posts.map((p) => {
          const isMine = mine.has(String(p.id))
          return (
            <article key={p.id} className="post">
              <div className="post-head">
                <b>{p.nick}</b>
                <span className={'meal-badge m' + p.meal}>{MEAL_NAMES[p.meal]}</span>
                {p.sample && <span className="ex-badge">예시</span>}
                {isMine && <span className="ex-badge mine">내 글</span>}
                <small>{distText(p.dist)} · {agoText(p.ago)}</small>
              </div>
              {p.menu && <p className="post-menu">{p.menu}</p>}
              {p.photo && <img className="post-photo" src={p.photo} alt={`${p.nick}님의 ${MEAL_NAMES[p.meal]}`} />}
              {!p.photo && p.dish && <DishArt colors={p.dish} />}
              {p.comment && <p className="post-comment">{p.comment}</p>}
              {!isMine && (
                <div className="post-acts">
                  <button
                    className="link left"
                    onClick={() => {
                      hidePost(p.id)
                      setFeed({ ...feed, posts: feed.posts.filter((x) => x.id !== p.id) })
                      say('이 글을 숨겼어요')
                    }}
                  >
                    숨기기
                  </button>
                  <button
                    className="link left"
                    onClick={() => {
                      reportPost(p.id)
                      setFeed({ ...feed, posts: feed.posts.filter((x) => x.id !== p.id) })
                      say('신고했어요. 이 글은 이제 안 보여요')
                    }}
                  >
                    신고
                  </button>
                </div>
              )}
            </article>
          )
        })}
    </>
  )

  return (
    <div className="result" ref={rootRef}>
      {view === 'main' && main}
      {view === 'near' && nearView}
      {view === 'apply' && applyView}
      {view === 'diary' && diaryView}
      {view === 'feed' && feedView}
    </div>
  )
}

/** 예시 글에 붙이는 그림 (사진이 아님) */
function DishArt({ colors }) {
  return (
    <figure className="dish-art">
      <svg viewBox="0 0 240 120" role="img" aria-label="예시 그림">
        <rect x="6" y="8" width="228" height="104" rx="18" fill="#EDE6DA" />
        <circle cx="62" cy="60" r="38" fill="#fff" />
        <circle cx="62" cy="60" r="28" fill={colors[0]} />
        <ellipse cx="148" cy="44" rx="34" ry="22" fill="#fff" />
        <ellipse cx="148" cy="44" rx="25" ry="15" fill={colors[1]} />
        <ellipse cx="190" cy="82" rx="30" ry="20" fill="#fff" />
        <ellipse cx="190" cy="82" rx="21" ry="13" fill={colors[2]} />
      </svg>
      <figcaption>예시 그림이에요</figcaption>
    </figure>
  )
}
