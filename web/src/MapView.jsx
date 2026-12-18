import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const DRAG_PX = 6

/**
 * 지도 한 장. 동 경계를 SVG로 그리고 viewBox를 바꿔서 확대·이동한다.
 * cam = { x, y, s }  화면 왼쪽 위의 세계 좌표(m)와 1px당 m
 */
export default function MapView({ target, insets, onMapClick, onMovedChange, render, apiRef, minS = 0.4, maxS = 120 }) {
  const wrapRef = useRef(null)
  const [size, setSize] = useState({ w: 0, h: 0, left: 0, top: 0 })
  const [cam, setCam] = useState(null)
  const camRef = useRef(null)
  const anim = useRef(null)
  const moved = useRef(false)
  const gesture = useRef({ pointers: new Map(), dragged: false, start: null })
  const suppressClick = useRef(false)

  const setCamBoth = (c) => {
    camRef.current = c
    setCam(c)
  }

  const setMoved = useCallback(
    (v) => {
      if (moved.current !== v) {
        moved.current = v
        onMovedChange?.(v)
      }
    },
    [onMovedChange],
  )

  useLayoutEffect(() => {
    const el = wrapRef.current
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      setSize({ w: r.width, h: r.height, left: r.left, top: r.top })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fitCam = useCallback(
    (bbox) => {
      const { w, h } = size
      const ins = insets || { top: 0, bottom: 0, left: 0, right: 0 }
      const fw = Math.max(80, w - ins.left - ins.right)
      const fh = Math.max(80, h - ins.top - ins.bottom)
      const [x0, y0, x1, y1] = bbox
      const s = Math.min(maxS, Math.max(minS, Math.max((x1 - x0) / fw, (y1 - y0) / fh) * 1.08))
      const cx = (x0 + x1) / 2
      const cy = (y0 + y1) / 2
      return { x: cx - (ins.left + fw / 2) * s, y: cy - (ins.top + fh / 2) * s, s }
    },
    [size, insets, minS, maxS],
  )

  const stopAnim = () => {
    if (anim.current) cancelAnimationFrame(anim.current)
    anim.current = null
  }

  const flyTo = useCallback(
    (bbox, dur = 900) => {
      if (!size.w) return
      const to = fitCam(bbox)
      const from = camRef.current
      stopAnim()
      if (!from || dur === 0) {
        setCamBoth(to)
        return
      }
      // 화면 가운데 점을 직선으로, 축척은 로그로 섞는다
      const mx = size.w / 2
      const my = size.h / 2
      const fc = [from.x + mx * from.s, from.y + my * from.s]
      const tc = [to.x + mx * to.s, to.y + my * to.s]
      const t0 = performance.now()
      const step = (now) => {
        const k = ease(Math.min(1, (now - t0) / dur))
        const s = Math.exp(Math.log(from.s) + (Math.log(to.s) - Math.log(from.s)) * k)
        const c = [fc[0] + (tc[0] - fc[0]) * k, fc[1] + (tc[1] - fc[1]) * k]
        setCamBoth({ x: c[0] - mx * s, y: c[1] - my * s, s })
        if (k < 1) anim.current = requestAnimationFrame(step)
        else anim.current = null
      }
      anim.current = requestAnimationFrame(step)
    },
    [fitCam, size],
  )

  // 목표가 바뀌면 0.9초 동안 부드럽게 이동
  const targetKey = target ? target.key : ''
  useEffect(() => {
    if (!target || !size.w) return
    setMoved(false)
    flyTo(target.bbox, camRef.current ? (target.dur ?? 900) : 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, size.w > 0])

  // 창 크기·아래 창 높이가 바뀌면, 손으로 안 움직였을 때만 남은 자리에 다시 맞춤
  const insetKey = insets ? `${insets.top}|${insets.bottom}|${insets.left}|${insets.right}|${size.w}|${size.h}` : ''
  useEffect(() => {
    if (!target || !camRef.current || moved.current) return
    flyTo(target.bbox, 450)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insetKey])

  useImperativeHandle(apiRef, () => ({
    recenter: () => {
      setMoved(false)
      if (target) flyTo(target.bbox)
    },
    flyTo: (bbox, dur) => flyTo(bbox, dur),
  }))

  // ---------- 손가락·마우스 ----------
  const local = (e) => {
    const r = wrapRef.current.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const g = gesture.current
    g.pointers.set(e.pointerId, local(e))
    if (g.pointers.size === 1) g.dragged = false
    beginGesture()
  }

  const beginGesture = () => {
    const g = gesture.current
    const pts = [...g.pointers.values()]
    if (!camRef.current) return
    if (pts.length === 1) g.start = { type: 'pan', p: pts[0], cam: camRef.current }
    else if (pts.length >= 2) {
      const [a, b] = pts
      g.start = {
        type: 'pinch',
        mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
        cam: camRef.current,
      }
    }
  }

  const onPointerMove = (e) => {
    const g = gesture.current
    if (!g.pointers.has(e.pointerId) || !g.start) return
    g.pointers.set(e.pointerId, local(e))
    const pts = [...g.pointers.values()]
    const st = g.start
    if (st.type === 'pan' && pts.length === 1) {
      const dx = pts[0][0] - st.p[0]
      const dy = pts[0][1] - st.p[1]
      if (!g.dragged && Math.hypot(dx, dy) < DRAG_PX) return
      if (!g.dragged) {
        g.dragged = true
        try {
          wrapRef.current.setPointerCapture(e.pointerId)
        } catch {
          /* 무시 */
        }
      }
      stopAnim()
      setCamBoth({ x: st.cam.x - dx * st.cam.s, y: st.cam.y - dy * st.cam.s, s: st.cam.s })
      setMoved(true)
    } else if (st.type === 'pinch' && pts.length >= 2) {
      const [a, b] = pts
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1
      const s = Math.min(maxS, Math.max(minS, (st.cam.s * st.d) / d))
      const wx = st.cam.x + st.mid[0] * st.cam.s
      const wy = st.cam.y + st.mid[1] * st.cam.s
      g.dragged = true
      stopAnim()
      setCamBoth({ x: wx - mid[0] * s, y: wy - mid[1] * s, s })
      setMoved(true)
    }
  }

  const onPointerUp = (e) => {
    const g = gesture.current
    if (!g.pointers.has(e.pointerId)) return
    g.pointers.delete(e.pointerId)
    if (g.dragged) suppressClick.current = true // 끈 것은 누른 것으로 보지 않는다
    if (g.pointers.size > 0) beginGesture()
    else g.start = null
  }

  // 휠 확대 (passive 아님: 페이지가 같이 움직이지 않게)
  useEffect(() => {
    const el = wrapRef.current
    const onWheel = (e) => {
      e.preventDefault()
      const c = camRef.current
      if (!c) return
      stopAnim()
      const [px, py] = local(e)
      const k = Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016))
      const s = Math.min(maxS, Math.max(minS, c.s * k))
      const wx = c.x + px * c.s
      const wy = c.y + py * c.s
      setCamBoth({ x: wx - px * s, y: wy - py * s, s })
      setMoved(true)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [minS, maxS, setMoved])

  const onClickCapture = (e) => {
    if (suppressClick.current) {
      suppressClick.current = false
      e.stopPropagation()
      e.preventDefault()
    }
  }

  const onClick = (e) => {
    if (!onMapClick || !camRef.current) return
    const [px, py] = local(e)
    const c = camRef.current
    onMapClick(c.x + px * c.s, c.y + py * c.s)
  }

  const vb = cam && size.w ? `${cam.x} ${cam.y} ${size.w * cam.s} ${size.h * cam.s}` : '0 0 1 1'

  return (
    <div
      ref={wrapRef}
      className="map"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClickCapture={onClickCapture}
    >
      <svg viewBox={vb} preserveAspectRatio="xMidYMid meet" onClick={onClick} width="100%" height="100%">
        {cam && size.w ? render(cam.s, cam) : null}
      </svg>
    </div>
  )
}
