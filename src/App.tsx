import { useEffect } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { AutoPilot } from './control/auto'
import { Panel } from './ui/Panel'
import { audioEngine } from './audio/engine'
import { transport } from './control/transport'
import { useSceneStore } from './scenes/store'
import { useMidiStore } from './midi/midi'
import { ProgramRenderer } from './render/ProgramRenderer'

function AudioUpdater() {
  // Run audio analysis once per frame before consumers read audioFrame, then
  // advance the transport so quantized reservations fire on this frame's beat.
  useFrame((state) => {
    audioEngine.update(state.clock.elapsedTime)
    transport.update()
  })
  return null
}

export default function App() {
  useEffect(() => {
    void useSceneStore.getState().initialize()
    // App owns the MIDI connection lifecycle (idempotent init).
    useMidiStore.getState().init()
    const flush = () => { void useSceneStore.getState().flushRecovery() }
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const { dirty, busy } = useSceneStore.getState()
      if (dirty || busy) {
        event.preventDefault()
        event.returnValue = ''
      }
      flush()
    }
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', beforeUnload)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', beforeUnload)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  return (
    <>
      <Canvas camera={{ position: [0, 2, 8], fov: 50 }} gl={{ antialias: true }}>
        <AudioUpdater />
        <AutoPilot />
        {/* Owns both deck scenes/cameras/pipelines and the final composite;
            its renderPriority-1 useFrame replaces R3F's automatic render. */}
        <ProgramRenderer />
      </Canvas>
      <Panel />
    </>
  )
}
