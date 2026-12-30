/**
 * dsh-overleaf client entry.
 *
 * Registers one row in the General settings section (the list slot
 * `settings.general.item`) with a "Reload configuration" button. The button
 * calls the host route /dsh-overleaf/reload and displays the configured
 * projects it returns.
 *
 * This is prebuilt plain JavaScript loaded by window.__ModuleLoader__, so it
 * uses react.createElement instead of JSX.
 */
window.__ModuleLoader__.load({
  id: 'dsh-overleaf',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const react = require('react')

    const ROUTE = '/dsh-overleaf/reload'
    const LOCALE_NAMESPACE = 'dsh-overleaf-reload'

    const messages = {
      en: {
        title: 'Overleaf project configuration',
        description:
          'Reread dsh-overleaf.config.json and restart the Overleaf MCP server, then list the configured projects. The server does not reread the file at other times.',
        reload: 'Reload configuration',
        reloading: 'Reloading…',
        idle: 'Not reloaded yet',
        done: 'Loaded projects',
        noToken: '(no Git token configured)',
        failed: 'Failed',
      },
      zh: {
        title: 'Overleaf 项目配置',
        description:
          '重新读取 dsh-overleaf.config.json 并重启 Overleaf 服务进程，然后列出当前项目。平时服务不会重复读取该文件。',
        reload: '重新读取配置',
        reloading: '读取中…',
        idle: '尚未读取',
        done: '已读取项目',
        noToken: '（未配置 Git token）',
        failed: '失败',
      },
    }

    /** Resolve a route relative to the page base so subpath deployments work. */
    function api(path) {
      const relative = path.replace(/^\/+/, '')
      if (typeof document === 'undefined') return `/${relative}`
      return new URL(relative, document.baseURI).pathname
    }

    const S = {
      wrap: { display: 'flex', flexDirection: 'column', gap: '4px', padding: '16px 0' },
      title: { fontSize: '14px', lineHeight: '22px', color: 'var(--dsw-alias-label-primary)' },
      desc: { fontSize: '13px', lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)' },
      row: { display: 'flex', alignItems: 'center', gap: '10px', marginTop: '6px' },
      button: {
        padding: '5px 12px',
        fontSize: '13px',
        lineHeight: '18px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-secondary)',
        background: 'var(--dsw-alias-bg-elevated)',
        color: 'var(--dsw-alias-label-primary)',
        cursor: 'pointer',
      },
      idle: { fontSize: '13px', lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)' },
      ok: { fontSize: '13px', lineHeight: '20px', color: 'var(--dsw-alias-label-primary)' },
      err: { fontSize: '13px', lineHeight: '20px', color: '#c0392b' },
      list: { display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' },
      code: {
        fontSize: '12px',
        padding: '2px 6px',
        borderRadius: '4px',
        background: 'var(--dsw-alias-bg-sunken)',
        color: 'var(--dsw-alias-label-secondary)',
      },
    }

    function OverleafReloadRow({ t }) {
      const [state, setState] = react.useState({ phase: 'idle' })

      const run = react.useCallback(async () => {
        setState({ phase: 'loading' })
        try {
          const response = await fetch(api(ROUTE), {
            method: 'POST',
            headers: { accept: 'application/json' },
          })
          const body = await response.json().catch(() => null)
          if (!response.ok || !body || body.ok !== true) {
            throw new Error(body && body.error ? body.error : `HTTP ${response.status}`)
          }
          setState({ phase: 'done', body })
        } catch (error) {
          setState({ phase: 'error', message: String((error && error.message) || error) })
        }
      }, [])

      const busy = state.phase === 'loading'

      let status
      if (busy) {
        status = react.createElement('span', { style: S.idle }, t('reloading'))
      } else if (state.phase === 'done') {
        status = react.createElement(
          'span',
          { style: S.ok },
          `${t('done')}: ${state.body.count}${state.body.hasGitToken ? '' : ` ${t('noToken')}`}`,
        )
      } else if (state.phase === 'error') {
        status = react.createElement('span', { style: S.err }, `${t('failed')}: ${state.message}`)
      } else {
        status = react.createElement('span', { style: S.idle }, t('idle'))
      }

      const chips =
        state.phase === 'done' && state.body.count > 0
          ? react.createElement(
              'div',
              { style: S.list },
              state.body.projects.map((project) =>
                react.createElement('code', { key: project.projectId, style: S.code }, project.projectId),
              ),
            )
          : null

      return react.createElement('div', { style: S.wrap }, [
        react.createElement('div', { key: 'title', style: S.title }, t('title')),
        react.createElement('div', { key: 'desc', style: S.desc }, t('description')),
        react.createElement('div', { key: 'row', style: S.row }, [
          react.createElement(
            'button',
            { key: 'btn', type: 'button', onClick: run, disabled: busy, style: S.button },
            t(busy ? 'reloading' : 'reload'),
          ),
          status,
        ]),
        chips,
      ])
    }

    const inject = ['slots', 'locale']

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(LOCALE_NAMESPACE, messages))
      ctx.slots.inject('settings.general.item', () =>
        ctx.slots.register(
          {
            name: 'settings.general.item',
            id: 'dsh-overleaf-config',
            order: 20,
            locale: LOCALE_NAMESPACE,
          },
          OverleafReloadRow,
        ),
      )
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
