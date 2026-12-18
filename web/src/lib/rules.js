import { SITES, fmtDist, sitesByDistance } from './geo'

export const DAY_NAMES = ['월', '화', '수', '목', '금', '토', '일']
export const DAY_FULL = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일']
export const MEAL_NAMES = ['아침', '점심', '저녁']

/** 요일 번호: 월0 ~ 일6 (JS getDay는 일요일 0이라 바꿔 씀) */
export function todayIdx(now = new Date()) {
  return (now.getDay() + 6) % 7
}
/** 끼니: 10시 전 아침, 16시 전 점심, 그 뒤 저녁 (데이터 준비서 5장) */
export function currentMeal(now = new Date()) {
  const h = now.getHours()
  return h < 10 ? 0 : h < 16 ? 1 : 2
}
export function weekStartKey(now = new Date()) {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - todayIdx(d))
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}
export function dateLabel(iso) {
  const d = new Date(iso)
  return `${d.getMonth() + 1}월 ${d.getDate()}일`
}

export function daysText(days) {
  if (days.length > 1 && days.every((d, i) => i === 0 || d === days[i - 1] + 1))
    return `${DAY_NAMES[days[0]]}~${DAY_NAMES[days[days.length - 1]]}`
  return days.map((d) => DAY_NAMES[d]).join('·')
}
export function siteWhen(s) {
  return `${daysText(s.days)} 점심`
}

// ---------- 질문 ----------
export const QUESTIONS = {
  age: {
    self: '연세가 어떻게 되세요?',
    proxy: '그분 연세는요?',
    hint: '나이에 따라 이용할 수 있는 곳이 달라서 여쭤봐요',
    options: [
      { v: 'a65', self: '65세 이상', proxy: '65세 이상' },
      { v: 'a60', self: '60~64세', proxy: '60~64세' },
      { v: 'u60', self: '60세 아래', proxy: '60세 아래' },
    ],
  },
  reg: {
    self: '주민센터에 수급자나 차상위로 등록돼 있나요?',
    proxy: '그분은 주민센터에 수급자나 차상위로 등록돼 있나요?',
    hint: '몰라도 괜찮아요. 확인하는 방법을 결과에서 알려드려요.',
    options: [
      { v: 'basic', self: '수급자예요', proxy: '수급자예요' },
      { v: 'near', self: '차상위예요', proxy: '차상위예요' },
      { v: 'no', self: '아니요', proxy: '아니요' },
      { v: 'unknown', self: '잘 모르겠어요', proxy: '잘 모르겠어요' },
    ],
  },
  alone: {
    self: '혼자 사세요?',
    proxy: '그분은 혼자 사세요?',
    options: [
      { v: true, self: '네, 혼자 살아요', proxy: '네, 혼자 사세요' },
      { v: false, self: '아니요, 같이 살아요', proxy: '아니요, 같이 사세요' },
    ],
  },
  move: {
    self: '어디까지 다닐 수 있으세요?',
    proxy: '그분은 어디까지 다니실 수 있나요?',
    options: [
      { v: 'transit', self: '버스나 지하철을 탈 수 있어요', proxy: '버스나 지하철을 타실 수 있어요' },
      { v: 'walk', self: '가까운 곳만 걸어갈 수 있어요', proxy: '가까운 곳만 걸어가실 수 있어요' },
      { v: 'home', self: '집 밖으로 나가기 어려워요', proxy: '집 밖으로 나가기 어려우세요' },
    ],
  },
}

/** 다음에 물을 질문. 60세 아래면 4번 안 묻고, 60세 아래인데 수급자도 아니면 3번도 안 묻는다 */
export function nextQuestion(a) {
  if (!a.age) return 'age'
  if (!a.reg) return 'reg'
  const skipAlone = a.age === 'u60' && a.reg !== 'basic'
  if (!skipAlone && a.alone == null) return 'alone'
  if (a.age !== 'u60' && !a.move) return 'move'
  return null
}
export function questionList(a) {
  const list = ['age', 'reg']
  if (!(a.age === 'u60' && a.reg && a.reg !== 'basic')) list.push('alone')
  if (a.age !== 'u60') list.push('move')
  return list
}

const CHIP = {
  age: { a65: '65세 이상', a60: '60~64세', u60: '60세 아래' },
  reg: { basic: '수급', near: '차상위', no: '등록 안 됨', unknown: '등록 모름' },
  alone: { true: '혼자', false: '같이 삶' },
  move: { transit: '버스·지하철', walk: '걸어서', home: '외출 어려움' },
}
export function answerChips(a) {
  const out = []
  if (a.age) out.push(CHIP.age[a.age])
  if (a.reg) out.push(CHIP.reg[a.reg])
  if (a.alone != null) out.push(CHIP.alone[String(a.alone)])
  if (a.move) out.push(CHIP.move[a.move])
  return out.join(' · ')
}

// ---------- 거리 ----------
export function travel(a) {
  if (a.move === 'transit') return { radius: 2000, label: '버스·지하철로 2km', transit: true }
  return { radius: 700, label: '걸어서 700m', transit: false }
}
/** 걷는 사람: 700m 가까워요, 1.5km 조금 멀어요, 그 너머 멀어요. 버스: 2km 가까워요, 그 너머 조금 멀어요 */
export function distLabel(d, a) {
  if (a.move === 'transit') return d <= 2000 ? '가까워요' : '조금 멀어요'
  if (d <= 700) return '가까워요'
  if (d <= 1500) return '조금 멀어요'
  return '멀어요'
}

