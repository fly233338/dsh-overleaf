import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  readStatus,
  reloadOverleaf,
  stopServer,
} from '../index.js'

async function makeTestDirectory() {
  return mkdtemp(join(tmpdir(), 'dsh-overleaf-'))
}

test('reads the current configuration status', async () => {
  const directory = await makeTestDirectory()

  try {
    const configPath = join(directory, 'dsh-overleaf.config.json')
    await writeFile(configPath, JSON.stringify({
      gitToken: ' test-token ',
      projectIds: ['project-a', ' project-b ', '', null],
    }))

    assert.deepEqual(await readStatus(configPath), {
      ok: true,
      configPath,
      hasGitToken: true,
      count: 2,
      projects: [{ projectId: 'project-a' }, { projectId: 'project-b' }],
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('regenerates the MCP config and reports a missing PID file on reload', async () => {
  const directory = await makeTestDirectory()

  try {
    const configPath = join(directory, 'dsh-overleaf.config.json')
    const runtimeConfigPath = join(directory, '.dsh-overleaf.projects.json')
    const pidPath = join(directory, '.overleaf-server.pid')
    await writeFile(configPath, JSON.stringify({
      gitToken: 'test-token',
      projectIds: ['project-a'],
    }))

    const result = await reloadOverleaf({ configPath, runtimeConfigPath, pidPath })

    assert.deepEqual(JSON.parse(await readFile(runtimeConfigPath, 'utf8')), {
      projects: {
        'project-a': {
          projectId: 'project-a',
          gitToken: 'test-token',
        },
      },
    })
    assert.equal(result.ok, true)
    assert.equal(result.hasGitToken, true)
    assert.equal(result.count, 1)
    assert.equal(result.restartedPid, null)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('stopServer ignores a missing or malformed PID file', async () => {
  const directory = await makeTestDirectory()

  try {
    const pidPath = join(directory, '.overleaf-server.pid')
    assert.equal(await stopServer(pidPath), undefined)

    await writeFile(pidPath, 'not-a-pid', 'utf8')
    assert.equal(await stopServer(pidPath), undefined)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
