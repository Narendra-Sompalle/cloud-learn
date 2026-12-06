import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { api } from '../api'
import { cartoonTraitsForApi } from './appearance'
import {
  analyzeSelfieAttributes,
  createCartoonizedPortraitCanvas,
  extractAmbientAccent,
  generateVectorAvatarBadgeUrl,
  removeBackgroundToTransparentSprite,
  SCENIC_PRESETS,
  type AiSprite,
  type CartoonMode,
  type CartoonTraits,
} from './cartoonEngine'

export const defaultTraits: CartoonTraits = {
  skinHex: '#E8B084',
  skinName: 'Warm Sand',
  hairHex: '#261A14',
  hairColorLabel: 'Dark Hair',
  hairStyle: 'short',
  glassesStyle: 'none',
  beardStyle: 'none',
  headwearColorId: 'orange',
}
type RoadTheme = { preset: string; background: string | null; glow?: string }
type CartoonState = {
  available: boolean
  mode: CartoonMode
  setMode: (mode: CartoonMode) => void
  traits: CartoonTraits
  updateTrait: (key: keyof CartoonTraits, value: string) => void
  portrait: HTMLCanvasElement | null
  referencePhoto: string | null
  aiSprite: AiSprite | null
  aiSpriteUrl: string | null
  useAi: boolean
  setUseAi: (value: boolean) => void
  badge: string
  studioOpen: boolean
  openStudio: () => void
  closeStudio: () => void
  loading: boolean
  loadFailed: boolean
  loadError: string
  canEditAppearance: boolean
  retryLoad: () => void
  saving: boolean
  saveExplorer: () => Promise<void>
  uploadPhoto: (file: File) => Promise<void>
  reset: () => void
  generating: boolean
  uploading: boolean
  generateSprite: (useReferencePhoto?: boolean) => Promise<void>
  useWalkableAppearance: () => void
  premiumActive?: boolean
  generationsRemaining?: number
  aiEnabled: boolean
  aiBlockMessage: string
  message: string
  error: string
  themes: Record<string, RoadTheme>
  selectTheme: (path: string, preset: string) => void
  uploadBackground: (path: string, file: File) => Promise<void>
}
const noop = () => {}
const fallback: CartoonState = {
  available: false,
  mode: 'runner',
  setMode: noop,
  traits: defaultTraits,
  updateTrait: noop,
  portrait: null,
  referencePhoto: null,
  aiSprite: null,
  aiSpriteUrl: null,
  useAi: false,
  setUseAi: noop,
  badge: '',
  studioOpen: false,
  openStudio: noop,
  closeStudio: noop,
  loading: false,
  loadFailed: false,
  loadError: '',
  canEditAppearance: true,
  retryLoad: noop,
  saving: false,
  saveExplorer: async () => {},
  uploadPhoto: async () => {},
  reset: noop,
  generating: false,
  uploading: false,
  generateSprite: async () => {},
  useWalkableAppearance: noop,
  aiEnabled: false,
  premiumActive: false,
  aiBlockMessage: '',
  message: '',
  error: '',
  themes: {},
  selectTheme: noop,
  uploadBackground: async () => {},
}
const Context = createContext<CartoonState>(fallback)

