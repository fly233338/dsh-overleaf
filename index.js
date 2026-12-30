import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { apply as applyMcpClient } from '@deepseek-ai/dsh-mcp-client'

const HERE = dirname(fileURLToPath(import.meta.url))
const LAUNCHER = join(HERE, 'launcher.js')

const SERVER_NAME = 'overleaf'
const TOOL_CALL_TIMEOUT_MS = 60_000
const CONFIG_FILE_NAME = 'dsh-overleaf.config.json'
const RUNTIME_CONFIG_FILE_NAME = '.dsh-overleaf.projects.json'
const PID_FILE_NAME = '.overleaf-server.pid'
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const DATA_DIRECTORY = join(DSH_HOME, 'dsh-overleaf')
const CONFIG_PATH = join(DATA_DIRECTORY, CONFIG_FILE_NAME)
const RUNTIME_CONFIG_PATH = join(DATA_DIRECTORY, RUNTIME_CONFIG_FILE_NAME)
const PID_FILE_PATH = join(DATA_DIRECTORY, PID_FILE_NAME)
const EMPTY_CONFIG = { gitToken: '', projectIds: [] }

export const RELOAD_ROUTE_PATH = '/dsh-overleaf/reload'

export const OVERLEAF_SYSTEM_PROMPT =
  'For Overleaf tasks, call mcp__overleaf__list_projects first. Use the returned project id as projectName for subsequent Overleaf tool calls and keep using the selected project id throughout the task. Write operations must include an explicit commitMessage.'

export const name = 'dsh-overleaf'
export const inject = ['tools']

export function buildOverleafMcpConfig(config) {
  return {
    projects: Object.fromEntries(config.projectIds.map((projectId) => [
      projectId,
      {
        projectId,
        gitToken: config.gitToken,
      },
    ])),
  }
}

export async function prepareOverleafConfig(
  configPath = CONFIG_PATH,
  runtimeConfigPath = RUNTIME_CONFIG_PATH,
) {
  await mkdir(dirname(configPath), { recursive: true })
  await mkdir(dirname(runtimeConfigPath), { recursive: true })

  if (!existsSync(configPath)) {
    await writeFile(configPath, `${JSON.stringify(EMPTY_CONFIG, null, 2)}\n`, 'utf8')
  }

  const config = JSON.parse(await readFile(configPath, 'utf8'))
  const mcpConfig = buildOverleafMcpConfig(config)
  await writeFile(runtimeConfigPath, `${JSON.stringify(mcpConfig, null, 2)}\n`, 'utf8')
  return runtimeConfigPath
}

export async function readStatus(configPath = CONFIG_PATH) {
  const config = JSON.parse(await readFile(configPath, 'utf8'))
  const projectIds = (Array.isArray(config?.projectIds) ? config.projectIds : [])
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
  const gitToken = String(config?.gitToken ?? '').trim()
  return {
    ok: true,
    configPath,
    hasGitToken: gitToken.length > 0,
    count: projectIds.length,
    projects: projectIds.map((projectId) => ({ projectId })),
  }
}

export async function stopServer(pidPath = PID_FILE_PATH) {
  let raw
  try {
    raw = await readFile(pidPath, 'utf8')
  } catch {
    return undefined
  }

  const pid = Number.parseInt(raw.trim(), 10)
  if (!Number.isInteger(pid) || pid <= 0) return undefined

  try {
    process.kill(pid, 'SIGTERM')
    return pid
  } catch (error) {
    // ESRCH: the process is already gone. Other errors should not block the reload.
    if (error?.code !== 'ESRCH') {
      console.error(`[dsh-overleaf] failed to terminate PID ${pid}: ${error?.message ?? error}`)
    }
    return undefined
  }
}

export async function reloadOverleaf({
  configPath = CONFIG_PATH,
  runtimeConfigPath = RUNTIME_CONFIG_PATH,
  pidPath = PID_FILE_PATH,
} = {}) {
  await prepareOverleafConfig(configPath, runtimeConfigPath)
  const stopped = await stopServer(pidPath)
  const status = await readStatus(configPath)
  return { ...status, restartedPid: stopped ?? null }
}

function sendJson(response, status, body) {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  })
  response.end(payload)
}

export async function apply(ctx) {
  // Remove a stale PID file from a previous run so the reload route does not
  // signal an unrelated process.
  await rm(PID_FILE_PATH, { force: true })
  const runtimeConfigPath = await prepareOverleafConfig()

  ctx.inject(['systemPrompt'], (promptCtx) => {
    promptCtx.systemPrompt.section({
      name: 'tool:overleaf',
      order: 115,
      text: OVERLEAF_SYSTEM_PROMPT,
    })
  })

  await applyMcpClient(ctx, {
    transport: 'stdio',
    serverName: SERVER_NAME,
    command: process.execPath,
    args: [LAUNCHER],
    env: {
      OVERLEAF_PROJECTS_CONFIG: runtimeConfigPath,
      DSH_OVERLEAF_PIDFILE: PID_FILE_PATH,
    },
    cwd: process.cwd(),
    toolCallTimeoutMs: TOOL_CALL_TIMEOUT_MS,
    failOnStartupError: true,
  })

  // The settings page button calls this route to reread the config file and
  // restart the MCP server through DSH's reconnect supervisor.
  ctx.inject(['webServer'], (hostCtx) => {
    hostCtx.effect(() => {
      const dispose = hostCtx.webServer.register({
        kind: 'exact',
        path: RELOAD_ROUTE_PATH,
        handler: async (request, response) => {
          if (request.method !== 'GET' && request.method !== 'POST') {
            response.writeHead(405, { allow: 'GET, POST' })
            response.end()
            return
          }
          try {
            sendJson(response, 200, await reloadOverleaf())
          } catch (error) {
            sendJson(response, 500, {
              ok: false,
              error: String(error?.message ?? error),
            })
          }
        },
      })
      return typeof dispose === 'function' ? dispose : () => {}
    }, 'dsh-overleaf: reload route')
  })
}
