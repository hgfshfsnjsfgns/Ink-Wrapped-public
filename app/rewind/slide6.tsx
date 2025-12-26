"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { Typography } from "@inkonchain/ink-kit";

// --- CONFIGURATION ---
const EXPLORER_API = "https://explorer.inkonchain.com/api";

const GLOBES = {
  americas: "/emoji/glass/globe/america.png",
  europe: "/emoji/glass/globe/europe.png",
  asia: "/emoji/glass/globe/asia.png",
  middle_east: "/emoji/glass/globe/middleeast.png",
};

// --- MAIN COMPONENT ---
export default function Slide7({ address }: { address: string }) {
  const [loading, setLoading] = useState(true);
  const [region, setRegion] = useState<{
    name: string;
    image: string;
    description: string;
  }>({
    name: "Global Citizen",
    image: GLOBES.europe, 
    description: "Analyzing timezone...",
  });

  // --- LOGIC: DETERMINE REGION ---
  useEffect(() => {
    if (!address) return;

    const determineRegion = async () => {
      try {
        // Fetch last 200 transactions
        const response = await fetch(
          `${EXPLORER_API}?module=account&action=txlist&address=${address}&startblock=0&endblock=99999999&page=1&offset=200&sort=desc`
        );
        const data = await response.json();

        if (data.status === "1" && Array.isArray(data.result)) {
          let totalHours = 0;
          let count = 0;
          
          data.result.forEach((tx: any) => {
            if (tx.timeStamp) {
                const date = new Date(parseInt(tx.timeStamp) * 1000);
                totalHours += date.getUTCHours();
                count++;
            }
          });

          if (count > 0) {
            const avgUtcHour = totalHours / count;
            
            // Logic: Map average active hour (UTC) to probable region
            if (avgUtcHour >= 21 || avgUtcHour < 7) {
                setRegion({ name: "Asia / Pacific", image: GLOBES.asia, description: "Early risers & Eastern markets." });
            } else if (avgUtcHour >= 7 && avgUtcHour < 16) {
                setRegion({ name: "Europe / Africa", image: GLOBES.europe, description: "Prime time builder." });
            } else {
                setRegion({ name: "Americas", image: GLOBES.americas, description: "Western hemisphere vibes." });
            }
          }
        }
      } catch (err) {
        console.error("Region error", err);
      } finally {
        setLoading(false);
      }
    };

    determineRegion();
  }, [address]);

  return (
    <div
      className="s7"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "space-between",
        // Padding optimized to prevent crop on mobile
        padding: "24px 24px 32px 24px",
        isolation: "isolate",
        backgroundColor: "var(--black)",
      }}
    >
      <style>{`
        /* =========================================
           1. CSS VARIABLES (INK MONOCHROME)
           ========================================= */
        :root {
          /* Neutrals */
          --black: #000000;
          --white: #FFFFFF;

          /* Palette */
          --purple-200: #BB86FC; /* Light / Accent */
          --purple-500: #6200EE; /* Primary / Brand */
          --purple-700: #3700B3; /* Dark / Depth */
        }

        .s7 {
          --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
        }

        /* =========================================
           2. ANIMATIONS
           ========================================= */
        
        /* Globe Appearance */
        @keyframes globeEnter {
            0% { opacity: 0; transform: scale(0.6) translateY(50px); filter: blur(20px); }
            100% { opacity: 1; transform: scale(1) translateY(0); filter: blur(0); }
        }

        /* Gentle Hover Float */
        @keyframes floatGlobe {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-15px); }
        }

        /* Core Glow Pulse (Purple 500/700) */
        @keyframes pulseGlowStrict {
          0%, 100% { 
            opacity: 0.4; 
            transform: translate(-50%, -50%) scale(1); 
            background: radial-gradient(circle, var(--purple-500) 0%, transparent 60%); 
          }
          50% { 
            opacity: 0.7; 
            transform: translate(-50%, -50%) scale(1.3); 
            background: radial-gradient(circle, var(--purple-700) 0%, transparent 70%); 
          }
        }

        /* Standard Fade In */
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }

        /* =========================================
           3. LAYOUT & RESPONSIVENESS
           ========================================= */
        
        /* Flexible container that shrinks if space is tight */
        .globe-stage-container {
            flex: 1;
            display: flex;
            align-items: center;
            justify-content: center;
            width: 100%;
            padding: 10px 0; 
            min-height: 0; 
        }

        .globe-stage {
          position: relative;
          /* Responsive sizing: Max 80% of width or 300px */
          width: min(80vw, 300px);
          aspect-ratio: 1/1;
          z-index: 10;
          animation: globeEnter 1.4s var(--ease-spring) backwards 0.2s;
        }

        .globe-anim-wrapper {
            position: relative;
            width: 100%; height: 100%;
            animation: floatGlobe 7s ease-in-out infinite 1.4s;
        }

        /* =========================================
           4. VISUAL EFFECTS (STRICT MONOCHROME)
           ========================================= */
        
        /* 1. Desaturate the base image */
        .globe-texture {
            object-fit: contain;
            filter: grayscale(100%) brightness(1.2) contrast(1.1);
            position: relative;
            z-index: 1;
            opacity: 0.8;
        }

        /* 2. Overlay a purple gradient using masking to tint the landmasses */
        .globe-hex-overlay {
            position: absolute;
            inset: 0;
            z-index: 2;
            /* Gradient from Accent (200) to Dark (700) */
            background: radial-gradient(circle at 30% 30%, var(--purple-200), var(--purple-500), var(--purple-700));
            
            -webkit-mask-image: var(--bg-image);
            mask-image: var(--bg-image);
            -webkit-mask-size: contain;
            mask-size: contain;
            -webkit-mask-repeat: no-repeat;
            mask-repeat: no-repeat;
            -webkit-mask-position: center;
            mask-position: center;

            mix-blend-mode: hard-light;
            opacity: 0.7;
        }

        /* Background Glow Blob */
        .ink-glow-bg {
            position: absolute;
            top: 50%; left: 50%;
            width: 70%; height: 70%;
            filter: blur(50px);
            z-index: -1;
            animation: pulseGlowStrict 5s ease-in-out infinite alternate;
        }
        
        /* Glass Badge Component */
        .region-badge {
            /* Purple 700 @ 30% */
            background: rgba(55, 0, 179, 0.3);
            /* Purple 200 @ 20% */
            border: 1px solid rgba(187, 134, 252, 0.2);
            padding: 12px 32px;
            border-radius: 100px;
            backdrop-filter: blur(12px);
            /* Glow Shadow */
            box-shadow: 0 0 40px -10px rgba(98, 0, 238, 0.4);
            animation: fadeIn 1s ease-out 0.6s backwards;
            position: relative;
            display: inline-block;
        }
      `}</style>

      {/* --- LAYER 1: HEADER --- */}
      <div style={{ textAlign: "center", width: "100%", animation: "fadeIn 0.8s ease-out", zIndex: 20 }}>
        <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "2px", color: "var(--purple-200)" }}>
            Onchain Footprint
        </Typography>
        <Typography variant="display-2" style={{ fontWeight: 800, marginTop: 4, color: "var(--white)" }}>
            Active Zone
        </Typography>
      </div>

      {/* --- LAYER 2: GLOBE VISUALIZATION --- */}
      <div className="globe-stage-container">
          <div className="globe-stage">
            {/* Atmospheric Glow */}
            <div className="ink-glow-bg" />
            
            {/* Floating Container */}
            <div className="globe-anim-wrapper">
                {/* Base Image (Grayscale) */}
                <Image 
                    src={region.image}
                    alt="Region Globe Texture"
                    fill
                    sizes="350px"
                    className="globe-texture"
                    priority
                />
                {/* Tint Overlay (Purple) */}
                <div 
                    className="globe-hex-overlay" 
                    style={{ "--bg-image": `url(${region.image})` } as React.CSSProperties}
                />
            </div>
          </div>
      </div>

      {/* --- LAYER 3: REGION INFO --- */}
      <div style={{ textAlign: "center", zIndex: 10, position: "relative", paddingBottom: "10px" }}>
        {/* Glass Badge */}
        <div className="region-badge">
            <Typography variant="h2" style={{ fontWeight: 800, color: "var(--white)", letterSpacing: "-0.5px" }}>
                {loading ? "Locating..." : region.name}
            </Typography>
        </div>
        
        {/* Description */}
        <Typography 
            variant="body-1" 
            style={{ 
                marginTop: 16, 
                fontWeight: 500, 
                color: "var(--purple-200)", /* Secondary Text */
                animation: "fadeIn 1s ease-out 0.8s backwards" 
            }}
        >
            {loading ? "Analyzing timestamps..." : region.description}
        </Typography>
      </div>

    </div>
  );
}