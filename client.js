window.__ModuleLoader__.load({
  id: 'dsh-overleaf',
  factory(require) {
    const { createElement: h, useEffect, useId, useState } = require('react')
    const { Button } = require('@deepseek-ai/dsh-client-ui-primitives')

    const messages = {
      en: {
        projects: 'Project IDs',
        projectsHint: 'Enter one ID per line, from the end of each Overleaf project URL.',
        token: 'Shared Git token',
        tokenSet: 'A token is saved. Leave this field blank to keep it.',
        tokenMissing: 'No token saved. Use a token from Overleaf Account Settings → Git Integration.',
        remove: 'Remove the saved token',
        restart: 'Restart DSH after saving to apply your changes.',
        pending: 'Changes saved. Restart DSH to apply them.',
        loading: 'Loading Overleaf settings…',
        save: 'Save changes',
        saving: 'Saving…',
        retry: 'Retry',
        loadError: 'Could not load the Overleaf configuration.',
        saveError: 'Could not save the Overleaf configuration.',
        invalidProjects: 'Enter only the ID from each project URL, one per line, without spaces.',
        invalidToken: 'The Git token cannot contain whitespace.',
      },
      zh: {
        projects: '项目 ID',
        projectsHint: '从 Overleaf 项目网址末尾复制 ID，每行填写一个。',
        token: '共享 Git 令牌',
        tokenSet: '已保存令牌。留空即可保留当前令牌。',
        tokenMissing: '尚未保存令牌。可在 Overleaf 账户设置的 Git Integration 中创建。',
        remove: '移除已保存的令牌',
        restart: '保存后请重启 DSH，使配置生效。',
        pending: '更改已保存，请重启 DSH 使其生效。',
        loading: '正在加载 Overleaf 配置…',
        save: '保存更改',
        saving: '正在保存…',
        retry: '重试',
        loadError: '无法读取 Overleaf 配置。',
        saveError: '无法保存 Overleaf 配置。',
        invalidProjects: '请填写项目网址末尾的 ID，每行一个，ID 中不能有空格。',
        invalidToken: 'Git 令牌不能包含空白字符。',
      },
    }

    const field = { display: 'grid', gap: 6 }
    const hint = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }
    const input = {
      width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 8,
      border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-base)',
      color: 'var(--dsw-alias-label-primary)', font: 'inherit',
    }

    function Settings({ t }) {
      const id = useId()
      const [status, setStatus] = useState(null)
      const [projects, setProjects] = useState('')
      const [token, setToken] = useState('')
      const [removeToken, setRemoveToken] = useState(false)
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState('')
      const [attempt, setAttempt] = useState(0)
      const path = 'api/dsh-overleaf/config'

      useEffect(() => {
        const controller = new AbortController()
        async function load() {
          try {
            const result = await fetch(path, { signal: controller.signal })
            if (!result.ok) throw new Error()
            const saved = await result.json()
            setProjects(saved.projectIds.join('\n'))
            setStatus(saved)
          } catch {
            if (!controller.signal.aborted) setError('loadError')
          }
        }
        load()
        return () => controller.abort()
      }, [attempt])

      async function save(event) {
        event.preventDefault()
        setSaving(true)
        setError('')
        const update = {}
        if (projects !== status.projectIds.join('\n')) update.projectIds = projects.split('\n')
        if (removeToken) update.gitToken = null
        else if (token) update.gitToken = token
        try {
          const result = await fetch(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(update),
          })
          const saved = await result.json()
          if (!result.ok) {
            setError(['invalidProjects', 'invalidToken'].includes(saved.error) ? saved.error : 'saveError')
            return
          }
          setProjects(saved.projectIds.join('\n'))
          setStatus(saved)
          setToken('')
          setRemoveToken(false)
        } catch {
          setError('saveError')
        } finally {
          setSaving(false)
        }
      }

      if (!status) {
        if (!error) return h('p', { role: 'status' }, t('loading'))
        function retry() {
          setError('')
          setAttempt(attempt + 1)
        }
        return h('div', null, h('p', { role: 'alert' }, t(error)),
          h(Button, { onClick: retry }, t('retry')))
      }
      const dirty = projects !== status.projectIds.join('\n') || Boolean(token) || removeToken
      return h('form', {
        onSubmit: save, style: { display: 'grid', gap: 16, maxWidth: 560, fontSize: 14 },
      },
      h('div', { style: field },
        h('label', { htmlFor: id + '-projects' }, t('projects')),
        h('textarea', {
          id: id + '-projects', value: projects, rows: 4, spellCheck: false, disabled: saving,
          'aria-describedby': id + '-projects-hint', style: { ...input, resize: 'vertical' },
          onChange: (event) => setProjects(event.target.value),
        }),
        h('span', { id: id + '-projects-hint', style: hint }, t('projectsHint'))),
      h('div', { style: field },
        h('label', { htmlFor: id + '-token' }, t('token')),
        h('input', {
          id: id + '-token', type: 'password', autoComplete: 'new-password', value: token,
          disabled: saving || removeToken, 'aria-describedby': id + '-token-hint', style: input,
          onChange: (event) => setToken(event.target.value),
        }),
        h('span', { id: id + '-token-hint', style: hint }, t(status.hasGitToken ? 'tokenSet' : 'tokenMissing')),
        status.hasGitToken && h('label', null,
          h('input', {
            type: 'checkbox', checked: removeToken, disabled: saving,
            onChange(event) {
              setRemoveToken(event.target.checked)
              setToken('')
            },
          }), ' ', t('remove'))),
      error && h('div', { role: 'alert', style: { color: 'var(--dsw-alias-label-error)' } }, t(error)),
      h('div', { role: 'status', style: hint }, t(status.restartRequired ? 'pending' : 'restart')),
      h('div', null, h(Button, { type: 'submit', variant: 'primary', disabled: !dirty || saving },
        t(saving ? 'saving' : 'save'))))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('dsh-overleaf', messages))
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: 'dsh-overleaf', locale: 'dsh-overleaf',
        }, Settings))
      },
    }
  },
})
