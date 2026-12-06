import type { AiSprite, CartoonMode, CartoonTraits } from './cartoonEngine'

// Photo detection and older browser storage can contain extra hints. Only
// editable appearance fields belong in saved profiles and AI requests.
export function cartoonTraitsForApi(traits: CartoonTraits): CartoonTraits {
  return {
    skinHex: traits.skinHex,
    skinName: traits.skinName,
    hairHex: traits.hairHex,
    hairColorLabel: traits.hairColorLabel,
    hairStyle: traits.hairStyle,
    glassesStyle: traits.glassesStyle,
    beardStyle: traits.beardStyle,
    headwearColorId: traits.headwearColorId,
  }
}

export type ExplorerAppearance = {
  mode: CartoonMode
  traits: CartoonTraits
  portrait_image: string | null
  ai_sprite: { image: string; crop: AiSprite['crop'] } | null
  use_ai: boolean
}
