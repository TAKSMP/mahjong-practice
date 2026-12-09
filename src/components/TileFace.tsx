import { memo } from 'react'
import type { Kind } from '../engine/tiles'
import { TILE_ART, RED_ART } from './tileArt'

export const TileFace = memo(function TileFace({ kind, red }: { kind: Kind; red?: boolean }) {
  // Only fixed, locally generated SVG fragments; never user-supplied markup.
  const art = (red ? RED_ART[kind] : undefined) ?? TILE_ART[kind] ?? ''
  return <svg viewBox="0 0 60 80" className="tile-svg" aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />
})
