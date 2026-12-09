// Background dispatcher: mounts exactly one per-kind renderer behind the
// scene's primary object. Switching kind unmounts the previous renderer —
// disposing its geometry/materials — so structural rebuilds happen on kind
// (and structural param) changes only, never per frame.
import type { BackgroundProps } from './types'
import { resolveKindProps } from './common'
import { Solid } from './Solid'
import { Gradient } from './Gradient'
import { Grid } from './Grid'
import { Tunnel } from './Tunnel'
import { NoiseField } from './NoiseField'
import { Starfield } from './Starfield'
import { MediaBackground } from './MediaBackground'

export type { BackgroundProps } from './types'

export function Background(props: BackgroundProps) {
  const { density, speed, depth, scale, colors } = resolveKindProps(props)
  const kindProps = { density, speed, depth, scale, colors }
  switch (props.kind) {
    case 'solid':
      return <Solid {...kindProps} />
    case 'gradient':
      return <Gradient {...kindProps} />
    case 'grid':
      return <Grid {...kindProps} />
    case 'tunnel':
      return <Tunnel {...kindProps} />
    case 'noiseField':
      return <NoiseField {...kindProps} />
    case 'starfield':
      return <Starfield {...kindProps} />
    case 'image':
    case 'video':
      return <MediaBackground {...kindProps} assetId={props.assetId} kind={props.kind} />
    default:
      // Unreachable while BackgroundKind stays a closed union.
      return null
  }
}
