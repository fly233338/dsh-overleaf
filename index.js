import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { apply as applyMcpClient } from '@deepseek-ai/dsh-mcp-client'
import { createSettingsRoute, readConfig, writeConfig } from './settings.js'

const require = createRequire(import.meta.url)
const overleafServer = require.resolve('@fly233338/overleaf-mcp/bin')

const SERVER_NAME = 'overleaf'
const TOOL_CALL_TIMEOUT_MS = 60_000
const CONFIG_FILE_NAME = 'dsh-overleaf.config.json'
const RUNTIME_CONFIG_FILE_NAME = '.dsh-overleaf.projects.json'
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const DATA_DIRECTORY = join(DSH_HOME, 'dsh-overleaf')
const CONFIG_PATH = join(DATA_DIRECTORY, CONFIG_FILE_NAME)
const RUNTIME_CONFIG_PATH = join(DATA_DIRECTORY, RUNTIME_CONFIG_FILE_NAME)
const EMPTY_CONFIG = { gitToken: '', projectIds: [] }

export const OVERLEAF_SYSTEM_PROMPT =
  'For Overleaf tasks, call mcp__overleaf__list_projects first. Use the returned project id as projectName for subsequent Overleaf tool calls and keep using the selected project id throughout the task. Write operations must include an explicit commitMessage.'

export const name = 'dsh-overleaf'
export const inject = ['tools']

export function buildOverleafMcpConfig(config) {
  if (!config.gitToken) return { projects: {} }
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

async function prepareConfig(configPath, runtimeConfigPath) {
  await mkdir(dirname(configPath), { recursive: true })
  await mkdir(dirname(runtimeConfigPath), { recursive: true })

  try {
    await writeFile(configPath, `${JSON.stringify(EMPTY_CONFIG, null, 2)}\n`, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }

  const config = await readConfig(configPath)
  await writeConfig(runtimeConfigPath, buildOverleafMcpConfig(config))
  return config
}

export async function prepareOverleafConfig(
  configPath = CONFIG_PATH,
  runtimeConfigPath = RUNTIME_CONFIG_PATH,
) {
  await prepareConfig(configPath, runtimeConfigPath)
  return runtimeConfigPath
}

export async function apply(ctx) {
  const config = await prepareConfig(CONFIG_PATH, RUNTIME_CONFIG_PATH)

  ctx.inject(['connection'], (webCtx) => {
    if (webCtx.connection.fetch?.register) {
      webCtx.effect(() => webCtx.connection.fetch.register(createSettingsRoute(CONFIG_PATH, config)))
    }
  })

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
    args: [overleafServer],
    env: {
      OVERLEAF_PROJECTS_CONFIG: RUNTIME_CONFIG_PATH,
    },
    cwd: process.cwd(),
    toolCallTimeoutMs: TOOL_CALL_TIMEOUT_MS,
    failOnStartupError: true,
  })
}
