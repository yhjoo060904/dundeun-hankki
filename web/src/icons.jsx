export const Y = '#FFD43B'
export const Y_LIGHT = '#FFF1B8'
export const BLACK = '#111418'
export const ORANGE = '#FF7A1A'
export const GRAY = '#9AA1A9'

/** 로고: 위는 노란 밥, 아래는 검은 그릇 */
export function Logo({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M3 12a9 9 0 0 1 18 0z" fill={Y} />
      <path d="M2 12h20a10 9 0 0 1-20 0z" fill={BLACK} />
    </svg>
  )
}

/** 표 안의 밥그릇. kind: full(찬) | light(연한) | empty(빈) */
export function Bowl({ kind, size = 40, needed, animDelay }) {
  const rice = kind === 'full' ? Y : kind === 'light' ? Y_LIGHT : 'none'
  const bowlFill = kind === 'full' ? BLACK : '#fff'
  const stroke = needed ? ORANGE : kind === 'full' ? BLACK : kind === 'light' ? '#8E959D' : '#C4C9CF'
  const sw = needed ? 3.2 : 2.4
  return (
    <svg width={size} height={size * 0.78} viewBox="0 0 40 31" aria-hidden>
      {kind !== 'empty' && (
        <path
          className={animDelay != null ? 'rice-fill' : undefined}
          style={animDelay != null ? { animationDelay: `${animDelay}ms` } : undefined}
          d="M9 14a11 9 0 0 1 22 0z"
          fill={rice}
          stroke={kind === 'full' ? BLACK : '#8E959D'}
          strokeWidth="2"
        />
      )}
      <path d="M4 15h32a16 13 0 0 1-32 0z" fill={kind === 'empty' ? 'none' : bowlFill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
    </svg>
  )
}

/** 지도 위 급식소: 노란 동그라미 안에 밥그릇 (원점 기준, px 단위) */
export function SiteMarker({ r = 17, dim }) {
  return (
    <g opacity={dim ? 0.9 : 1}>
      <circle r={r} fill={Y} stroke={BLACK} strokeWidth={r * 0.16} />
      <path d={`M${-r * 0.42} ${-r * 0.02}a${r * 0.42} ${r * 0.36} 0 0 1 ${r * 0.84} 0z`} fill="#fff" />
      <path d={`M${-r * 0.6} 0h${r * 1.2}a${r * 0.6} ${r * 0.5} 0 0 1 ${-r * 1.2} 0z`} fill={BLACK} />
    </g>
  )
}

/** 지도 위 푸드마켓: 흰 네모 안에 바구니 */
export function MarketMarker({ r = 16 }) {
  const w = r * 2
  return (
    <g>
      <rect x={-r} y={-r} width={w} height={w} rx={r * 0.38} fill="#fff" stroke={BLACK} strokeWidth={r * 0.16} />
      <path
        d={`M${-r * 0.32} ${-r * 0.12}a${r * 0.32} ${r * 0.34} 0 0 1 ${r * 0.64} 0`}
        fill="none"
        stroke={BLACK}
        strokeWidth={r * 0.13}
      />
      <path d={`M${-r * 0.55} ${-r * 0.12}h${r * 1.1}l${-r * 0.14} ${r * 0.62}h${-r * 0.82}z`} fill={BLACK} />
    </g>
  )
}

export function BowlGlyph({ size = 26 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M7 11.5a5 4.4 0 0 1 10 0z" fill="#fff" />
      <path d="M4.5 12h15a7.5 6.5 0 0 1-15 0z" fill={BLACK} />
    </svg>
  )
}