async function imageFromUrl(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () =>
      reject(
        new Error(
          'This image could not be read. Try a PNG, JPEG or WebP image.',
        ),
      )
    image.src = url
  })
}
async function canvasFromUrl(url: string) {
  const image = await imageFromUrl(url)
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  return canvas
}
async function readImage(file: File, maxSize = 1024) {
  if (
    !/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw new Error(
      'Choose a PNG, JPEG, WebP, GIF or AVIF image smaller than 10 MB.',
    )
  const url = URL.createObjectURL(file)
  try {
    const image = await imageFromUrl(url)
    if (image.naturalWidth * image.naturalHeight > 24000000)
      throw new Error('Choose an image smaller than 24 megapixels.')
    const scale = Math.min(
      1,
      maxSize / Math.max(image.naturalWidth, image.naturalHeight),
    )
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return {
      image: await imageFromUrl(canvas.toDataURL('image/png')),
      url: canvas.toDataURL('image/png'),
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}
export function CartoonProvider({
  children,
  learnerId,
  premiumActive,
  generationsRemaining,
  aiEnabled,
  aiBlockMessage,
  onAiUsageChanged,
}: {
  children: ReactNode
  learnerId: string
  premiumActive?: boolean
  generationsRemaining?: number
  aiEnabled: boolean
  aiBlockMessage: string
  onAiUsageChanged: () => void
}) {
  const storageKey = `cloudpath-cartoon:${learnerId}`
  const [traits, setTraits] = useState<CartoonTraits>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null')
      if (
        saved &&
        Object.keys(defaultTraits).every(
          (key) => typeof saved[key] === 'string',
        ) &&
        /^#[0-9a-f]{6}$/i.test(saved.skinHex) &&
        /^#[0-9a-f]{6}$/i.test(saved.hairHex) &&
        ['short', 'wavy', 'long'].includes(saved.hairStyle) &&
        ['none', 'round', 'square'].includes(saved.glassesStyle) &&
        ['none', 'goatee', 'full'].includes(saved.beardStyle) &&
        ['orange', 'indigo', 'emerald', 'rose', 'charcoal'].includes(
          saved.headwearColorId,
        )
      )
        return cartoonTraitsForApi(saved)
    } catch {}
    return defaultTraits
  })
  const [mode, setMode] = useState<CartoonMode>('runner')
  const [portrait, setPortrait] = useState<HTMLCanvasElement | null>(null)
  const [referencePhoto, setReferencePhoto] = useState<string | null>(null)
  const [aiSprite, setAiSprite] = useState<AiSprite | null>(null)
  const [aiSpriteUrl, setAiSpriteUrl] = useState<string | null>(null)
  const [useAi, setUseAi] = useState(false)
  const [profileBadge, setProfileBadge] = useState('')
  const [studioOpen, setStudioOpen] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [themes, setThemes] = useState<Record<string, RoadTheme>>({})
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [replacementReady, setReplacementReady] = useState(false)
  const [loadVersion, setLoadVersion] = useState(0)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadFailed(false)
    setLoadError('')
    setError('')
    void (async () => {
      try {
        const saved = await api.explorerAppearance(learnerId)
        if (saved) {
          const [savedPortrait, savedSprite] = await Promise.all([
            saved.portrait_image ? canvasFromUrl(saved.portrait_image) : null,
            saved.ai_sprite ? canvasFromUrl(saved.ai_sprite.image) : null,
          ])
          if (cancelled) return
          setTraits(saved.traits)
          setMode(saved.mode)
          setPortrait(savedPortrait)
          setAiSprite(
            savedSprite && saved.ai_sprite
              ? { canvas: savedSprite, crop: saved.ai_sprite.crop }
              : null,
          )
          setAiSpriteUrl(saved.ai_sprite?.image ?? null)
          setUseAi(saved.use_ai)
          setProfileBadge((saved.use_ai && saved.ai_sprite?.image) || saved.portrait_image || generateVectorAvatarBadgeUrl(saved.traits))
        } else if (!cancelled) {
          setProfileBadge(generateVectorAvatarBadgeUrl(defaultTraits))
        }
      } catch {
        if (cancelled) return
        setLoadFailed(true)
        setLoadError(
          'Your saved picture could not be loaded. Try again, or upload a new photo to replace it.',
        )
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [learnerId, loadVersion])
  const updateTrait = useCallback(
    (key: keyof CartoonTraits, value: string) => {
      setTraits((previous) => ({ ...previous, [key]: value }))
      if (portrait || useAi || aiSprite) {
        setMessage('Your character stays intact. Create an updated illustration to apply these appearance choices.')
      }
    },
    [portrait, useAi, aiSprite],
  )
  const selectMode = useCallback(
    (nextMode: CartoonMode) => {
      setMode(nextMode)
      if (useAi) {
        setMessage('Travel style updated. Your illustrated explorer will use this style on the learning path.')
      }
    },
    [useAi],
  )
  const badge = profileBadge
  const canEditAppearance = !loading && (!loadFailed || replacementReady)
  const saveExplorer = async () => {
    if (!canEditAppearance || saving || uploading || generating) return
    setSaving(true)
    setError('')
    try {
      await api.saveExplorerAppearance(learnerId, {
        mode,
        traits,
        portrait_image: portrait?.toDataURL('image/png') ?? null,
        ai_sprite:
          aiSprite && aiSpriteUrl
            ? { image: aiSpriteUrl, crop: aiSprite.crop }
            : null,
        use_ai: useAi,
      })
      setProfileBadge((useAi && aiSpriteUrl) || portrait?.toDataURL('image/png') || generateVectorAvatarBadgeUrl(traits))
      try {
        localStorage.setItem(storageKey, JSON.stringify(traits))
      } catch {}
      window.dispatchEvent(new Event('cloudpath:appearance-changed'))
      setLoadFailed(false)
      setLoadError('')
      setReplacementReady(false)
      setStudioOpen(false)
    } catch {
      setError(
        'Your explorer could not be saved. Please try again; keep this window open until it is saved.',
      )
    } finally {
      setSaving(false)
    }
  }
  const uploadPhoto = async (file: File) => {
    setUploading(true)
    setError('')
    setMessage('')
    try {
      const { image, url } = await readImage(file, 512)
      const detected = analyzeSelfieAttributes(image)
      setPortrait(createCartoonizedPortraitCanvas(image))
      setReferencePhoto(url)
      setTraits((previous) => cartoonTraitsForApi({ ...previous, ...detected }))
      setAiSprite(null)
      setAiSpriteUrl(null)
      setUseAi(false)
      setReplacementReady(true)
      setMessage(
        'Your photo is ready. Create an illustration from it, or adjust the appearance settings first.',
      )
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'The photo could not be processed.',
      )
    } finally {
      setUploading(false)
    }
  }
  const reset = () => {
    setTraits(defaultTraits)
    setMode('runner')
    setPortrait(null)
    setReferencePhoto(null)
    setAiSprite(null)
    setAiSpriteUrl(null)
    setUseAi(false)
    setReplacementReady(false)
    setError('')
    setMessage('Your default vector explorer is restored.')
  }
  const useWalkableAppearance = () => {
    setPortrait(null)
    setReferencePhoto(null)
    setAiSprite(null)
    setAiSpriteUrl(null)
    setUseAi(false)
    setMessage('Your appearance settings are now on the animated, walkable explorer.')
  }
  const generateSprite = async (useReferencePhoto = false) => {
    if (generating || !aiEnabled) return
    setGenerating(true)
    setError('')
    setMessage('')
    try {
      const result = await api.generateCartoonSprite({
        mode,
        traits,
        reference_image: useReferencePhoto
          ? (referencePhoto ?? portrait?.toDataURL('image/png') ?? null)
          : null,
      })
      if (!/^data:image\/(png|jpeg|webp);base64,/.test(result.image))
        throw new Error('The image service returned an unsupported image.')
      const image = await imageFromUrl(result.image)
      // Keep saved artwork small enough for the existing request limit.
      const canvas = document.createElement('canvas')
      const scale = Math.min(
        1,
        512 / Math.max(image.naturalWidth, image.naturalHeight),
      )
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      canvas
        .getContext('2d')!
        .drawImage(image, 0, 0, canvas.width, canvas.height)
      const sprite = removeBackgroundToTransparentSprite(
        await imageFromUrl(canvas.toDataURL('image/png')),
      )
      setAiSprite(sprite)
      setAiSpriteUrl(sprite.canvas.toDataURL('image/png'))
      setUseAi(true)
      setMessage('Your cartoon preview is ready. Save it to update your profile.')
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'The cartoon sprite could not be generated.',
      )
    } finally {
      setGenerating(false)
      onAiUsageChanged()
    }
  }
  const selectTheme = (path: string, preset: string) => {
    if (SCENIC_PRESETS[preset])
      setThemes((previous) => ({
        ...previous,
        [path]: { preset, background: null },
      }))
  }
  const uploadBackground = async (path: string, file: File) => {
    setError('')
    try {
      const { image, url } = await readImage(file)
      const ambient = extractAmbientAccent(image)
      setThemes((previous) => ({
        ...previous,
        [path]: {
          preset: previous[path]?.preset ?? 'alpine',
          background: url,
          glow: ambient.glow,
        },
      }))
      setMessage('Custom road background applied.')
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'This background could not be read.',
      )
    }
  }
  return (
    <Context.Provider
      value={{
        available: true,
        mode,
        setMode: selectMode,
        traits,
        updateTrait,
        portrait,
        referencePhoto,
        aiSprite,
        aiSpriteUrl,
        useAi,
        setUseAi,
        badge,
        studioOpen,
        openStudio: () => {
          setMessage('')
          setError('')
          if (loadFailed && !replacementReady) {
            setLoading(true)
            setLoadVersion((version) => version + 1)
          }
          setStudioOpen(true)
        },
        closeStudio: () => {
          if (!saving) setStudioOpen(false)
        },
        loading,
        loadFailed,
        loadError,
        canEditAppearance,
        retryLoad: () => {
          setLoading(true)
          setLoadVersion((version) => version + 1)
        },
        saving,
        saveExplorer,
        uploadPhoto,
        reset,
        generating,
        uploading,
        generateSprite,
        useWalkableAppearance,
        premiumActive,
        generationsRemaining,
        aiEnabled,
        aiBlockMessage,
        message,
        error,
        themes,
        selectTheme,
        uploadBackground,
      }}
    >
      {children}
    </Context.Provider>
  )
}
export const useCartoon = () => useContext(Context)
