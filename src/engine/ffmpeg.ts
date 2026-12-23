import { FFmpeg } from '@ffmpeg/ffmpeg'
import { toBlobURL } from '@ffmpeg/util'

let instance: FFmpeg | null = null
let queue: Promise<unknown> = Promise.resolve()

async function load(): Promise<FFmpeg> {
  if (instance?.loaded) return instance
  const ffmpeg = new FFmpeg()
  await ffmpeg.load({
    coreURL: await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript'),
    wasmURL: await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm'),
  })
  instance = ffmpeg
  return ffmpeg
}

/** Runs one ffmpeg.wasm command. The single-thread core handles one job at a time, so jobs wait in a queue. */
export function runFfmpeg(inputs: Record<string, Blob>, args: string[], output: string, type: string): Promise<Blob> {
  const job = queue.then(async () => {
    const ffmpeg = await load()
    try {
      for (const [name, blob] of Object.entries(inputs)) {
        await ffmpeg.writeFile(name, new Uint8Array(await blob.arrayBuffer()))
      }
      const code = await ffmpeg.exec([...Object.keys(inputs).flatMap((name) => ['-i', name]), ...args, output])
      if (code !== 0) throw new Error(`ffmpeg.wasm failed to write ${output}`)
      const data = await ffmpeg.readFile(output)
      if (typeof data === 'string') throw new Error(`ffmpeg.wasm returned text for ${output}`)
      return new Blob([new Uint8Array(data)], { type })
    } finally {
      for (const name of [...Object.keys(inputs), output]) await ffmpeg.deleteFile(name).catch(() => undefined)
    }
  })
  queue = job.catch(() => undefined)
  return job
}