// ---------- 끼니 판정 ----------
export function computePlan(a, origin) {
  const near3 = sitesByDistance(origin, SITES).slice(0, 3).map((s) => ({ ...s, label: distLabel(s.dist, a) }))
  const nearest = near3[0]
  // 식사배달 하는 기관 (강서구청 저소득 어르신 급식지원사업 수행기관 표)
  const deliv3 = sitesByDistance(origin, SITES.filter((s) => s.delivery)).slice(0, 3)
  const t = travel(a)
  const age60 = a.age === 'a65' || a.age === 'a60'
  const registered = a.reg === 'basic' || a.reg === 'near'
  const d = fmtDist(nearest.dist)
  let plan

  if (age60 && a.move !== 'home') {
    if (nearest.label === '멀어요') {
      plan = { meals: 0, kind: null, pill: null, why: `가장 가까운 급식소가 직선 ${d}예요. 걸어서 가기엔 멀어요.`, empty: 'far' }
    } else if (registered && nearest.label === '가까워요') {
      plan = {
        meals: 6, kind: 'site', pill: '신청 필요',
        why: `가장 가까운 급식소가 직선 ${d}예요. ${t.transit ? '버스나 지하철로 갈 수 있는 거리예요.' : '걸어서 갈 수 있는 거리예요.'}`,
      }
    } else {
      plan = {
        meals: 6, kind: 'site', pill: '확인 필요',
        why: nearest.label === '조금 멀어요'
          ? `가장 가까운 급식소가 직선 ${d}예요. 조금 멀지만 갈 수 있는 거리예요.`
          : `가장 가까운 급식소가 직선 ${d}예요. 저소득 어르신이 대상이라 먼저 확인이 필요해요.`,
      }
    }
  } else if (a.age === 'a65' && a.move === 'home') {
    plan = {
      meals: 7, kind: 'delivery', pill: '확인 필요',
      why: `65세 이상이고 집 밖으로 나가기 어려우면 식사배달(주 7회)을 신청해 볼 수 있어요. 가장 가까운 배달 기관은 ${deliv3[0].name}이에요.`,
    }
  } else if (a.age === 'a60' && a.move === 'home') {
    plan = { meals: 0, kind: null, pill: null, why: '도시락 배달은 65세 이상 어르신이 대상이에요. 경로식당은 직접 가야 해요.', empty: 'age' }
  } else {
    plan = { meals: 0, kind: null, pill: null, why: '경로식당은 60세 이상 어르신이 대상이에요.', empty: 'age' }
  }
  return { ...plan, near3, nearest, deliv3, travel: t }
}

/** 이 끼니 칸이 계획에 들어가는가 */
export function cellInPlan(plan, day, meal) {
  if (meal !== 1) return false
  if (plan.kind === 'site') return plan.nearest.days.includes(day)
  if (plan.kind === 'delivery') return true
  return false
}

export function emptyReason(plan, day, meal) {
  if (meal !== 1) return '강서구 급식소는 점심만 해요.'
  if (day === 6) return '일요일엔 여는 곳이 없어요.'
  if (plan.meals === 0) return plan.why
  return '이 끼니에 받을 수 있는 곳이 없어요.'
}

export function lightReason(plan) {
  if (plan.kind === 'delivery')
    return `신청해서 선정되면 배달 오는 끼니예요. ${plan.deliv3[0].name}에 전화해서 물어봐요.`
  const s = plan.nearest
  const base = `신청해서 선정되면 먹을 수 있는 끼니예요. ${s.name}, ${siteWhen(s)} ${s.open}~${s.close}.`
  return plan.pill === '확인 필요' ? base + ' 받을 수 있는지 먼저 확인이 필요해요.' : base
}

export function headline(plan, status) {
  if (plan.meals === 0) return '아직 비어 있어요'
  if (status === 'receiving') return '받고 있어요'
  if (status === 'applied') return '기다리는 중이에요'
  if (plan.pill === '신청 필요') return '신청해 보세요'
  return '될 수도 있어요'
}

export function priorityLine(a) {
  let head = ''
  if (a.reg === 'basic') head = '수급 어르신은 2순위예요. 순위가 앞설수록 먼저 선정돼요. '
  else if (a.reg === 'near') head = '차상위 어르신은 3순위예요. 순위가 앞설수록 먼저 선정돼요. '
  else if (a.reg === 'no' && a.alone === true) head = '혼자 사시고 수급에서 탈락하셨다면 1순위일 수 있어요. 주민센터에 물어보세요. '
  return head + '신청하면 조사 후 선정되고, 기다릴 수 있어요.'
}

// ---------- 신청 도우미 문장 ----------
const AGE_WORD = { a65: '65세 이상', a60: '60~64세', u60: '60세 아래' }
export function applySentence(a, dongName, plan, proxy) {
  const age = AGE_WORD[a.age]
  const live = a.alone === true ? (proxy ? '혼자 사시는' : '혼자 사는') : a.alone === false ? (proxy ? '가족과 같이 사시는' : '가족과 같이 사는') : ''
  const who = proxy
    ? `${dongName}에 ${live ? live + ' ' : ''}${age} 어르신 일로 왔습니다.`
    : `${dongName}에 ${live ? live + ' ' : ''}${age} 주민입니다.`
  const reg = {
    basic: proxy ? '수급자이십니다.' : '수급자입니다.',
    near: proxy ? '차상위이십니다.' : '차상위입니다.',
    no: proxy ? '수급자나 차상위로 등록돼 있지 않으십니다.' : '수급자나 차상위로 등록돼 있지 않습니다.',
    unknown: proxy ? '수급자인지는 잘 모릅니다.' : '수급자인지는 잘 모릅니다.',
  }[a.reg]
  const want = plan.kind === 'delivery' ? '식사배달을 신청하고 싶습니다.' : '경로식당 급식을 신청하고 싶습니다.'
  return [who, reg, want]
}
