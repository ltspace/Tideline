import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '../hooks/usePresence'

/** 应用内对话框：取代 window.confirm / window.prompt。
 *  浏览器原生弹窗顶着「此网页显示」的系统 chrome，是最刺破"私人档案室"幻觉的瞬间；
 *  原生 <dialog showModal> 免费提供焦点圈禁、Esc 取消、顶层渲染。
 *  DialogHost 挂在 App 根部，confirmDialog / promptDialog 在任何地方直接 await。 */

interface DialogOpts {
  title: string
  body?: string
  confirmLabel?: string
  danger?: boolean
  /** 有 prompt 字段即为输入型对话框 */
  prompt?: { placeholder?: string; multiline?: boolean }
}

type Pending = DialogOpts & { id: number; resolve: (v: boolean | string | null) => void }

let nextDialogId = 1
let enqueue: ((p: Pending) => void) | null = null

/** 确认对话框：resolve true=确认 / false=取消。 */
export function confirmDialog(opts: Omit<DialogOpts, 'prompt'>): Promise<boolean> {
  return new Promise((resolve) =>
    enqueue?.({ ...opts, id: nextDialogId++, resolve: (v) => resolve(v === true) }),
  )
}

/** 输入对话框：resolve 输入文本 / null=取消。 */
export function promptDialog(opts: DialogOpts): Promise<string | null> {
  return new Promise((resolve) =>
    enqueue?.({
      prompt: {},
      ...opts,
      id: nextDialogId++,
      resolve: (v) => resolve(typeof v === 'string' ? v : null),
    }),
  )
}

export function DialogHost() {
  const [cur, setCur] = useState<Pending | null>(null)
  const [closing, setClosing] = useState(false)
  const [text, setText] = useState('')
  const ref = useRef<HTMLDialogElement>(null)
  const activeIdRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)

  useEffect(() => {
    enqueue = (p) => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
      activeIdRef.current = p.id
      setClosing(false)
      setText('')
      setCur(p)
    }
    return () => {
      enqueue = null
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const el = ref.current
    if (cur && el && !el.open) {
      el.showModal()
    }
  }, [cur])

  if (!cur) return null

  function settle(v: boolean | string | null) {
    if (!cur || closing) return
    const settlingId = cur.id
    cur.resolve(v)
    setClosing(true)
    const wait = prefersReducedMotion() ? 60 : 150
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      if (activeIdRef.current !== settlingId) return
      ref.current?.close()
      activeIdRef.current = null
      setClosing(false)
      setCur(null)
    }, wait)
  }

  const isPrompt = !!cur.prompt

  return (
    <dialog
      ref={ref}
      className={`dialog${closing ? ' is-closing' : ''}`}
      onCancel={(e) => {
        e.preventDefault()
        settle(isPrompt ? null : false)
      }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) settle(isPrompt ? null : false)
      }}
    >
      <form
        method="dialog"
        className="stack-2"
        onSubmit={(e) => {
          e.preventDefault()
          settle(isPrompt ? text : true)
        }}
      >
        <h3 className="dialog-title">{cur.title}</h3>
        {cur.body && <p className="dialog-body">{cur.body}</p>}
        {isPrompt &&
          (cur.prompt!.multiline ? (
            <textarea
              placeholder={cur.prompt!.placeholder}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoFocus
            />
          ) : (
            <input
              placeholder={cur.prompt!.placeholder}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoFocus
            />
          ))}
        <div className="dialog-actions">
          <button type="button" className="quiet" onClick={() => settle(isPrompt ? null : false)}>
            取消
          </button>
          <button type="submit" className={`primary ${cur.danger ? 'danger-fill' : ''}`}>
            {cur.confirmLabel ?? '确认'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
