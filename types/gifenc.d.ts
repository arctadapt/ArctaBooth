// Types for the gifenc 1.0.3 APIs used by the photo session encoders.
declare module "gifenc" {
  type Pixels = Uint8Array | Uint8ClampedArray
  type Palette = number[][]
  type Format = "rgb565" | "rgb444" | "rgba4444"

  export function quantize(pixels: Pixels, maxColors: number, options?: {
    format?: Format
    oneBitAlpha?: boolean | number
    clearAlpha?: boolean
    clearAlphaThreshold?: number
    clearAlphaColor?: number
  }): Palette

  export function applyPalette(pixels: Pixels, palette: Palette, format?: Format): Uint8Array<ArrayBuffer>

  interface Encoder {
    writeFrame(index: Uint8Array, width: number, height: number, options?: {
      palette?: Palette
      first?: boolean
      transparent?: boolean
      transparentIndex?: number
      delay?: number
      repeat?: number
      dispose?: number
    }): void
    finish(): void
    bytes(): Uint8Array<ArrayBuffer>
  }

  export function GIFEncoder(options?: { auto?: boolean; initialCapacity?: number }): Encoder
}
