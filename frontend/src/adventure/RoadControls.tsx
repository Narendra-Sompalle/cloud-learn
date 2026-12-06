import { useRef, useState } from 'react'
import { Check, Image, Play, Square, Upload } from 'lucide-react'
import { useCartoon } from './CartoonState'
import { SCENIC_PRESETS } from './cartoonEngine'
import { AdventureDialog, SpringButton } from './ui'

export default function RoadControls({
  pathId,
  onTour,
  touring,
}: {
  pathId: string
  onTour: () => void
  touring: boolean
}) {
  const cartoon = useCartoon(),
    input = useRef<HTMLInputElement>(null)
  const [themesOpen, setThemesOpen] = useState(false)
  return (
    <>
      <div className="cp-road-controls">
        <div
          className="cp-travel-mode"
          role="group"
          aria-label="Explorer travel style"
        >
          <SpringButton
            aria-pressed={cartoon.mode === 'runner'}
            onClick={() => cartoon.setMode('runner')}
          >
            Runner
          </SpringButton>
          <SpringButton
            aria-pressed={cartoon.mode === 'motorcycle'}
            onClick={() => cartoon.setMode('motorcycle')}
          >
            Bike
          </SpringButton>
        </div>
        <SpringButton
          className="adv-secondary"
          onClick={() => setThemesOpen(true)}
        >
          <Image size={15} />
          Road theme
        </SpringButton>
        <SpringButton
          className="adv-primary"
          data-road-tour-toggle
          aria-pressed={touring}
          onClick={onTour}
        >
          {touring ? <Square size={14} /> : <Play size={14} />}
          {touring ? 'Stop tour' : 'Tour road'}
        </SpringButton>
      </div>
      {themesOpen && (
        <AdventureDialog
          title="Road theme"
          onClose={() => setThemesOpen(false)}
          className="cp-theme-dialog"
        >
          <h2>Choose your scenery</h2>
          <p>A different view for every adventure.</p>
          <div className="cp-scene-options">
            {Object.values(SCENIC_PRESETS).map((scene) => (
              <SpringButton
                key={scene.id}
                aria-pressed={
                  !cartoon.themes[pathId]?.background &&
                  (cartoon.themes[pathId]?.preset ?? 'alpine') === scene.id
                }
                onClick={() => {
                  cartoon.selectTheme(pathId, scene.id)
                  setThemesOpen(false)
                }}
              >
                <span style={{ background: scene.skyBg }} />
                <b>{scene.name}</b>
                {!cartoon.themes[pathId]?.background &&
                  (cartoon.themes[pathId]?.preset ?? 'alpine') === scene.id && (
                    <Check size={15} />
                  )}
              </SpringButton>
            ))}
          </div>
          <SpringButton
            className="adv-secondary"
            onClick={() => input.current?.click()}
          >
            <Upload size={15} />
            Upload custom background
          </SpringButton>
          <input
            type="file"
            className="sr-only"
            aria-label="Upload custom road background"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            ref={input}
            onChange={async (event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                await cartoon.uploadBackground(pathId, file)
                setThemesOpen(false)
              }
            }}
          />
        </AdventureDialog>
      )}
      {cartoon.error && !cartoon.studioOpen && (
        <p role="alert" className="adv-inline-error">
          {cartoon.error}
        </p>
      )}
    </>
  )
}
