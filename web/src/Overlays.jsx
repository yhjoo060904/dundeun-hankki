import { useState } from 'react'
import { JUSTDREAM, MARKETS, SITE_BY_ID, DONG_BY_CODE, fmtDist, haversine } from './lib/geo'
import { applySentence, daysText, distLabel, siteWhen, answerChips } from './lib/rules'
import { sendRecord } from './lib/store'

const kakao = (name, lat, lon) => `https://map.kakao.com/link/to/${encodeURIComponent(name)},${lat},${lon}`

function Card({ children, onClose, tall }) {
  return (
    <div className="card-wrap" onClick={onClose}>
      <div className={'card' + (tall ? ' tall' : '')} onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="닫기">✕</button>
        {children}
      </div>
    </div>
  )
}

// ---------- 급식소 카드 ----------
export function SiteCard({ site, origin, answers, dong, proxy, onClose, say }) {
  if (!site) return null
  const d = origin ? haversine(origin.lat, origin.lon, site.lat, site.lon) : null
  return (
    <Card onClose={onClose}>
      <h3>{site.name}</h3>
      {d != null && (
        <p className="card-dist">
          직선거리 {fmtDist(d)} · {distLabel(d, answers)}
        </p>
      )}
      <p className="card-line">{siteWhen(site)} {site.open}~{site.close}</p>
      <p className="card-muted">{site.addr}</p>
      <p className="card-muted">대상: {site.target}. 신청해서 선정돼야 먹을 수 있어요.</p>
      <div className="stack">
        {site.phone && <a className="btn black" href={`tel:${site.phone}`}>전화 걸기 {site.phone}</a>}
        <a className="btn yellow" href={kakao(site.name, site.lat, site.lon)} target="_blank" rel="noreferrer">카카오맵 길찾기</a>
        {dong && (
          <button
            className="btn gray"
            onClick={() => {
              sendRecord(dong, '너무 멀어요', { proxy })
              say('너무 멀다고 남겼어요. 구청 화면에 모여요.')
              onClose()
            }}
          >
            여긴 너무 멀어요
          </button>
        )}
      </div>
      <p className="tiny">{site.source} · 방문 전에 전화로 확인해 주세요</p>
    </Card>
  )
}

