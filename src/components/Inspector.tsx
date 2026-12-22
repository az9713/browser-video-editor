import { useEditor } from '../store'
import type { GradePreset, TransitionType } from '../types'

const PRESETS: { id: GradePreset; label: string }[] = [
  { id: 'neutral', label: 'Neutral' },
  { id: 'warm-film', label: 'Warm Film' },
  { id: 'cool-noir', label: 'Cool Noir' },
  { id: 'high-contrast', label: 'High Contrast' },
]

const TRANSITIONS: TransitionType[] = ['crossfade', 'dip-to-black', 'slide', 'wipe']

export function Inspector() {
  const clip = useEditor((s) => s.clips.find((item) => item.id === s.selectedClipId) ?? null)
  const track = useEditor((s) => s.tracks.find((item) => item.id === (clip?.trackId ?? s.selectedTrackId)) ?? null)
  const updateClip = useEditor((s) => s.updateClip)
  const updateTrack = useEditor((s) => s.updateTrack)
  const applyPreset = useEditor((s) => s.applyPreset)
  const masterVolume = useEditor((s) => s.masterVolume)
  const setMasterVolume = useEditor((s) => s.setMasterVolume)
  const clipLocked = Boolean(clip && track?.locked)

  return (
    <aside className="panel inspector" data-testid="inspector">
      <header className="panel-head">
        <h2>Inspector</h2>
      </header>
      <label className="field">
        Master volume
        <input
          data-testid="master-volume"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={masterVolume}
          onChange={(event) => setMasterVolume(Number(event.target.value))}
        />
      </label>
      {track && (
        <section>
          <h3>Track {track.name}</h3>
          <label className="field">
            Track volume
            <input
              data-testid="track-volume"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={track.volume}
              onChange={(event) => updateTrack(track.id, { volume: Number(event.target.value) })}
            />
          </label>
        </section>
      )}
      {!clip && <p className="hint">Select a clip to edit effects, grade, audio, text, or transitions.</p>}
      {clip && (
        <>
          <section>
            <h3>{clip.name}</h3>
            {clipLocked && (
              <p className="lock-hint" data-testid="clip-locked-hint">
                Track {track?.name} is locked. Unlock it to edit this clip.
              </p>
            )}
            <label className="field">
              Clip volume
              <input
                data-testid="clip-volume"
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={clip.volume}
                disabled={clipLocked}
                onChange={(event) => updateClip(clip.id, { volume: Number(event.target.value) })}
              />
            </label>
            <label className="check">
              <input
                data-testid="clip-mute"
                type="checkbox"
                checked={clip.muted}
                disabled={clipLocked}
                onChange={(event) => updateClip(clip.id, { muted: event.target.checked })}
              />
              Mute clip
            </label>
          </section>
          {clip.mediaId && (
            <section>
              <h3>Effects</h3>
              <Slider
                testId="brightness"
                label="Brightness"
                min={0}
                max={2}
                value={clip.effects.brightness}
                disabled={clipLocked}
                onChange={(brightness) => updateClip(clip.id, { effects: { ...clip.effects, brightness } })}
              />
              <Slider
                testId="contrast"
                label="Contrast"
                min={0}
                max={2}
                value={clip.effects.contrast}
                disabled={clipLocked}
                onChange={(contrast) => updateClip(clip.id, { effects: { ...clip.effects, contrast } })}
              />
              <Slider
                testId="saturation"
                label="Saturation"
                min={0}
                max={2}
                value={clip.effects.saturation}
                disabled={clipLocked}
                onChange={(saturation) => updateClip(clip.id, { effects: { ...clip.effects, saturation } })}
              />
            </section>
          )}
          {clip.mediaId && (
            <section>
              <h3>Color grade</h3>
              <div className="preset-row">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`preset-${preset.id}`}
                    className={clip.grade.preset === preset.id ? 'active' : ''}
                    disabled={clipLocked}
                    onClick={() => applyPreset(clip.id, preset.id)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <Slider testId="exposure" label="Exposure" min={-1} max={1} step={0.01} value={clip.grade.exposure} disabled={clipLocked} onChange={(exposure) => updateClip(clip.id, { grade: { ...clip.grade, exposure, preset: 'neutral' } })} />
              <Slider testId="temperature" label="Temperature" min={-50} max={50} value={clip.grade.temperature} disabled={clipLocked} onChange={(temperature) => updateClip(clip.id, { grade: { ...clip.grade, temperature, preset: 'neutral' } })} />
              <Slider testId="tint" label="Tint" min={-50} max={50} value={clip.grade.tint} disabled={clipLocked} onChange={(tint) => updateClip(clip.id, { grade: { ...clip.grade, tint, preset: 'neutral' } })} />
              <Slider testId="lift" label="Lift" min={-0.3} max={0.3} step={0.01} value={clip.grade.lift} disabled={clipLocked} onChange={(lift) => updateClip(clip.id, { grade: { ...clip.grade, lift, preset: 'neutral' } })} />
              <Slider testId="gamma" label="Gamma" min={0.4} max={2} step={0.01} value={clip.grade.gamma} disabled={clipLocked} onChange={(gamma) => updateClip(clip.id, { grade: { ...clip.grade, gamma, preset: 'neutral' } })} />
              <Slider testId="gain" label="Gain" min={0.4} max={2} step={0.01} value={clip.grade.gain} disabled={clipLocked} onChange={(gain) => updateClip(clip.id, { grade: { ...clip.grade, gain, preset: 'neutral' } })} />
              <Slider testId="shadows" label="Shadows" min={-0.4} max={0.4} step={0.01} value={clip.grade.shadows} disabled={clipLocked} onChange={(shadows) => updateClip(clip.id, { grade: { ...clip.grade, shadows, preset: 'neutral' } })} />
              <Slider testId="highlights" label="Highlights" min={-0.4} max={0.4} step={0.01} value={clip.grade.highlights} disabled={clipLocked} onChange={(highlights) => updateClip(clip.id, { grade: { ...clip.grade, highlights, preset: 'neutral' } })} />
            </section>
          )}
          {clip.mediaId && (
            <section>
              <h3>Transition out</h3>
              <select
                data-testid="transition-type"
                value={clip.transitionOut?.type ?? ''}
                disabled={clipLocked}
                onChange={(event) => {
                  const type = event.target.value as TransitionType | ''
                  updateClip(clip.id, {
                    transitionOut: type ? { type, duration: clip.transitionOut?.duration ?? 0.5 } : null,
                  })
                }}
              >
                <option value="">None</option>
                {TRANSITIONS.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
              <Slider
                testId="transition-duration"
                label="Duration"
                min={0.1}
                max={2}
                step={0.05}
                value={clip.transitionOut?.duration ?? 0.5}
                disabled={clipLocked}
                onChange={(duration) =>
                  updateClip(clip.id, {
                    transitionOut: { type: clip.transitionOut?.type ?? 'crossfade', duration },
                  })
                }
              />
            </section>
          )}
          {clip.text && (
            <section>
              <h3>Text overlay</h3>
              <label className="field">
                Text
                <input
                  data-testid="text-content"
                  value={clip.text.text}
                  disabled={clipLocked}
                  onChange={(event) => updateClip(clip.id, { text: { ...clip.text!, text: event.target.value }, name: event.target.value })}
                />
              </label>
              <label className="field">
                Font
                <select
                  data-testid="text-font"
                  value={clip.text.fontFamily}
                  disabled={clipLocked}
                  onChange={(event) => updateClip(clip.id, { text: { ...clip.text!, fontFamily: event.target.value } })}
                >
                  <option>Trebuchet MS</option>
                  <option>Georgia</option>
                  <option>Verdana</option>
                  <option>Courier New</option>
                </select>
              </label>
              <Slider testId="text-size" label="Size" min={18} max={120} value={clip.text.fontSize} disabled={clipLocked} onChange={(fontSize) => updateClip(clip.id, { text: { ...clip.text!, fontSize } })} />
              <label className="field">
                Color
                <input data-testid="text-color" type="color" value={clip.text.color} disabled={clipLocked} onChange={(event) => updateClip(clip.id, { text: { ...clip.text!, color: event.target.value } })} />
              </label>
              <label className="field">
                Background
                <input
                  data-testid="text-background"
                  value={clip.text.background}
                  disabled={clipLocked}
                  onChange={(event) => updateClip(clip.id, { text: { ...clip.text!, background: event.target.value } })}
                />
              </label>
              <label className="check">
                <input
                  data-testid="text-shadow"
                  type="checkbox"
                  checked={clip.text.shadow}
                  disabled={clipLocked}
                  onChange={(event) => updateClip(clip.id, { text: { ...clip.text!, shadow: event.target.checked } })}
                />
                Shadow
              </label>
              <Slider testId="text-x" label="X" min={0} max={1} step={0.01} value={clip.text.x} disabled={clipLocked} onChange={(x) => updateClip(clip.id, { text: { ...clip.text!, x } })} />
              <Slider testId="text-y" label="Y" min={0} max={1} step={0.01} value={clip.text.y} disabled={clipLocked} onChange={(y) => updateClip(clip.id, { text: { ...clip.text!, y } })} />
              <Slider testId="text-duration" label="Duration" min={0.2} max={20} step={0.1} value={clip.duration} disabled={clipLocked} onChange={(duration) => updateClip(clip.id, { duration })} />
            </section>
          )}
        </>
      )}
    </aside>
  )
}

function Slider({
  label,
  testId,
  min,
  max,
  step = 0.01,
  value,
  disabled = false,
  onChange,
}: {
  label: string
  testId: string
  min: number
  max: number
  step?: number
  value: number
  disabled?: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className="field">
      {label}
      <input
        data-testid={testId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  )
}
