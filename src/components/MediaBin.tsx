import { useRef } from 'react'
import { probeMediaFile } from '../lib/probeMedia'
import { uid } from '../lib/ids'
import { useEditor } from '../store'
import type { MediaAsset } from '../types'

interface Props {
  onImportFiles: (files: FileList | File[]) => Promise<void>
  onLoadSample: () => Promise<void>
  busy: boolean
}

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

export function MediaBin({ onImportFiles, onLoadSample, busy }: Props) {
  const media = useEditor((s) => s.media)
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <aside
      className="panel bin"
      data-testid="media-bin"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        if (event.dataTransfer.files.length) void onImportFiles(event.dataTransfer.files)
      }}
    >
      <header className="panel-head">
        <h2>Media Bin</h2>
        <div className="row">
          <button type="button" data-testid="import-media" onClick={() => inputRef.current?.click()}>
            Import
          </button>
          <button type="button" data-testid="load-sample" onClick={() => void onLoadSample()} disabled={busy}>
            Load Sample
          </button>
        </div>
      </header>
      <input
        ref={inputRef}
        data-testid="file-input"
        type="file"
        accept="video/*,audio/*"
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files) void onImportFiles(event.target.files)
          event.target.value = ''
        }}
      />
      <p className="hint">Drop video or audio files here, or load the sample project to start cutting immediately.</p>
      <ul className="media-list">
        {media.map((item) => (
          <li
            key={item.id}
            className={`media-card ${item.kind}`}
            draggable
            data-testid={`media-${item.name}`}
            onDragStart={(event) => {
              event.dataTransfer.setData('application/x-cutroom-media', item.id)
              event.dataTransfer.effectAllowed = 'copy'
            }}
          >
            <span className="kind">{item.kind}</span>
            <strong>{item.name}</strong>
            <em>{item.duration.toFixed(2)}s</em>
          </li>
        ))}
      </ul>
    </aside>
  )
}
