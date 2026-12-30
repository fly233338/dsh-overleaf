#!/usr/bin/env node
/**
 * Launcher for the Overleaf MCP server.
 *
 * It records this process's PID and then calls the upstream overleaf-mcp
 * main(). Configuration reading stays in overleaf-mcp: it reads the generated
 * config once at startup and keeps it in memory.
 *
 * Recording the PID lets the plugin's Reload configuration route terminate
 * exactly this server. DSH's MCP reconnect supervisor starts a fresh process,
 * which reads the regenerated configuration.
 */
import { writeFileSync } from 'node:fs'

const pidFile = process.env.DSH_OVERLEAF_PIDFILE
if (pidFile) {
  try {
    writeFileSync(pidFile, String(process.pid), 'utf8')
  } catch (error) {
    console.error(`[overleaf-launcher] failed to write PID file ${pidFile}: ${error?.message ?? error}`)
  }
}

// The overleaf-mcp package exports only "./bin", so this entry can be imported
// directly. Its auto-execute check depends on argv[1], so main() is called
// explicitly here.
const { main } = await import('@fly233338/overleaf-mcp/bin')

try {
  await main()
} catch (error) {
  console.error(`[overleaf-launcher] failed to start: ${error?.message ?? error}`)
  process.exitCode = 1
}
