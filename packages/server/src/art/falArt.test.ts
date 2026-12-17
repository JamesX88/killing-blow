import { describe, it, expect } from 'vitest'
import { buildBossArtInput } from './falArt.js'

describe('buildBossArtInput', () => {
  it('defaults to a transparent 1K square PNG', () => {
    expect(buildBossArtInput({ prompt: ' lava golem ' })).toEqual({
      prompt: 'lava golem',
      num_images: 1,
      aspect_ratio: '1:1',
      resolution: '1K',
      output_format: 'png',
      background: 'transparent',
    })
  })

  it('supports opaque art and a seed', () => {
    const input = buildBossArtInput({ prompt: 'arena', transparent: false, aspectRatio: '16:9', seed: 7 })
    expect(input.background).toBe('opaque')
    expect(input.aspect_ratio).toBe('16:9')
    expect(input.seed).toBe(7)
  })

  it('rejects an empty prompt', () => {
    expect(() => buildBossArtInput({ prompt: '   ' })).toThrow()
  })
})
