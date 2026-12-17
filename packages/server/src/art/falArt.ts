import { createFalClient, type FalClient } from '@fal-ai/client'

// Server-only fal integration for boss sprites and art.
// FAL_KEY is read from the server env (packages/server/.env). Never send it to the client.

export const BOSS_ART_ENDPOINT = 'google/nano-banana-3'

export type BossArtResolution = '1K' | '2K' | '4K' | '8K'
export type BossArtAspectRatio =
  | 'auto' | '21:9' | '16:9' | '3:2' | '4:3' | '5:4' | '1:1'
  | '4:5' | '3:4' | '2:3' | '9:16' | '4:1' | '1:4' | '8:1' | '1:8'

export interface BossArtRequest {
  prompt: string
  /** Transparent PNG for sprites; opaque for backgrounds and splash art. */
  transparent?: boolean
  aspectRatio?: BossArtAspectRatio
  resolution?: BossArtResolution
  seed?: number
}

export interface BossArtImage {
  url: string
  content_type?: string
  file_name?: string
}

export interface BossArtResult {
  requestId: string
  images: BossArtImage[]
  description: string
  /** Cost reported by fal for this request, in USD, when available. */
  cost?: number
}

/** Builds the Nano Banana 3 input. Transparent output requires PNG. */
export function buildBossArtInput(req: BossArtRequest) {
  const prompt = req.prompt.trim()
  if (!prompt) throw new Error('Boss art prompt must not be empty')
  return {
    prompt,
    num_images: 1,
    aspect_ratio: req.aspectRatio ?? '1:1',
    resolution: req.resolution ?? '1K',
    output_format: 'png' as const,
    background: req.transparent === false ? ('opaque' as const) : ('transparent' as const),
    ...(req.seed !== undefined ? { seed: req.seed } : {}),
  }
}

let client: FalClient | undefined

function getClient(): FalClient {
  if (!process.env.FAL_KEY) {
    throw new Error('FAL_KEY is not set in the server environment')
  }
  client ??= createFalClient({ credentials: () => process.env.FAL_KEY })
  return client
}

/**
 * Generates one boss image. This is a BILLABLE fal request (roughly $0.04 at 1K
 * per fal's published example). Call it only from trusted server code, never
 * from a public route without auth and rate limits.
 */
export async function generateBossArt(
  req: BossArtRequest,
  onQueued?: (requestId: string) => void,
): Promise<BossArtResult> {
  const input = buildBossArtInput(req)
  const result = await getClient().subscribe(BOSS_ART_ENDPOINT, {
    input,
    logs: false,
    onEnqueue: onQueued,
  })
  const data = result.data as {
    images: BossArtImage[]
    description?: string
    usage?: { cost?: number }
  }
  return {
    requestId: result.requestId,
    images: data.images ?? [],
    description: data.description ?? '',
    cost: data.usage?.cost,
  }
}
