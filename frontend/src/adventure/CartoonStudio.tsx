import { useRef } from 'react'
import { Camera, Check, Palette, RotateCcw } from 'lucide-react'
import { AdventureDialog, SpringButton } from './ui'
import CartoonPreview from './CartoonPreview'
import { useCartoon } from './CartoonState'
import {
  HEADWEAR_PALETTE,
  SKIN_PALETTE,
  type CartoonTraits,
} from './cartoonEngine'

export default function CartoonStudio() {
  return <CartoonStudioView cartoon={useCartoon()} />
}

export function CartoonStudioView({
  cartoon,
}: {
  cartoon: ReturnType<typeof useCartoon>
}) {
  const input = useRef<HTMLInputElement>(null)
  if (!cartoon.studioOpen) return null
  const hasPhoto = Boolean(cartoon.referencePhoto || cartoon.portrait)
  const busy =
    cartoon.loading || cartoon.saving || cartoon.uploading || cartoon.generating
  const choices: {
    key: keyof CartoonTraits
    title: string
    options: { id: string; label: string }[]
  }[] = [
    {
      key: 'beardStyle',
      title: 'Facial hair',
      options: [
        { id: 'full', label: 'Full' },
        { id: 'goatee', label: 'Goatee' },
        { id: 'none', label: 'None' },
      ],
    },
    {
      key: 'glassesStyle',
      title: 'Glasses',
      options: [
        { id: 'round', label: 'Round' },
        { id: 'square', label: 'Square' },
        { id: 'none', label: 'None' },
      ],
    },
    {
      key: 'hairStyle',
      title: 'Hair style',
      options: [
        { id: 'short', label: 'Short crop' },
        { id: 'wavy', label: 'Wavy locks' },
        { id: 'long', label: 'Long hair' },
      ],
    },
  ]
  return (
    <AdventureDialog
      title="Explorer appearance"
      onClose={cartoon.closeStudio}
      className="cp-studio-dialog"
    >
      <div className="cp-studio-heading">
        <p>Choose your explorer’s features or use a selfie to set them.</p>
      </div>
      {cartoon.loading && <p role="status">Loading your saved explorer…</p>}
      {cartoon.loadFailed && !cartoon.loading && !cartoon.canEditAppearance && (
        <div className="cp-studio-recovery">
          <p role="status">{cartoon.loadError}</p>
          <SpringButton
            className="adv-secondary"
            disabled={busy}
            onClick={cartoon.retryLoad}
          >
            Try loading again
          </SpringButton>
        </div>
      )}
      <fieldset
        className="cp-studio-editor"
        disabled={busy}
        aria-busy={cartoon.loading || cartoon.saving}
      >
        <div className="cp-studio-preview">
          <CartoonPreview size={150} />
          <div>
            {cartoon.referencePhoto && (
              <img src={cartoon.referencePhoto} alt="Uploaded reference" />
            )}
            <b>
              {cartoon.portrait ? 'Your cartoon twin' : 'Your vector explorer'}
            </b>
            <p>
              {cartoon.traits.skinName} · {cartoon.traits.hairColorLabel}
            </p>
            <div className="cp-studio-actions">
              <SpringButton
                className="adv-primary"
                disabled={cartoon.uploading || cartoon.generating}
                onClick={() => input.current?.click()}
              >
                <Camera size={15} />
                {cartoon.uploading
                  ? 'Processing photo…'
                  : cartoon.referencePhoto
                    ? 'Scan new selfie'
                    : 'Upload selfie'}
              </SpringButton>
              {(cartoon.referencePhoto || cartoon.portrait || cartoon.aiSprite) && (
                <SpringButton
                  className="adv-secondary"
                  disabled={busy || !cartoon.canEditAppearance}
                  title="Apply your appearance settings to the animated, walkable character"
                  onClick={cartoon.useWalkableAppearance}
                >
                  <Palette size={15} /> Use walkable explorer
                </SpringButton>
              )}
            </div>
          </div>
        </div>
        {(cartoon.premiumActive !== undefined || cartoon.aiEnabled) && <section className="cp-studio-ai" aria-label="AI cartoon">
          <h3>AI cartoon</h3>
          {cartoon.premiumActive !== false ? <>
            {cartoon.generationsRemaining != null && <p>{cartoon.generationsRemaining} {cartoon.generationsRemaining === 1 ? 'cartoon' : 'cartoons'} left today</p>}
            <div className="cp-studio-actions">
              <SpringButton className="adv-secondary" disabled={busy || !cartoon.aiEnabled || !cartoon.canEditAppearance} aria-busy={cartoon.generating}
                onClick={() => void cartoon.generateSprite()}>
                <Palette size={15}/> {hasPhoto ? 'Generate from appearance' : cartoon.generating ? 'Creating…' : cartoon.aiSprite ? 'Update illustration' : 'Create cartoon'}
              </SpringButton>
              {hasPhoto && cartoon.aiEnabled && (
                <SpringButton className="adv-secondary" disabled={busy || !cartoon.canEditAppearance}
                  onClick={() => void cartoon.generateSprite(true)}>
                  <Camera size={15}/> Create cartoon using photo
                </SpringButton>
              )}
            </div>
            {!cartoon.aiEnabled && <p>{cartoon.aiBlockMessage}</p>}
            {hasPhoto && cartoon.aiEnabled &&
              <p>Generate from appearance without sending your photo. The photo option sends it to the AI image provider.</p>}
          </> : <>
            <p>Premium includes custom illustrations from your explorer’s appearance.</p>
            <a className="button subtle-button" href="/subscribe">Compare plans</a>
          </>}
        </section>}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          className="sr-only"
          aria-label="Upload a selfie for your cartoon"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void cartoon.uploadPhoto(file)
            event.target.value = ''
          }}
        />
        <fieldset
          className="cp-studio-editor"
          disabled={!cartoon.canEditAppearance}
        >
          {cartoon.aiSprite && (
            <div
              className="cp-studio-choices"
              role="group"
              aria-label="Explorer artwork"
            >
              <SpringButton
                aria-pressed={cartoon.useAi}
                onClick={() => cartoon.setUseAi(true)}
              >
                Illustrated artwork
              </SpringButton>
              <SpringButton
                aria-pressed={!cartoon.useAi}
                onClick={() => cartoon.setUseAi(false)}
              >
                Vector twin
              </SpringButton>
            </div>
          )}
          <div className="cp-studio-fields">
            {choices.map((field) => (
              <fieldset key={field.key}>
                <legend>{field.title}</legend>
                <div className="cp-studio-choices">
                  {field.options.map((option) => (
                    <SpringButton
                      key={option.id}
                      aria-pressed={cartoon.traits[field.key] === option.id}
                      onClick={() => cartoon.updateTrait(field.key, option.id)}
                    >
                      {option.label}
                    </SpringButton>
                  ))}
                </div>
              </fieldset>
            ))}
            <fieldset>
              <legend>Skin tone</legend>
              <div className="cp-color-choices">
                {SKIN_PALETTE.map((swatch) => (
                  <SpringButton
                    key={swatch.id}
                    style={{ background: swatch.hex }}
                    aria-label={swatch.name}
                    title={swatch.name}
                    aria-pressed={cartoon.traits.skinHex === swatch.hex}
                    onClick={() => {
                      cartoon.updateTrait('skinHex', swatch.hex)
                      cartoon.updateTrait('skinName', swatch.name)
                    }}
                  >
                    {cartoon.traits.skinHex === swatch.hex && (
                      <Check size={17} />
                    )}
                  </SpringButton>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Hair color</legend>
              <label className="cp-hair-color">
                <input
                  type="color"
                  value={cartoon.traits.hairHex}
                  aria-label="Hair color"
                  onChange={(event) => {
                    cartoon.updateTrait('hairHex', event.target.value)
                    cartoon.updateTrait('hairColorLabel', 'Custom hair color')
                  }}
                />
                <span>Choose your shade</span>
              </label>
            </fieldset>
            <fieldset>
              <legend>Outfit color</legend>
              <div className="cp-color-choices">
                {HEADWEAR_PALETTE.map((swatch) => (
                  <SpringButton
                    key={swatch.id}
                    style={{ background: swatch.main }}
                    aria-label={swatch.name}
                    title={swatch.name}
                    aria-pressed={cartoon.traits.headwearColorId === swatch.id}
                    onClick={() =>
                      cartoon.updateTrait('headwearColorId', swatch.id)
                    }
                  >
                    {cartoon.traits.headwearColorId === swatch.id && (
                      <Check size={17} />
                    )}
                  </SpringButton>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Travel style</legend>
              <div className="cp-studio-choices">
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
                  Motorcycle
                </SpringButton>
              </div>
            </fieldset>
          </div>
        </fieldset>
      </fieldset>
      {cartoon.error && (
        <p className="adv-inline-error" role="alert">
          {cartoon.error}
        </p>
      )}
      {cartoon.message && (
        <p className="cp-studio-message" role="status">
          {cartoon.message}
        </p>
      )}
      <div className="cp-studio-footer">
        <SpringButton
          className="adv-text-button"
          onClick={cartoon.reset}
          disabled={busy || !cartoon.canEditAppearance}
        >
          <RotateCcw size={14} />
          Reset explorer
        </SpringButton>
        <SpringButton
          className="adv-primary"
          disabled={busy || !cartoon.canEditAppearance}
          onClick={() => void cartoon.saveExplorer()}
        >
          {cartoon.saving ? 'Saving explorer…' : 'Use this explorer'}{' '}
          <Check size={15} />
        </SpringButton>
      </div>
    </AdventureDialog>
  )
}
