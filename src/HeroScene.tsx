import { Suspense, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Float, RoundedBox, useTexture } from '@react-three/drei'
import * as THREE from 'three'

const sceneImages = [
  '/images/bolu-pandan.jpg',
  '/images/fudgy-brownis.jpeg',
  '/images/matcha.jpeg',
]

function PhotoCard({ image, position, rotation, scale = 1 }: {
  image: string
  position: [number, number, number]
  rotation: [number, number, number]
  scale?: number
}) {
  const texture = useTexture(image)

  return (
    <Float speed={1.2} rotationIntensity={0.12} floatIntensity={0.22}>
      <group position={position} rotation={rotation} scale={scale}>
        <RoundedBox args={[2.08, 3.35, 0.12]} radius={0.12} smoothness={4}>
          <meshStandardMaterial color="#f4e7d7" roughness={0.7} />
        </RoundedBox>
        <mesh position={[0, 0, 0.071]}>
          <planeGeometry args={[1.86, 3.1]} />
          <meshStandardMaterial map={texture} roughness={0.72} />
        </mesh>
      </group>
    </Float>
  )
}

function BakeryComposition() {
  const group = useRef<THREE.Group>(null)

  useFrame(({ pointer, clock }) => {
    if (!group.current) return
    group.current.rotation.y = THREE.MathUtils.lerp(group.current.rotation.y, pointer.x * 0.12, 0.035)
    group.current.rotation.x = THREE.MathUtils.lerp(group.current.rotation.x, -pointer.y * 0.07, 0.035)
    group.current.position.y = Math.sin(clock.elapsedTime * 0.45) * 0.04
  })

  return (
    <group ref={group} rotation={[0.01, -0.03, 0]}>
      <PhotoCard image={sceneImages[0]} position={[-0.78, 0.05, 0.25]} rotation={[0, 0.12, -0.055]} scale={0.9} />
      <PhotoCard image={sceneImages[1]} position={[0.88, 0.12, -0.35]} rotation={[0, -0.13, 0.055]} scale={0.82} />
      <PhotoCard image={sceneImages[2]} position={[0.08, -1.42, 0.6]} rotation={[0.05, -0.03, 0.02]} scale={0.42} />
    </group>
  )
}

export default function HeroScene() {
  const [useFallback, setUseFallback] = useState(true)

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const smallScreen = window.matchMedia('(max-width: 720px)')
    const update = () => setUseFallback(reducedMotion.matches || smallScreen.matches)
    update()
    reducedMotion.addEventListener('change', update)
    smallScreen.addEventListener('change', update)
    return () => {
      reducedMotion.removeEventListener('change', update)
      smallScreen.removeEventListener('change', update)
    }
  }, [])

  if (useFallback) {
    return (
      <div className="hero-fallback" aria-label="Pilihan produk Namiya Cake & Co.">
        {sceneImages.map((image, index) => <img key={image} src={image} alt={['Bolu Pandan', 'Brownies Fudgy', 'Matcha'][index]} />)}
      </div>
    )
  }

  return (
    <div className="hero-canvas" role="img" aria-label="Komposisi 3D interaktif produk Namiya Cake & Co.">
      <Canvas camera={{ position: [0, 0, 7], fov: 42 }} dpr={[1, 1.6]} gl={{ antialias: true, alpha: true }}>
        <ambientLight intensity={1.8} />
        <directionalLight position={[4, 5, 6]} intensity={2.5} color="#fff1dc" />
        <pointLight position={[-4, -2, 3]} intensity={1.5} color="#d99066" />
        <Suspense fallback={null}><BakeryComposition /></Suspense>
      </Canvas>
    </div>
  )
}
