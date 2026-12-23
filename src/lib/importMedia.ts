import type { MediaAsset, MediaKind } from '../types'
import { uid } from './ids'
import { probeMediaFile } from './probeMedia'

export async function blobToAsset(blob: Blob, name: string, kind: MediaKind): Promise<MediaAsset> {
  const probed = await probeMediaFile(blob, kind)
  return { id: uid('media'), name, kind, url: URL.createObjectURL(blob), blob, ...probed }
}

/** Reads each file on its own, so that one unreadable file does not reject the others. */
export async function filesToAssets(files: FileList | File[]): Promise<{ assets: MediaAsset[]; failed: string[] }> {
  const assets: MediaAsset[] = []
  const failed: string[] = []
  for (const file of Array.from(files)) {
    try {
      assets.push(await blobToAsset(file, file.name, file.type.startsWith('audio') ? 'audio' : 'video'))
    } catch {
      failed.push(file.name)
    }
  }
  return { assets, failed }
}
