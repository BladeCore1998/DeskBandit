import type { UpdateCommand, UpdateStatus } from '../../shared/updates.mts'

function amount(bytes = 0) {
  return bytes < 1048576 ? Math.ceil(bytes / 1024) + ' KiB' : (bytes / 1048576).toFixed(2) + ' MiB'
}

export function SoftwareUpdate({ state, action, back }: {
  state: UpdateStatus; action: (command: UpdateCommand) => void; back: () => void
}) {
  const { phase, next, done, bytes, full } = state
  const active = ['checking', 'planning', 'downloading'].includes(phase)
  const label = {
    disabled: '当前构建未启用在线更新', idle: '检查 GitHub 上的最新版本', checking: '正在检查新版本…',
    current: '已是最新版本', available: '发现新版本', planning: '正在比对本地文件…',
    planned: (full ? '完整更新' : '增量更新') + ' · ' + amount(bytes),
    downloading: amount(done) + ' / ' + amount(bytes), ready: '校验通过，可以重启升级',
    installing: '正在退出并升级…', failed: '暂时无法更新'
  }[phase]
  return <section className="software">
    <div className="software-version">当前版本 {state.version}{next && !['idle', 'failed'].includes(phase) && ' → ' + next}</div>
    <strong aria-live="polite">{label}</strong>
    {phase === 'downloading' && <progress value={done || 0} max={bytes || 1}/>}
    <div className="software-notes">
      {state.message || (phase === 'disabled' ? '请使用 GitHub Releases 中带有更新公钥的正式发行版。' :
        state.notes || '检查时只获取版本信息。下载前会显示预计大小，重启后生效。')}
    </div>
    {phase !== 'disabled' && <label><input type="checkbox" checked={state.automatic}
      onChange={() => action('auto')}/>启动时自动检查更新</label>}
    {phase === 'failed' && <button className="release-page" onClick={() => action('manual')}>打开 GitHub 发布页 ↗</button>}
    <div className="sheet-options">
      <button onClick={back}>返回设置</button>
      {phase !== 'disabled' && phase !== 'installing' && <button className="commit"
        onClick={() => action(active ? 'cancel' : phase === 'planned' ? 'download' : phase === 'ready' ? 'install' : 'check')}>
        {active ? '取消' : phase === 'planned' ? (full ? '下载完整包' : '下载更新') :
          phase === 'ready' ? '重启升级' : phase === 'available' ? '计算下载量' : '检查更新'}
      </button>}
    </div>
  </section>
}
