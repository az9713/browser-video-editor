import type { MediaAsset } from '../types'
import { uid } from './ids'
import { probeMediaFile } from './probeMedia'

export async function filesToAssets(files: FileList | File[]): Promise<MediaAsset[]> {
  const assets: MediaAsset[] = []
  for (const file of Array.from(files)) {
    const kind = file.type.startsWith('audio') ? 'audio' : 'video'
    const probed = await probeMediaFile(file, kind)
    assets.push({
      id: uid('media'),
      name: file.name,
      kind: probed.kind,
      url: URL.createObjectURL(file),
      duration: probed.duration,
      width: probed.width,
      height: probed.height,
      hasAudio: probed.hasAudio,
      blob: file,
    })
  }
  return assets
}
