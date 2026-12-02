import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'

export async function readConfig(path) {
  const raw = await readFile(path, 'utf8')
  let config
  try {
    config = JSON.parse(raw)
  } catch {
    // A JSON parser error can quote the line containing the Git token.
    throw new Error('Invalid JSON in the Overleaf configuration file.')
  }
  if (!Array.isArray(config?.projectIds) || !config.projectIds.every((id) => typeof id === 'string')
    || (config.gitToken != null && typeof config.gitToken !== 'string')) {
    throw new Error('Expected a Git token and a list of project IDs in the Overleaf configuration file.')
  }
  return { ...config, gitToken: config.gitToken ?? '' }
}

export async function writeConfig(path, value) {
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600 })
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

function response(value, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function createSettingsRoute(configPath, startup) {
  function status(config) {
    return response({
      projectIds: config.projectIds,
      hasGitToken: Boolean(config.gitToken),
      restartRequired: config.gitToken !== startup.gitToken
        || !isDeepStrictEqual(config.projectIds, startup.projectIds),
    })
  }

  async function save(update) {
    if (update?.projectIds === undefined && update?.gitToken === undefined) {
      return response({ error: 'invalidRequest' }, 400)
    }
    const next = await readConfig(configPath)
    if (update.projectIds !== undefined) {
      if (!Array.isArray(update.projectIds) || !update.projectIds.every((id) => typeof id === 'string')) {
        return response({ error: 'invalidProjects' }, 400)
      }
      next.projectIds = [...new Set(update.projectIds.map((id) => id.trim()).filter(Boolean))]
      if (next.projectIds.some((id) => /[\s/\\?#]/.test(id))) {
        return response({ error: 'invalidProjects' }, 400)
      }
    }
    const token = update.gitToken
    if (token != null && (typeof token !== 'string' || /\s/.test(token.trim()))) {
      return response({ error: 'invalidToken' }, 400)
    }

    // Only an explicit removal clears the stored token.
    next.gitToken = token === null ? '' : token?.trim() || next.gitToken
    await writeConfig(configPath, next)
    return status(next)
  }

  let pending = Promise.resolve()
  return {
    path: '/api/dsh-overleaf/config',
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        if (request.method === 'GET') return status(await readConfig(configPath))
        if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } })
        if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return response({ error: 'invalidRequest' }, 415)
        }
        let update
        try {
          update = await request.json()
        } catch {
          return response({ error: 'invalidRequest' }, 400)
        }
        // Serialize read/modify/write so overlapping edits to different fields both survive.
        const write = pending.then(() => save(update))
        pending = write.catch(() => {})
        return await write
      } catch {
        return response({ error: 'configFileError' }, 500)
      }
    },
  }
}
