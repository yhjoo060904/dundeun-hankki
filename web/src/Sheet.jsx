import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const HANDLE = 30
const MIN_H = 44 // 접힌 높이: 손잡이만

/**
 * 아래에서 올라오는 흰 창. 손잡이를 위로 끌면 90%, 아래로 끌면 기본 크기, 한 번 더 끌면 접힘.
 * snap: 'min' | 'mid' | 'max'
 */
export default function Sheet({ snap, onSnap, onHeight, children, maxMid = 0.62, contentKey, wide, fill }) {
  const innerRef = useRef(null)
  const scrollRef = useRef(null)
  const [contentH, setContentH] = useState(0)
  const [vh, setVh] = useState(window.innerHeight)
  const [drag, setDrag] = useState(null) // 끄는 중 높이
  const start = useRef(null)

  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => setContentH(innerRef.current?.scrollHeight || 0))
    if (innerRef.current) ro.observe(innerRef.current)
    const onR = () => setVh(window.innerHeight)
    window.addEventListener('resize', onR)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', onR)
    }
  }, [])

  // 화면 내용이 바뀌면 맨 위로
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [contentKey])

  const midH = fill ? vh * maxMid : Math.min(contentH + HANDLE + 8, vh * maxMid)
  const maxH = Math.max(midH, vh * 0.9)
  const snapH = snap === 'min' ? MIN_H : snap === 'max' ? maxH : midH
  const h = drag ?? snapH

  useEffect(() => {
    onHeight?.(Math.round(snapH))
  }, [snapH, onHeight])

  const down = (e) => {
    start.current = { y: e.clientY, h: snapH, id: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e) => {
    if (!start.current) return
    const dy = e.clientY - start.current.y
    if (Math.abs(dy) < 3 && drag == null) return
    setDrag(Math.max(MIN_H, Math.min(maxH, start.current.h - dy)))
  }
  const up = (e) => {
    if (!start.current) return
    const dy = e.clientY - start.current.y
    start.current = null
    setDrag(null)
    if (Math.abs(dy) < 6) {
      // 손잡이를 톡 누르면 접힘↔기본
      onSnap(snap === 'min' ? 'mid' : snap === 'max' ? 'mid' : 'max')
      return
    }
    if (dy < -40) onSnap(snap === 'min' ? 'mid' : 'max')
    else if (dy > 40) onSnap(snap === 'max' ? 'mid' : 'min')
  }

  if (wide) {
    return (
      <aside className="side-panel">
        <div className="sheet-scroll" ref={scrollRef}>
          <div ref={innerRef} className="sheet-inner">
            {children}
          </div>
        </div>
      </aside>
    )
  }

  return (
    <div className={'sheet' + (drag != null ? ' dragging' : '')} style={{ height: h }}>
      <div className="sheet-handle" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <span />
      </div>
      <div className="sheet-scroll" ref={scrollRef} style={{ overflowY: fill || (snap === 'min' && drag == null) ? 'hidden' : 'auto' }}>
        <div ref={innerRef} className={'sheet-inner' + (fill ? ' fill' : '')}>
          {children}
        </div>
      </div>
    </div>
  )
}
