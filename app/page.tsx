"use client";

import React, { useState, useRef, Suspense, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Canvas, useFrame } from "@react-three/fiber";
import { useGLTF, Environment, Float, PerformanceMonitor, Lightformer } from "@react-three/drei";
import * as THREE from "three";
import { Sparkles, BarChart3, Share2 } from "lucide-react";
import { useAccount } from "wagmi";
import Header from "./components/Header";

// --- ASSET PRELOADING ---
// Preload 3D asset to prevent layout shift or pop-in
useGLTF.preload("/inkcompressed.glb");

// --- INTERFACES ---
interface ModelProps {
  scrollRef: React.MutableRefObject<number>;
}

// --- 3D COMPONENT: INK MATERIAL & ANIMATION ---
function InkBackgroundModel({ scrollRef }: ModelProps) {
  const { scene } = useGLTF("/inkcompressed.glb");
  const modelRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    if (modelRef.current) {
      // PERFORMANCE: Cap delta to 0.1s to prevent "spin jumping" after tab switching
      const safeDelta = Math.min(delta, 0.1);

      // 1. Idle Animation: Slow, consistent rotation
      modelRef.current.rotation.y += safeDelta * 0.05;

      // 2. Scroll Interaction: Smooth tilt towards the user
      // Interpolates between base angle (0.4) and max angle based on scroll
      const targetTilt = 0.4 + (scrollRef.current * 1.2);
      modelRef.current.rotation.x = THREE.MathUtils.lerp(
        modelRef.current.rotation.x,
        targetTilt,
        safeDelta * 2
      );
    }
  });

  // APPLY MATERIAL: Ink Monochrome Glass
  React.useLayoutEffect(() => {
    scene.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.material = new THREE.MeshPhysicalMaterial({
          // Base color: Very Dark Purple (Near Black)
          color: "#1a0033",        
          emissive: "#000000",
          // Finish: Satin (0.3) - reduces harsh noise, looks smoother
          roughness: 0.3,          
          // Metalness: Balanced (0.5) - looks metallic but not like chrome
          metalness: 0.5,          
          transmission: 1.0,       // Glass-like depth
          thickness: 4.5,
          // Attenuation: The color inside the glass (Purple 700)
          attenuationColor: "#3700B3", 
          attenuationDistance: 1.0, 
          ior: 1.5,
          // Reflections: Softened intensity
          envMapIntensity: 2.0,    
          clearcoat: 1.0,
          clearcoatRoughness: 0.25, // Blurry top coat for softness
        });
      }
    });
  }, [scene]);

  return (
    <Float speed={1.5} rotationIntensity={0.2} floatIntensity={0.5}>
      <primitive
        object={scene}
        ref={modelRef}
        scale={3.5}
        position={[0, -0.5, -2]}
        rotation={[0.4, 0, 0]} 
      />
    </Float>
  );
}

// --- 3D COMPONENT: STUDIO LIGHTING ---
function MixedStudioEnvironment() {
  return (
    // OPTIMIZATION: Resolution reduced to 256 for mobile performance
    <Environment resolution={256}>
      <group rotation={[-Math.PI / 3, 0, 1]}>
        {/* Purple 200 Light Strip */}
        <Lightformer form="rect" intensity={8} position={[-5, 1, -1]} scale={[10, 5, 1]} rotation-y={Math.PI / 2} color="#BB86FC" />
        {/* Purple 700 Light Strip */}
        <Lightformer form="rect" intensity={8} position={[5, 1, -1]} scale={[10, 5, 1]} rotation-y={-Math.PI / 2} color="#3700B3" />
        
        {/* Ceiling Softbox for General Visibility (White) */}
        <Lightformer form="rect" intensity={5} position={[0, 8, 0]} scale={[10, 10, 1]} rotation-x={Math.PI / 2} color="#FFFFFF" />
        
        {/* Key Light Strip for Definition */}
        <Lightformer form="rect" intensity={10} position={[8, 5, -2]} scale={[5, 1, 1]} rotation={[Math.PI/4, Math.PI/4, 0]} color="#FFFFFF" />
        
        {/* Background Ambient Glow (Deep Purple) */}
        <Lightformer form="circle" intensity={3} position={[0, -5, -10]} scale={20} color="#1a0033" />
      </group>
    </Environment>
  );
}

