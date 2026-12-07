// dataTransfer types for scene drag & drop. Kept out of the component modules
// so React Fast Refresh can still hot-swap them (component files that also
// export constants force a full reload).

/** Carries a library scene id (SceneLibrary rows -> pads). */
export const SCENE_DRAG_TYPE = 'application/x-vj-scene'
/** Carries a pad index of the current bank (pad -> pad swap). */
export const PAD_DRAG_TYPE = 'application/x-vj-pad'
