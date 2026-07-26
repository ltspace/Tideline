import { useEffect, useRef, useState } from 'react'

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

type Pending = DialogOpts & { resolve: (v: boolean | string | null) => void }

let enqueue: ((p: Pending) => void) | null = null

/** 确认对话框：resolve true=确认 / false=取消。 */
export function confirmDialog(opts: Omit<DialogOpts, 'prompt'>): Promise<boolean> {
  return new Promise((resolve) => enqueue?.({ ...opts, resolve: (v) => resolve(v === true) }))
}

/** 输入对话框：resolve 输入文本 / null=取消。 */
export function promptDialog(opts: DialogOpts): Promise<string | null> {
  return new Promise((resolve) =>
    enqueue?.({
      prompt: {},
      ...opts,
      resolve: (v) => resolve(typeof v === 'string' ? v : null),
    }),
  )
}

export function DialogHost() {
  const [cur, setCur] = useState<Pending | null>(null)
  const [text, setText] = useState('')
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    enqueue = (p) => {
      setText('')
      setCur(p)
    }
    return () => {
      enqueue = null
    }
  }, [])

  useEffect(() => {
    if (cur) ref.current?.showModal()
  }, [cur])

  if (!cur) return null

  function settle(v: boolean | string | null) {
    cur!.resolve(v)
    ref.current?.close()
    setCur(null)
  }

  const isPrompt = !!cur.prompt

  return (
    <dialog
      ref={ref}
      className="dialog"
      onCancel={(e) => {
        e.preventDefault()
        settle(isPrompt ? null : false)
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
