import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/** Runs the TypeScript files in api/ inside `npm run dev`, the way Vercel runs it once published. */
const devApi = (): Plugin => ({
  name: 'dev-api',
  apply: 'serve',
  configureServer(server) {
    for (const path of ['/api/me', '/api/catalog', '/api/course', '/api/feedback']) server.middlewares.use(path, async (req, res) => {
      const body: Buffer[] = []
      for await (const chunk of req) body.push(chunk as Buffer)
      try {
        const api = (await server.ssrLoadModule(`${path}.ts`)) as Record<string, (r: Request) => Promise<Response>>
        const reply = await api[req.method ?? 'GET']!(new Request(`http://localhost${path}`, {
          method: req.method,
          headers: { authorization: req.headers.authorization ?? '' },
          ...(body.length && { body: Buffer.concat(body) }),
        }))
        res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(await reply.text())
      } catch (e) {
        server.config.logger.error(`${path}: ${(e as Error).message}`)
        res.writeHead(500, { 'Content-Type': 'application/json' }).end('{"error":"server"}')
      }
    })
  },
})

export default defineConfig(({ mode }) => {
  // .env.local holds the server's settings too. Only names starting with VITE_ reach the browser.
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ''))) process.env[k] ??= v
  // The transcript reader is Python, so it runs on its own: python api/upload.py
  return { plugins: [react(), devApi()], server: { proxy: { '/api/upload': 'http://localhost:5174' } } }
})
