import { createApp } from './app.ts'
import { loadEnv } from './env.ts'
import { logger } from './logger.ts'
import { AgentWorker } from './worker.ts'

const env = loadEnv()
const app = createApp()
const worker = new AgentWorker()

const server = Bun.serve({
  port: env.PORT,
  fetch: app.fetch,
})

logger.info('Server listening', { port: server.port, url: env.SERVER_PUBLIC_URL })
await worker.start()

const shutdown = async (signal: string) => {
  logger.info('Received shutdown signal', { signal })
  server.stop()
  await worker.stop(30_000)
  process.exit(0)
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
