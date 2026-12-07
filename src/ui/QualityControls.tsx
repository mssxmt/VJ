import { QUALITY_LABEL, QUALITY_TIERS, type QualityTier } from '../render/quality'
import { useQualityStore } from '../render/qualityStore'

/** Render-quality tier + live frame rate / buffer readout. Auto trades
 *  pixels for frame rate; fixed tiers pin a pixel budget (720p..4K). */
export function QualityControls() {
  const tier = useQualityStore((s) => s.tier)
  const setTier = useQualityStore((s) => s.setTier)
  const fps = useQualityStore((s) => s.fps)
  const [w, h] = useQualityStore((s) => s.renderSize)
  const samples = useQualityStore((s) => s.samples)
  return (
    <div className="quality-row">
      <label className="scene-check" title="Render resolution budget. Auto lowers pixels when the frame rate drops and raises them when there is headroom.">
        Quality
        <select
          className="device-select"
          aria-label="Render quality"
          value={tier}
          onChange={(e) => setTier(e.target.value as QualityTier)}
        >
          {QUALITY_TIERS.map((t) => <option key={t} value={t}>{QUALITY_LABEL[t]}</option>)}
        </select>
      </label>
      <span className={fps > 0 && fps < 50 ? 'quality-readout slow' : 'quality-readout'} role="status" title="Measured frame rate · render buffer size · deck anti-aliasing">
        {fps} fps · {w}×{h}{samples > 0 ? ` · MSAA ${samples}x` : ''}
      </span>
    </div>
  )
}
