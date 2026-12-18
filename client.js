/**
 * dsh-server-ops-desktop — browser half.
 *
 * Registers a sidebar panel entry (sidebar.panellist) plus the matching main
 * panel (main, keyed by the same id), and talks to the Host half over the
 * exact route /server-ops/api.
 */
window.__ModuleLoader__.load({
  id: 'dsh-server-ops-desktop',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef } = React

    const PANEL_ID = 'server-ops'
    const API = '/server-ops/api'

    const C = {
      text: 'var(--dsw-alias-text-primary, inherit)',
      dim: 'var(--dsw-alias-text-secondary, #8b95a5)',
      border: 'var(--dsw-alias-border-default, rgba(128,128,128,.28))',
      card: 'var(--dsw-alias-bg-elevated, rgba(128,128,128,.07))',
      accent: 'var(--dsw-alias-accent-default, #4fa3ff)',
      good: 'var(--dsw-alias-status-success, #3fb950)',
      bad: 'var(--dsw-alias-status-danger, #f85149)',
      warn: 'var(--dsw-alias-status-warning, #d29922)',
    }

    async function call(action, extra) {
      const body = Object.assign({ action }, extra || {})
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const text = await res.text()
      let json = {}
      try { json = text ? JSON.parse(text) : {} } catch { throw new Error('返回不是 JSON: ' + text.slice(0, 120)) }
      if (!res.ok) throw new Error(json.error || 'HTTP ' + res.status)
      return json
    }

    function ServerIcon(props) {
      const size = (props && props.size) || 18
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true,
        style: { display: 'block' },
      },
        h('rect', { x: 3, y: 4, width: 18, height: 6.5, rx: 2, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7 }),
        h('rect', { x: 3, y: 13.5, width: 18, height: 6.5, rx: 2, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7 }),
        h('circle', { cx: 6.6, cy: 7.25, r: 1.05, fill: 'currentColor' }),
        h('circle', { cx: 6.6, cy: 16.75, r: 1.05, fill: 'currentColor' }),
      )
    }

    const styles = {
      wrap: { padding: '20px 22px 28px', color: C.text, fontSize: '13px', lineHeight: 1.55, maxWidth: '860px' },
      h1: { fontSize: '17px', fontWeight: 600, margin: '0 0 2px' },
      sub: { color: C.dim, fontSize: '12px', marginBottom: '16px' },
      row: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' },
      card: { background: C.card, border: '1px solid ' + C.border, borderRadius: '10px', padding: '14px 16px', marginBottom: '14px' },
      btn: { appearance: 'none', border: '1px solid ' + C.border, background: 'transparent', color: C.text, borderRadius: '7px', padding: '5px 11px', fontSize: '12px', cursor: 'pointer', font: 'inherit' },
      btnPrimary: { appearance: 'none', border: '1px solid ' + C.accent, background: C.accent, color: '#fff', borderRadius: '7px', padding: '5px 12px', fontSize: '12px', cursor: 'pointer', fontWeight: 500, font: 'inherit' },
      btnDanger: { appearance: 'none', border: '1px solid ' + C.border, background: 'transparent', color: C.bad, borderRadius: '7px', padding: '3px 9px', fontSize: '11px', cursor: 'pointer', font: 'inherit' },
      input: { background: 'transparent', border: '1px solid ' + C.border, color: C.text, borderRadius: '6px', padding: '5px 8px', fontSize: '12px', outline: 'none', font: 'inherit', minWidth: '0' },
      label: { display: 'block', color: C.dim, fontSize: '11px', marginBottom: '3px' },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '10px 18px', marginTop: '10px' },
      kv: { fontSize: '12px' },
      kvk: { color: C.dim, fontSize: '11px' },
      srvRow: { display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', borderRadius: '8px', border: '1px solid ' + C.border, marginBottom: '7px' },
      dot: { width: '8px', height: '8px', borderRadius: '50%', flex: '0 0 auto' },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11px', wordBreak: 'break-all' },
      err: { color: C.bad, fontSize: '12px', marginTop: '6px' },
      hint: { color: C.dim, fontSize: '11.5px', marginTop: '6px' },
    }

    function statusTone(entry) {
      if (!entry) return { color: C.border, label: '未检测' }
      if (entry.ok) return { color: C.good, label: '在线' }
      return { color: C.bad, label: '离线' }
    }

    function Panel() {
      const [loading, setLoading] = useState(true)
      const [fatal, setFatal] = useState('')
      const [servers, setServers] = useState([])
      const [selectedId, setSelectedId] = useState('')
      const [publicKey, setPublicKey] = useState('')
      const [statuses, setStatuses] = useState({})
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState('')
      const [showForm, setShowForm] = useState(false)
      const [form, setForm] = useState({ name: '', host: '', port: '22', user: 'root' })
      const [renamingId, setRenamingId] = useState('')
      const [renameValue, setRenameValue] = useState('')
      const alive = useRef(true)

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const applyList = useCallback((payload) => {
        if (!alive.current) return
        if (Array.isArray(payload.servers)) setServers(payload.servers)
        if (typeof payload.selectedId === 'string') setSelectedId(payload.selectedId)
        if (typeof payload.publicKey === 'string') setPublicKey(payload.publicKey)
      }, [])

      const probeOne = useCallback(async (id) => {
        if (!id) return
        setBusy('probe:' + id)
        try {
          const out = await call('probe', { id })
          if (!alive.current) return
          applyList(out)
          setStatuses((prev) => Object.assign({}, prev, { [id]: out.ok ? { ok: true, status: out.status } : { ok: false, error: out.error } }))
          if (!out.ok) setNotice(out.error || '巡检失败')
        } catch (e) {
          if (alive.current) setNotice(String(e.message || e))
        } finally {
          if (alive.current) setBusy('')
        }
      }, [applyList])

      const reload = useCallback(async (autoProbe) => {
        setLoading(true); setFatal('')
        try {
          const out = await call('list')
          if (!alive.current) return
          applyList(out)
          setLoading(false)
          if (autoProbe !== false && out.selectedId) probeOne(out.selectedId)
        } catch (e) {
          if (alive.current) { setFatal(String(e.message || e)); setLoading(false) }
        }
      }, [applyList, probeOne])

      useEffect(() => { reload(true) }, [reload])

      const onAdd = useCallback(async () => {
        setBusy('add'); setNotice('')
        try {
          const out = await call('add', {
            server: { name: form.name, host: form.host.trim(), port: Number(form.port) || 22, user: form.user.trim() || 'root' },
          })
          if (!alive.current) return
          applyList(out)
          if (out.server) {
            setStatuses((prev) => Object.assign({}, prev, {
              [out.server.id]: out.status ? { ok: true, status: out.status } : { ok: false, error: out.error || '未连通' },
            }))
          }
          setShowForm(false)
          setForm({ name: '', host: '', port: '22', user: 'root' })
          setNotice(out.error ? ('已保存，但巡检失败：' + out.error) : '已添加并连通')
        } catch (e) {
          if (alive.current) setNotice(String(e.message || e))
        } finally {
          if (alive.current) setBusy('')
        }
      }, [applyList, form])

      const onRemove = useCallback(async (id) => {
        setBusy('remove:' + id); setNotice('')
        try {
          const out = await call('remove', { id })
          if (!alive.current) return
          applyList(out)
          setStatuses((prev) => { const next = Object.assign({}, prev); delete next[id]; return next })
          setNotice('已删除')
        } catch (e) {
          if (alive.current) setNotice(String(e.message || e))
        } finally {
          if (alive.current) setBusy('')
        }
      }, [applyList])

      const beginRename = useCallback((server) => {
        setRenamingId(server.id)
        setRenameValue(server.name)
        setNotice('')
      }, [])

      const cancelRename = useCallback(() => {
        setRenamingId('')
        setRenameValue('')
      }, [])

      const submitRename = useCallback(async () => {
        const id = renamingId
        if (!id) return
        setBusy('rename:' + id); setNotice('')
        try {
          const out = await call('rename', { id, name: renameValue })
          if (!alive.current) return
          applyList(out)
          setRenamingId('')
          setRenameValue('')
          setNotice('已改名')
        } catch (e) {
          if (alive.current) setNotice(String(e.message || e))
        } finally {
          if (alive.current) setBusy('')
        }
      }, [applyList, renamingId, renameValue])

      const onSelect = useCallback(async (id) => {
        setBusy('select:' + id)
        try {
          const out = await call('select', { id })
          if (!alive.current) return
          applyList(out)
          probeOne(id)
        } catch (e) {
          if (alive.current) setNotice(String(e.message || e))
        } finally {
          if (alive.current) setBusy('')
        }
      }, [applyList, probeOne])

      const onProbeAll = useCallback(async () => {
        setBusy('all'); setNotice('')
        try {
          const out = await call('probeAll')
          if (!alive.current) return
          applyList(out)
          const next = {}
          const results = out.results || {}
          for (const id of Object.keys(results)) {
            const r = results[id]
            next[id] = r.ok ? { ok: true, status: r.status } : { ok: false, error: r.error }
          }
          setStatuses(next)
          const failed = Object.keys(next).filter((k) => !next[k].ok).length
          setNotice(failed ? (Object.keys(next).length - failed) + ' 台在线，' + failed + ' 台异常' : '全部在线')
        } catch (e) {
          if (alive.current) setNotice(String(e.message || e))
        } finally {
          if (alive.current) setBusy('')
        }
      }, [applyList])

      const onCopyKey = useCallback(async () => {
        try {
          await navigator.clipboard.writeText(publicKey)
          setNotice('公钥已复制，粘贴到服务器 ~/.ssh/authorized_keys')
        } catch {
          setNotice('复制失败，请手动选中公钥文本')
        }
      }, [publicKey])

      const cur = servers.find((s) => s.id === selectedId) || servers[0] || null
      const curEntry = cur ? statuses[cur.id] : null
      const curStatus = curEntry && curEntry.ok ? curEntry.status : null

      if (loading) return h('div', { style: styles.wrap }, h('div', { style: styles.sub }, '正在加载服务器列表…'))
      if (fatal) {
        return h('div', { style: styles.wrap },
          h('div', { style: styles.h1 }, '服务器管家'),
          h('div', { style: styles.err }, '加载失败：' + fatal),
          h('div', { style: styles.hint }, '确认 DSH 的 web server 已启用（Host 半边需要 ctx.webServer）。'),
        )
      }

      const header = h('div', { style: { marginBottom: '16px' } },
        h('div', { style: styles.h1 }, '服务器管家'),
        h('div', { style: styles.sub }, 'SSH 密钥认证 · 状态来自远端实时探测'),
        h('div', { style: styles.row },
          h('button', { style: styles.btnPrimary, onClick: onProbeAll, disabled: busy === 'all' || !servers.length }, busy === 'all' ? '巡检中…' : '巡检全部'),
          h('button', { style: styles.btn, onClick: () => reload(true), disabled: !!busy }, '刷新'),
          h('button', { style: styles.btn, onClick: () => setShowForm((v) => !v) }, showForm ? '收起表单' : '添加服务器'),
        ),
        notice ? h('div', { style: styles.hint }, notice) : null,
      )

      const formCard = showForm ? h('div', { style: styles.card },
        h('div', { style: { fontWeight: 600, marginBottom: '10px' } }, '添加服务器'),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' } },
          h('div', null, h('label', { style: styles.label }, '名称（选填）'), h('input', { style: Object.assign({}, styles.input, { width: '100%' }), value: form.name, placeholder: '留空用地址', onChange: (e) => setForm(Object.assign({}, form, { name: e.target.value })) })),
          h('div', null, h('label', { style: styles.label }, '地址'), h('input', { style: Object.assign({}, styles.input, { width: '100%' }), value: form.host, placeholder: 'IP 或域名', onChange: (e) => setForm(Object.assign({}, form, { host: e.target.value })) })),
          h('div', null, h('label', { style: styles.label }, '端口'), h('input', { style: Object.assign({}, styles.input, { width: '100%' }), value: form.port, onChange: (e) => setForm(Object.assign({}, form, { port: e.target.value })) })),
          h('div', null, h('label', { style: styles.label }, '账号'), h('input', { style: Object.assign({}, styles.input, { width: '100%' }), value: form.user, onChange: (e) => setForm(Object.assign({}, form, { user: e.target.value })) })),
        ),
        h('div', { style: styles.row },
          h('button', { style: Object.assign({}, styles.btnPrimary, { marginTop: '12px' }), onClick: onAdd, disabled: busy === 'add' }, busy === 'add' ? '正在连接…' : '保存并连接'),
        ),
        h('div', { style: styles.hint }, '仅支持密钥认证：先点下方「复制公钥」，粘到目标机 ~/.ssh/authorized_keys。'),
      ) : null

      const keyCard = h('div', { style: styles.card },
        h('div', { style: styles.row, justifyContent: 'space-between' },
          h('div', { style: { fontWeight: 600 } }, '本机公钥'),
          h('button', { style: styles.btn, onClick: onCopyKey }, '复制公钥'),
        ),
        h('div', { style: Object.assign({}, styles.mono, { marginTop: '6px', color: C.dim }) }, publicKey || '（未找到 dsh_server_ops.pub）'),
      )

      const currentCard = cur ? h('div', { style: styles.card },
        h('div', { style: styles.row, justifyContent: 'space-between' },
          h('div', null,
            h('div', { style: { fontWeight: 600, fontSize: '14px' } }, cur.name),
            h('div', { style: Object.assign({}, styles.mono, { color: C.dim }) }, cur.user + '@' + cur.host + ':' + cur.port),
          ),
          h('div', { style: styles.row },
            h('span', { style: Object.assign({}, styles.dot, { background: statusTone(curEntry).color }) }),
            h('span', { style: { fontSize: '12px', color: statusTone(curEntry).color } }, statusTone(curEntry).label),
            h('button', { style: styles.btn, onClick: () => probeOne(cur.id), disabled: busy === 'probe:' + cur.id }, busy === 'probe:' + cur.id ? '检测中…' : '测试'),
          ),
        ),
        curStatus ? h('div', { style: styles.grid },
          [['负载', curStatus.load], ['内存', curStatus.mem], ['磁盘', curStatus.disk], ['CPU 核', curStatus.cores], ['系统', curStatus.os], ['主机名', curStatus.hostname], ['运行时间', curStatus.uptime], ['检查时间', curStatus.checked]].map((kv) =>
            h('div', { key: kv[0], style: styles.kv }, h('div', { style: styles.kvk }, kv[0]), h('div', null, kv[1] || '—')),
          ),
        ) : (curEntry && !curEntry.ok ? h('div', { style: styles.err }, curEntry.error) : h('div', { style: styles.hint }, '尚未检测')),
      ) : null

      const list = servers.length
        ? h('div', { style: styles.card },
          h('div', { style: { fontWeight: 600, marginBottom: '10px' } }, '已保存服务器（' + servers.length + '）'),
          servers.map((s) => {
            const entry = statuses[s.id]
            const tone = statusTone(entry)
            const active = s.id === (cur ? cur.id : '')
            const editing = renamingId === s.id
            return h('div', { key: s.id, style: Object.assign({}, styles.srvRow, active ? { borderColor: C.accent } : null) },
              h('span', { style: Object.assign({}, styles.dot, { background: tone.color }) }),
              editing
                ? h('div', { style: { flex: '1 1 auto', minWidth: '0', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
                    h('input', {
                      style: Object.assign({}, styles.input, { flex: '1 1 auto', minWidth: '90px' }),
                      value: renameValue,
                      autoFocus: true,
                      maxLength: 40,
                      placeholder: '新的服务器名称',
                      onChange: (e) => setRenameValue(e.target.value),
                      onKeyDown: (e) => {
                        if (e.key === 'Enter') { e.preventDefault(); submitRename() }
                        else if (e.key === 'Escape') { e.preventDefault(); cancelRename() }
                      },
                    }),
                    h('button', { style: styles.btnPrimary, onClick: submitRename, disabled: busy === 'rename:' + s.id }, busy === 'rename:' + s.id ? '保存中…' : '保存'),
                    h('button', { style: styles.btn, onClick: cancelRename, disabled: !!busy }, '取消'),
                  )
                : h('div', { style: { flex: '1 1 auto', minWidth: '0' } },
                    h('div', { style: { fontSize: '12.5px', fontWeight: active ? 600 : 400 } }, s.name + (active ? ' · 当前' : '')),
                    h('div', { style: Object.assign({}, styles.mono, { color: C.dim }) }, s.user + '@' + s.host + ':' + s.port),
                  ),
              editing ? null : h('button', { style: styles.btn, onClick: () => beginRename(s), disabled: !!busy }, '改名'),
              editing ? null : h('button', { style: styles.btn, onClick: () => onSelect(s.id), disabled: !!busy }, active ? '已选' : '切换'),
              editing ? null : h('button', { style: styles.btnDanger, onClick: () => onRemove(s.id), disabled: !!busy }, '删除'),
            )
          }),
        )
        : h('div', { style: styles.card }, h('div', { style: styles.hint }, '还没有服务器，点「添加服务器」开始。'))

      return h('div', { style: styles.wrap }, header, formCard, currentCard, list, keyCard)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          label: '服务器管家',
        }, ServerIcon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, Panel))
      },
    }
  },
})