// --- 3D COMPONENT: SCENE SPOTLIGHTS ---
function SceneLighting() {
  return (
    <>
      {/* Ambient light to lift shadows slightly */}
      <ambientLight intensity={1.5} color="#1a0033" />
      
      {/* Rim Light (Purple 200 - Accent) */}
      <spotLight
        position={[-20, 10, -10]}
        intensity={80} 
        color="#BB86FC" 
        angle={0.4}
        penumbra={0.5}
        distance={100}
      />

      {/* Front Fill (Purple 500 - Primary) */}
      <spotLight
        position={[10, 10, 10]}
        intensity={30} 
        color="#6200EE"
        angle={0.6}
        penumbra={1}
        distance={60}
      />
      
      {/* Top White Directional for Crisp Edges */}
      <directionalLight position={[0, 10, 5]} intensity={1.5} color="#FFFFFF" />
    </>
  );
}

// --- MAIN PAGE COMPONENT ---
export default function HomePage() {
  const router = useRouter();
  const { address: connectedAddress, isConnected } = useAccount();
  
  const [address, setAddress] = useState("");
  // OPTIMIZATION: State to manage DPR (Quality) based on device performance
  const [dpr, setDpr] = useState(1.5); 
  
  const scrollProgress = useRef(0);

  // Auto-fill wallet address if connected
  useEffect(() => {
    if (isConnected && connectedAddress) {
      setAddress(connectedAddress);
    }
  }, [isConnected, connectedAddress]);

  // Scroll Listener (Passive for performance)
  useEffect(() => {
    const handleScroll = () => {
      const totalHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = totalHeight > 0 ? window.scrollY / totalHeight : 0;
      scrollProgress.current = Math.min(Math.max(progress, 0), 1);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const go = (addr: string = address) => {
    const value = addr.trim();
    if (!value) return;
    router.push(`/rewind?address=${encodeURIComponent(value)}&year=2025`);
  };

  return (
    <main
      style={{
        width: "100%",
        minHeight: "100vh",
        position: "relative",
        overflowX: "hidden",
        backgroundColor: "var(--bg-primary)",
        fontFamily: "'Inter', sans-serif",
      }}
    >
      <Header />

      <style jsx global>{`
        /* =========================================
           1. CSS VARIABLES (INK MONOCHROME THEME)
           ========================================= */
        :root {
          /* --- Palette Definitions --- */
          --color-black: #000000;
          --color-white: #FFFFFF;
          --purple-200: #BB86FC; /* Light / Accent */
          --purple-500: #6200EE; /* Primary / Brand */
          --purple-700: #3700B3; /* Dark / Depth */

          /* --- Semantic Mapping --- */
          --bg-primary: var(--color-black);
          --text-primary: var(--color-white);
          --text-secondary: var(--purple-200); /* REPLACES GRAY */
          
          --button-bg: var(--purple-500);
          --button-text: var(--color-white);
          
          /* --- Glassmorphism Rules --- */
          /* Base Purple 700 with transparency (0.2) */
          --card-bg: rgba(55, 0, 179, 0.2); 
          /* Base Purple 200 with transparency (0.3) */
          --card-border: rgba(187, 134, 252, 0.3); 

          /* --- Effects --- */
          --glow-outer: 0 0 20px var(--purple-500);
          --shadow-deep: drop-shadow(0 10px 30px var(--purple-700));
        }

        /* =========================================
           2. GLOBAL STYLES & LAYOUT
           ========================================= */
        body {
          background-color: var(--bg-primary);
          color: var(--text-primary);
        }

        /* Background Layer for 3D Canvas */
        .canvas-container {
          position: fixed;
          inset: 0;
          z-index: 0;
          pointer-events: none;
          /* Subtle radial gradient to center the eye */
          background: radial-gradient(circle at center, #1a0033 0%, var(--color-black) 90%);
        }

        /* Visibility Overlay: Fades bottom to black for text readability */
        .overlay-gradient {
          position: fixed;
          inset: 0;
          z-index: 1; 
          pointer-events: none;
          background: linear-gradient(
            to bottom,
            rgba(0,0,0,0) 0%,
            rgba(0,0,0,0.1) 40%,
            rgba(0,0,0,0.85) 85%,
            var(--color-black) 100%
          );
        }

        /* Main Content Wrapper */
        .content-wrapper {
          position: relative;
          z-index: 10;
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 24px;
          padding-top: 120px;
        }

        /* =========================================
           3. TYPOGRAPHY & BRANDING
           ========================================= */
        .hero-logo {
          width: 120px;
          height: 120px;
          object-fit: contain;
          margin-bottom: 24px;
          /* Outer Glow: Purple 500 */
          filter: drop-shadow(0 0 20px var(--purple-500));
        }

        .title-main {
          font-weight: 900;
          font-size: clamp(36px, 10vw, 72px);
          line-height: 1.05;
          text-align: center;
          color: var(--text-primary);
          margin-bottom: 16px;
          letter-spacing: -0.04em;
          text-shadow: 0 10px 40px rgba(98, 0, 238, 0.4);
        }

        .subtitle {
          /* STRICT: Secondary text must be Purple 200 */
          color: var(--text-secondary);
          font-size: clamp(16px, 4vw, 20px);
          text-align: center;
          max-width: 500px;
          line-height: 1.5;
          margin-bottom: 40px;
        }

        /* =========================================
           4. FORM ELEMENTS
           ========================================= */
        .input-container {
          width: 100%;
          max-width: 540px;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }

        @media (min-width: 640px) {
          .input-container { flex-direction: row; }
        }

        .custom-input {
          width: 100%;
          height: 60px;
          /* Dark background with slight transparency */
          background: rgba(10, 10, 10, 0.6);
          /* Border: Purple 200 with low opacity */
          border: 1px solid rgba(187, 134, 252, 0.2);
          border-radius: 16px;
          padding: 0 24px;
          color: var(--text-primary);
          font-size: 16px;
          outline: none;
          backdrop-filter: blur(12px);
          transition: all 0.3s ease;
        }

        .custom-input::placeholder { 
          color: rgba(187, 134, 252, 0.5); /* Purple 200 at 50% opacity */
        }

        .custom-input:focus {
          border-color: var(--purple-200);
          box-shadow: 0 0 20px rgba(98, 0, 238, 0.2);
        }

        .btn-primary {
          height: 60px;
          border-radius: 16px;
          background: var(--button-bg);
          color: var(--button-text);
          font-weight: 800;
          font-size: 16px;
          border: none;
          cursor: pointer;
          transition: all 0.2s ease;
          display: flex;
          align-items: center;
          justify-content: center;
          min-width: 140px;
          /* Outer Glow */
          box-shadow: 0 0 20px rgba(98, 0, 238, 0.4);
        }

        .btn-primary:hover {
          background: var(--purple-700); /* Darken on hover */
          transform: translateY(-2px);
          box-shadow: 0 0 30px var(--purple-500);
        }

        .btn-primary:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          box-shadow: none;
          transform: none;
        }

        /* =========================================
           5. NFT PREVIEW SECTION
           ========================================= */
        .nft-preview-section {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 40px;
          width: 100%;
          max-width: 1000px;
          margin-top: 100px;
          margin-bottom: 80px;
          padding: 0 10px;
        }

        @media (min-width: 900px) {
          .nft-preview-section {
            flex-direction: row;
            align-items: center;
            justify-content: space-between;
          }
        }

        .nft-image-container {
          flex: 1;
          display: flex;
          justify-content: center;
          perspective: 1000px;
        }

        .nft-image {
          width: 100%;
          max-width: 380px;
          height: auto;
          border-radius: 24px;
          /* Deep Shadow: Purple 700 */
          filter: drop-shadow(0 10px 30px var(--purple-700));
          transition: all 0.4s ease;
          transform: rotate(-2deg) scale(0.98);
        }

        .nft-image:hover {
          transform: rotate(0deg) scale(1.02);
        }

        .nft-content {
          flex: 1;
          text-align: center;
        }

        @media (min-width: 900px) {
          .nft-content {
            text-align: left;
            padding-left: 40px;
          }
        }

        .nft-title {
          font-size: clamp(28px, 5vw, 40px);
          font-weight: 800;
          color: var(--text-primary);
          margin-bottom: 16px;
          line-height: 1.1;
        }

        .nft-description {
          /* Secondary Text: Purple 200 */
          color: var(--text-secondary);
          font-size: 16px;
          line-height: 1.6;
          max-width: 500px;
          margin: 0 auto;
        }

        @media (min-width: 900px) {
          .nft-description { margin: 0; font-size: 18px; }
        }

        /* =========================================
           6. FEATURES GRID (GLASS CARDS)
           ========================================= */
        .features-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 20px;
          width: 100%;
          max-width: 1000px;
          padding-bottom: 60px;
        }

        @media (min-width: 768px) {
          .features-grid { grid-template-columns: repeat(3, 1fr); gap: 24px; }
        }

        .feature-card {
          /* Glass Background: Purple 700 @ 20% */
          background: var(--card-bg);
          /* Border: Purple 200 @ 30% */
          border: 1px solid var(--card-border);
          border-radius: 24px;
          padding: 28px;
          backdrop-filter: blur(10px);
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
          transition: transform 0.3s ease, border-color 0.3s ease;
        }

        .feature-card:hover {
          transform: translateY(-5px);
          border-color: var(--purple-200); /* Highlight border on hover */
          background: rgba(55, 0, 179, 0.3);
        }

        .feature-icon {
          width: 48px;
          height: 48px;
          border-radius: 12px;
          background: rgba(98, 0, 238, 0.15);
          color: var(--purple-200);
          display: flex;
          align-items: center;
          justify-content: center;
          margin-bottom: 16px;
          box-shadow: 0 0 15px rgba(98, 0, 238, 0.1);
        }

        .feature-title {
          font-size: 18px;
          font-weight: 800;
          color: var(--text-primary);
          margin-bottom: 8px;
        }

        .feature-desc {
          font-size: 14px;
          /* Secondary Text: Purple 200 */
          color: var(--text-secondary);
          line-height: 1.5;
        }
      `}</style>

      {/* --- 3D SCENE --- */}
      <div className="canvas-container">
        <Canvas
          // OPTIMIZATION: Dynamic DPR based on Performance Monitor
          dpr={[1, dpr]}
          camera={{ position: [0, 0, 7], fov: 45 }}
          gl={{ antialias: false, toneMappingExposure: 1.8 }}
        >
          {/* Automatically adjust quality if FPS drops (Crucial for mobile) */}
          <PerformanceMonitor onIncline={() => setDpr(2)} onDecline={() => setDpr(1)} />
          
          <Suspense fallback={null}>
            <MixedStudioEnvironment />
            <SceneLighting />
            <InkBackgroundModel scrollRef={scrollProgress} />
          </Suspense>
        </Canvas>
      </div>

      {/* --- VISIBILITY OVERLAY --- */}
      <div className="overlay-gradient" />

      {/* --- MAIN CONTENT --- */}
      <div className="content-wrapper">
        <img src="/ink.png" alt="Ink Logo" className="hero-logo" />
        
        <h1 className="title-main">
          Ink Wrapped<br />2025
        </h1>
        
        <p className="subtitle">
          Discover your on-chain legacy. Enter your address to generate your unique yearly recap card.
        </p>

        <form 
          className="input-container"
          onSubmit={(e) => {
            e.preventDefault();
            go(address);
          }}
        >
          <input
            type="text"
            className="custom-input"
            placeholder="0x... address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <button type="submit" disabled={!address.trim()} className="btn-primary">
            Generate
          </button>
        </form>

        {/* --- NFT PREVIEW SECTION --- */}
        <div className="nft-preview-section">
          <div className="nft-image-container">
            <img src="/exemple.png" alt="Ink Wrapped NFT Example Card" className="nft-image" />
          </div>
          <div className="nft-content">
            <h2 className="nft-title">Your Year, Immortalized on Ink.</h2>
            <p className="nft-description">
              Don't just look back at your 2025—own it. Mint your personalized Wrapped card as a unique NFT and join the community celebration. Share your on-chain achievements and build your legacy with us.
            </p>
          </div>
        </div>

        {/* --- FEATURES GRID --- */}
        <div className="features-grid">
          <div className="feature-card">
            <div className="feature-icon"><BarChart3 size={24} /></div>
            <h3 className="feature-title">Visualize Activity</h3>
            <p className="feature-desc">
              Get a deep dive into your on-chain stats. Transactions, NFT holdings, and token volume visualized.
            </p>
          </div>

          <div className="feature-card">
            <div className="feature-icon"><Sparkles size={24} /></div>
            <h3 className="feature-title">Mint Your Wrapped</h3>
            <p className="feature-desc">
              Turn your yearly recap into a permanent NFT on the Ink blockchain. Your legacy, immutable.
            </p>
          </div>

          <div className="feature-card">
            <div className="feature-icon"><Share2 size={24} /></div>
            <h3 className="feature-title">Share with Friends</h3>
            <p className="feature-desc">
              Generate a beautiful, shareable image of your Web3 journey perfect for Twitter and Farcaster.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}