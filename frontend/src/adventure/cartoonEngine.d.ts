export type CartoonMode = 'runner' | 'motorcycle'
export type CartoonTraits = {
  skinHex: string; skinName: string; hairHex: string; hairColorLabel: string
  hairStyle: string; glassesStyle: string; beardStyle: string; headwearColorId: string
}
export type AiSprite = { canvas: HTMLCanvasElement; crop: { x: number; y: number; w: number; h: number } }
export type Scene = { id: string; name: string; isNight: boolean; skyBg: string; roadGlow: string; roadAsphaltTop: string; roadAsphaltBottom: string; roadShoulder: string; farMountain: string; midMountain: string; nearHill: string; foregroundMeadow: string; treePrimary: string; treeSecondary: string }
export const SCENIC_PRESETS: Record<string, Scene>
export const SKIN_PALETTE: { id: string; name: string; hex: string }[]
export const HEADWEAR_PALETTE: { id: string; name: string; main: string; dark: string; accent: string }[]
export function analyzeSelfieAttributes(image: HTMLImageElement): Omit<CartoonTraits, 'headwearColorId'> & { hasGlasses: boolean }
export function createCartoonizedPortraitCanvas(image: HTMLImageElement): HTMLCanvasElement
export function extractAmbientAccent(image: HTMLImageElement): { glow: string; [key: string]: string }
export function removeBackgroundToTransparentSprite(image: HTMLImageElement): AiSprite
export function generateVectorAvatarBadgeUrl(traits: CartoonTraits): string
export function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void
export type CharacterOptions = { time: number; isMoving: boolean; celebrateProgress: number; traits: CartoonTraits; nonAiPortraitCanvas?: HTMLCanvasElement | null; aiImage?: AiSprite | null; useAiHead?: boolean; isNight?: boolean }
export function drawStudentRunner25D(ctx: CanvasRenderingContext2D, options: CharacterOptions): void
export function drawMotorcycleTourer25D(ctx: CanvasRenderingContext2D, options: CharacterOptions): void
