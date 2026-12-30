import { useState, type ClipboardEvent } from 'react'
import { Icon } from './ChatIcon'
import { Bandit } from './Bandit'

// A single native field keeps selection and keyboard navigation across all five cells.
export function CodeInput({ value, onChange, disabled, name, label, required, onPaste, onError }: {
  value: string; onChange(value: string): void; disabled: boolean; name: 'roomCode' | 'replacement'; label: string
  required?: boolean; onPaste?(event: ClipboardEvent<HTMLInputElement>): void; onError(message: string): void
}) {
  function update(text: string) {
    if (!/^[a-zA-Z]{0,5}$/.test(text)) {
      onError('邀请码只用 5 位英文字母。')
      return
    }
    onError('')
    onChange(text.toUpperCase())
  }
  return <div className="code-input">
    {[0, 1, 2, 3, 4].map(i => <span key={i} aria-hidden="true" className={i < value.length ? 'filled' : ''}/>)}
    <input name={name} aria-label={label} maxLength={5} autoComplete="off" autoCapitalize="characters"
      autoFocus={name === 'replacement'} spellCheck={false} required={required} disabled={disabled} value={value}
      onChange={e => update(e.target.value)} onPaste={e => {
        onPaste?.(e)
        if (e.defaultPrevented) return
        const text = e.clipboardData.getData('text').trim()
        // Replace all five letters together and never silently truncate a longer code.
        if (/^[a-zA-Z]{1,4}$/.test(text)) return
        e.preventDefault()
        update(text)
      }}/>
  </div>
}

export function InvitationCard({ code, address, notice, copy, rotate, rotating, onError }: {
  code: string; address: string; notice: string; copy(codeOnly?: boolean): void
  rotate?(code: string): void; rotating: boolean; onError(message: string): void
}) {
  const [replacement, setReplacement] = useState<string>()
  const editing = rotate && replacement !== undefined
  return <div className="chat-log access-view">
    <section className="access-body" aria-label="房间邀请">
      <div className="invite-ticket">
        <div className="ticket-top">
          <div className="ticket-art" aria-hidden="true">
            <Icon name="spark"/><Bandit pose="greet" size={256}/><Icon name="spark"/>
          </div>
          <h1><Icon name="paw"/>房间邀请码</h1>
          <span className="ticket-address" title={address}>{address}</span>
          <div className="ticket-code" role="group" aria-label={'当前邀请码 ' + code}>
            {Array.from(code, (letter, i) => <strong key={i}>{letter}</strong>)}
          </div>
        </div>
        <div className="ticket-bottom">
          {editing ? <form className="change-form" onSubmit={e => { e.preventDefault(); rotate(replacement) }}>
            <div className="code-label">
              <strong>新邀请码</strong><small>5 位字母，留空随机生成</small>
            </div>
            <CodeInput name="replacement" label="新邀请码" value={replacement}
              onChange={setReplacement} disabled={rotating} onError={onError}/>
            <small>旧码和旧链接将失效，在线成员不受影响。</small>
            <div className="ticket-actions">
              <button type="button" disabled={rotating} onClick={() => { setReplacement(undefined); onError('') }}>取消</button>
              <button className="ticket-primary" name="rotateCode" disabled={rotating}>
                {rotating ? '更新中…' : replacement ? '确认换码' : '随机换码'}
              </button>
            </div>
          </form> : <div className="ticket-actions">
            <button className="ticket-primary" name="copyCode" onClick={() => copy(true)}>
              <Icon name={notice.startsWith('已复制邀请码') ? 'check' : 'copy'}/>复制邀请码
            </button>
            <button name="copyLink" onClick={() => copy()}>
              <Icon name={notice.startsWith('已复制邀请链接') ? 'check' : 'link'}/>复制链接
            </button>
          </div>}
        </div>
      </div>
      {!editing && <div className="ticket-hint" role="status">{notice || '朋友在同一服务器输入邀请码即可加入'}</div>}
      {rotate && !editing && <button className="change-code" name="changeCode" onClick={() => { setReplacement(''); onError('') }}>
        <Icon name="refresh"/>更换邀请码
      </button>}
    </section>
  </div>
}
