import { cpSync, createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const CORE_DIR = resolve('node_modules/@ffmpeg/core/dist/esm')
const CORE_FILES = ['ffmpeg-core.js', 'ffmpeg-core.wasm'] as const

function ffmpegCorePlugin(): Plugin {
  const serve = (url: string | undefined, res: import('node:http').ServerResponse, next: () => void) => {
    const name = url?.split('?')[0]?.replace(/^\//, '') ?? ''
    if (!CORE_FILES.includes(name as (typeof CORE_FILES)[number])) {
      next()
      return
    }
    const file = resolve(CORE_DIR, name)
    if (!existsSync(file)) {
      next()
      return
    }
    res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
    res.setHeader('Content-Length', String(statSync(file).size))
    createReadStream(file).pipe(res)
  }

  let outDir = 'dist'
  return {
    name: 'ffmpeg-core-assets',
    configResolved(config) {
      outDir = config.build.outDir
    },
    configureServer(server) {
      server.middlewares.use('/ffmpeg', (req, res, next) => {
        serve(req.url, res, next)
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use('/ffmpeg', (req, res, next) => {
        serve(req.url, res, next)
      })
    },
    closeBundle() {
      const out = resolve(outDir, 'ffmpeg')
      mkdirSync(out, { recursive: true })
      for (const name of CORE_FILES) {
        cpSync(resolve(CORE_DIR, name), resolve(out, name))
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), ffmpegCorePlugin()],
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
})