// ---------- 끼니 말고 받을 수 있는 것 카드 ----------
export function InfoCard({ kind, origin, dong, onClose }) {
  const dongName = dong ? DONG_BY_CODE[dong].name : null
  const distTo = (p) => (origin && p.lat ? `직선 ${fmtDist(haversine(origin.lat, origin.lon, p.lat, p.lon))} · ` : '')

  if (kind === 'market') {
    const list = [...MARKETS].sort((a, b) => (b.assigned.includes(dongName) ? 1 : 0) - (a.assigned.includes(dongName) ? 1 : 0))
    return (
      <Card onClose={onClose} tall>
        <h3>푸드마켓</h3>
        <p className="card-line">한 달에 한 번 물품을 받아 와요. 동 주민센터에서 신청하고 선정돼야 써요.</p>
        {list.map((m) => (
          <div className="info-block" key={m.id}>
            <p><b>{m.name}</b>{m.assigned.includes(dongName) && <span className="pill-y sm">{dongName} 담당</span>}</p>
            <p className="card-muted">{distTo(m)}{m.addr}</p>
            <p className="card-muted">{daysText(m.days)} {m.open}~{m.close}{m.break ? ` (${m.break.replace('-', '~')} 쉼)` : ''}</p>
            <p className="card-muted">신청: {m.apply_at}</p>
            <p className="card-muted">{m.note}</p>
            <div className="row-btns">
              {m.phone && <a className="btn sm black" href={`tel:${m.phone}`}>전화 {m.phone}</a>}
              <a className="btn sm gray" href={kakao(m.name, m.lat, m.lon)} target="_blank" rel="noreferrer">길찾기</a>
            </div>
          </div>
        ))}
        <p className="tiny">운영 시간은 2022년 기사 기준이라 방문 전 전화로 확인해 주세요. 위치는 주소로 찾은 위치예요.</p>
      </Card>
    )
  }
  if (kind === 'justdream') {
    return (
      <Card onClose={onClose} tall>
        <h3>그냥드림</h3>
        <p className="card-line">신청 없이 가서 받아 와요.</p>
        {JUSTDREAM.map((j) => (
          <div className="info-block" key={j.id}>
            <p><b>{j.name}</b></p>
            <p className="card-muted">{j.addr ? distTo(j) + j.addr : '주소는 아직 확인 못 했어요'}</p>
            <p className="card-muted">{daysText(j.days)} {j.open}~{j.close}</p>
            <p className="card-muted">{j.note}</p>
            <div className="row-btns">
              {j.phone && <a className="btn sm black" href={`tel:${j.phone}`}>전화 {j.phone}</a>}
              {j.lat && <a className="btn sm gray" href={kakao(j.name, j.lat, j.lon)} target="_blank" rel="noreferrer">길찾기</a>}
            </div>
            <p className="tiny">출처: {j.source}</p>
          </div>
        ))}
        <p className="tiny">그냥드림과 푸드마켓은 둘 중 하나만 받을 수 있어요.</p>
      </Card>
    )
  }
  if (kind === 'voucher') {
    return (
      <Card onClose={onClose}>
        <h3>농식품 바우처</h3>
        <p className="card-line">카드로 받는 지원이라 끼니 칸에는 넣지 않았어요.</p>
        <p className="card-muted">받을 수 있는지, 어디서 신청하는지는 동 주민센터에 물어보세요.</p>
        <div className="stack">
          <a className="btn black" href="tel:129">보건복지상담센터 129 전화걸기</a>
        </div>
      </Card>
    )
  }
  return (
    <Card onClose={onClose}>
      <h3>아동급식카드</h3>
      <p className="card-line">같이 사는 아이가 있다면 받을 수 있는지 알아보세요. 카드로 받는 지원이에요.</p>
      <p className="card-muted">신청: 동 주민센터</p>
      <p className="card-muted">쓸 수 있는 가게 목록은 아직 넣지 못했어요.</p>
      <div className="stack">
        <a className="btn black" href="tel:129">보건복지상담센터 129 전화걸기</a>
      </div>
    </Card>
  )
}

