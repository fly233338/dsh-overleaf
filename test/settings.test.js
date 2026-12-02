import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { prepareOverleafConfig } from '../index.js'
import { createSettingsRoute, readConfig } from '../settings.js'

async function setup(t, initial) {
  const dir = await mkdtemp(join(tmpdir(), 'overleaf-settings-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'dsh-overleaf.config.json')
  const runtime = join(dir, '.dsh-overleaf.projects.json')
  if (initial) await writeFile(path, JSON.stringify(initial))
  async function start() {
    await prepareOverleafConfig(path, runtime)
    return createSettingsRoute(path, await readConfig(path))
  }
  return { path, runtime, route: await start(), start }
}

function request(route, update) {
  const options = update === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  }
  return route.fetch(new Request(new URL(route.path, 'http://localhost'), options))
}

test('saves first-time settings and reports when a restart applies them', async (t) => {
  const { path, runtime, route, start } = await setup(t)
  const before = await request(route)
  assert.equal(before.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await before.json(), { projectIds: [], hasGitToken: false, restartRequired: false })
  const saved = await request(route, { projectIds: [' a ', '', 'b', 'a'], gitToken: 'test-token' })
  assert.equal(saved.status, 200)
  const pending = { projectIds: ['a', 'b'], hasGitToken: true, restartRequired: true }
  assert.deepEqual(await saved.json(), pending)
  assert.deepEqual(await (await request(route)).json(), pending)
  assert.deepEqual(await readConfig(path), { gitToken: 'test-token', projectIds: ['a', 'b'] })
  assert.deepEqual(JSON.parse(await readFile(runtime)), { projects: {} })

  const restarted = await start()
  assert.deepEqual(await (await request(restarted)).json(), { ...pending, restartRequired: false })
  assert.equal(JSON.parse(await readFile(runtime)).projects.b.gitToken, 'test-token')
  if (process.platform !== 'win32') {
    for (const file of [path, runtime]) assert.equal((await stat(file)).mode & 0o777, 0o600)
  }
})

test('keeps, replaces, and explicitly removes the token without losing project IDs', async (t) => {
  const initial = { gitToken: 'old-token', projectIds: ['a'], other: true }
  const { path, runtime, route, start } = await setup(t, initial)
  const current = await request(route, { projectIds: ['a'], gitToken: '' })
  assert.equal((await current.json()).restartRequired, false)
  const rotated = await request(route, { projectIds: ['a'], gitToken: 'new-token' })
  assert.deepEqual(await rotated.json(), { projectIds: ['a'], hasGitToken: true, restartRequired: true })
  await request(route, { projectIds: ['b'] })
  assert.deepEqual(await readConfig(path), { gitToken: 'new-token', projectIds: ['b'], other: true })

  const cleared = await request(route, { projectIds: ['b'], gitToken: null })
  assert.deepEqual(await cleared.json(), { projectIds: ['b'], hasGitToken: false, restartRequired: true })
  assert.equal(JSON.parse(await readFile(runtime)).projects.a.gitToken, 'old-token')
  await start()
  assert.deepEqual(await readConfig(path), { gitToken: '', projectIds: ['b'], other: true })
  assert.deepEqual(JSON.parse(await readFile(runtime)), { projects: {} })
})

test('concurrent project and token edits both survive', async (t) => {
  const { path, route } = await setup(t, { gitToken: 'old-token', projectIds: ['a'] })
  const replies = await Promise.all([
    request(route, { projectIds: ['b.2'] }),
    request(route, { gitToken: 'new-token' }),
  ])
  for (const reply of replies) assert.equal(reply.status, 200)
  assert.deepEqual(await readConfig(path), { projectIds: ['b.2'], gitToken: 'new-token' })
})

test('a file containing only project IDs can be completed in the UI', async (t) => {
  const { path, runtime, route } = await setup(t, { projectIds: ['existing-project'] })
  assert.deepEqual(await (await request(route)).json(), {
    projectIds: ['existing-project'], hasGitToken: false, restartRequired: false,
  })
  assert.equal((await request(route, { gitToken: 'first-token' })).status, 200)
  assert.deepEqual(await readConfig(path), { projectIds: ['existing-project'], gitToken: 'first-token' })
  assert.deepEqual(JSON.parse(await readFile(runtime)), { projects: {} })
})

test('rejects malformed input without changing the config or reflecting credentials', async (t) => {
  const initial = { gitToken: 'saved-secret', projectIds: ['a'] }
  const { path, route } = await setup(t, initial)
  const invalid = [
    null, {}, { projectIds: 'a' }, { projectIds: [42] }, { projectIds: ['two ids'] },
    { projectIds: ['https://www.overleaf.com/project/a'] },
    { projectIds: [], gitToken: 42 }, { projectIds: [], gitToken: 'new secret' },
  ]
  for (const update of invalid) {
    const reply = await request(route, update)
    assert.equal(reply.status, 400)
    assert.doesNotMatch(await reply.text(), /saved-secret|new secret/)
  }
  const url = new URL(route.path, 'http://localhost')
  for (const [type, expected] of [['application/json', 400], ['text/plain', 415]]) {
    const reply = await route.fetch(new Request(url, {
      method: 'POST', headers: { 'Content-Type': type }, body: 'broken saved-secret',
    }))
    assert.equal(reply.status, expected)
    assert.doesNotMatch(await reply.text(), /saved-secret/)
  }
  assert.deepEqual(await readConfig(path), initial)
})

test('a damaged file stays intact and a later save can retry after repair', async (t) => {
  const { path, route } = await setup(t)
  await writeFile(path, 'invalid saved-secret')
  for (const update of [undefined, { projectIds: ['b'] }]) {
    const reply = await request(route, update)
    assert.equal(reply.status, 500)
    assert.doesNotMatch(await reply.text(), /saved-secret/)
  }
  assert.equal(await readFile(path, 'utf8'), 'invalid saved-secret')
  await writeFile(path, JSON.stringify({ gitToken: 'repaired-token', projectIds: [] }))
  assert.equal((await request(route, { projectIds: ['b'] })).status, 200)
  assert.equal((await readConfig(path)).gitToken, 'repaired-token')
})