// ---------- 신청 도우미 (화면 전체) ----------
export function Helper({ plan, answers, dongName, proxy, initialSite, onClose, onApplied }) {
  const [step, setStep] = useState(0)
  const [siteId, setSiteId] = useState(initialSite && plan.near3.some((s) => s.id === initialSite) ? initialSite : plan.nearest.id)
  const site = plan.near3.find((s) => s.id === siteId) || plan.nearest
  const others = plan.near3.filter((s) => s.id !== site.id)
  const lines = applySentence(answers, dongName, plan, proxy)
  const steps = ['어디에 거나', '뭐라고 하나', '신청한 다음']

  return (
    <div className="full">
      <div className="full-head">
        <button className="link" onClick={step === 0 ? onClose : () => setStep(step - 1)}>{step === 0 ? '닫기' : '이전'}</button>
        <span>신청 도우미 {step + 1}/3</span>
        <button className="link" onClick={onClose}>✕</button>
      </div>
      <div className="steps">
        {steps.map((t, i) => (
          <button key={t} className={'step' + (i === step ? ' on' : '')} onClick={() => setStep(i)}>
            {i + 1}. {t}
          </button>
        ))}
      </div>

      <div className="full-body">
        {step === 0 && (
          <>
            <h2>어디에 거나</h2>
            <div className="info-block">
              <p className="big-name">{site.name}</p>
              <p className="card-muted">직선 {fmtDist(site.dist)} · {site.label} · {siteWhen(site)}</p>
              {site.phone && <a className="btn black" href={`tel:${site.phone}`}>전화 걸기 {site.phone}</a>}
            </div>
            <p className="note">사는 동에 따라 기관이 정해질 수 있어요. 먼저 전화로 물어보세요.</p>
            <p className="label">다른 곳으로 바꾸기</p>
            <div className="stack tight">
              {others.map((o) => (
                <button key={o.id} className="btn gray left" onClick={() => setSiteId(o.id)}>
                  {o.name} <small>직선 {fmtDist(o.dist)}</small>
                </button>
              ))}
            </div>
          </>
        )}
        {step === 1 && (
          <>
            <h2>뭐라고 하나</h2>
            <p className="note">이 화면을 창구에 보여주거나 전화로 읽어 주세요.</p>
            <div className="say-box">
              {lines.map((l) => (
                <p key={l}>{l}</p>
              ))}
            </div>
            <p className="label">이런 걸 물어봐요</p>
            <dl className="qa">
              <dt>같이 사는 가족</dt>
              <dd>{answers.alone === true ? '혼자 살아요' : answers.alone === false ? '같이 살아요' : '직접 말해주세요'}</dd>
              <dt>수급 여부</dt>
              <dd>{{ basic: '수급자예요', near: '차상위예요', no: '등록 안 돼 있어요', unknown: '잘 몰라요' }[answers.reg]}</dd>
              <dt>지금 식사를 어떻게 하는지</dt>
              <dd className="todo">직접 말해주세요</dd>
              <dt>급식이 필요한 이유</dt>
              <dd className="todo">직접 말해주세요</dd>
            </dl>
          </>
        )}
        {step === 2 && (
          <>
            <h2>신청한 다음</h2>
            <p className="note">신청하면 조사 후 선정되고, 기다릴 수 있어요. 신청했으면 아래 버튼을 눌러 주세요. 다음에 열 때 연락 받으셨는지 여쭤볼게요.</p>
            <p className="card-muted">{site.name}</p>
            <button className="btn black" onClick={() => onApplied(site.id)}>신청했어요</button>
          </>
        )}
      </div>
      {step < 2 && (
        <div className="full-foot">
          <button className="btn black" onClick={() => setStep(step + 1)}>다음</button>
        </div>
      )}
    </div>
  )
}

// ---------- 메뉴 ----------
export function Menu({ proxy, plan, answers, dongName, onClose, onProxy, onReset, onMine }) {
  const s = plan.nearest
  const text = [
    `[든든한끼] ${dongName} · ${answerChips(answers)}`,
    `일주일 21끼 중 ${plan.meals}끼${plan.pill ? ` (${plan.pill})` : ''}`,
    `가장 가까운 급식소: ${s.name} 직선 ${fmtDist(s.dist)}, ${siteWhen(s)} ${s.open}~${s.close}${s.phone ? `, ${s.phone}` : ''}`,
    '신청하면 조사 후 선정되고, 기다릴 수 있어요.',
  ].join('\n')
  const sms = `sms:?&body=${encodeURIComponent(text)}`
  return (
    <Card onClose={onClose}>
      <h3>메뉴</h3>
      <div className="stack">
        <a className="btn gray left" href={sms} onClick={onClose}>{proxy ? '어르신께 문자로 보내기' : '문자로 보내기'}</a>
        {proxy ? (
          <>
            <button className="btn gray left" onClick={() => { onClose(); onProxy() }}>다른 분 또 찾기</button>
            <button className="btn gray left" onClick={() => { onClose(); onMine() }}>내 화면으로</button>
          </>
        ) : (
          <>
            <button className="btn gray left" onClick={() => { onClose(); onProxy() }}>주변 분 대신 찾아주기</button>
            <button className="btn gray left" onClick={onReset}>조건 바꾸기</button>
          </>
        )}
      </div>
    </Card>
  )
}

export function ConfirmReset({ onCancel, onOk }) {
  return (
    <Card onClose={onCancel}>
      <h3>조건을 바꿀까요?</h3>
      <p className="card-line">신청 기록과 이번 주 끼니 기록이 지워져요.</p>
      <div className="stack">
        <button className="btn black" onClick={onOk}>네, 바꿀게요</button>
        <button className="btn gray" onClick={onCancel}>아니요</button>
      </div>
    </Card>
  )
}

export { SITE_BY_ID }
