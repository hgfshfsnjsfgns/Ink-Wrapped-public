"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { Typography } from "@inkonchain/ink-kit";

// --- CONFIGURATION ---
const EXPLORER_API = "https://explorer.inkonchain.com/api";

const ZODIAC_ICONS = [
  "/emoji/glass/symbol-glass/capricorn.png",
  "/emoji/glass/symbol-glass/aquarius.png",
  "/emoji/glass/symbol-glass/pisces.png",
  "/emoji/glass/symbol-glass/aries.png",
  "/emoji/glass/symbol-glass/taurus.png",
  "/emoji/glass/symbol-glass/gemini.png",
  "/emoji/glass/symbol-glass/cancer.png",
  "/emoji/glass/symbol-glass/leo.png",
  "/emoji/glass/symbol-glass/virgo.png",
  "/emoji/glass/symbol-glass/libra.png",
  "/emoji/glass/symbol-glass/scorpio.png",
  "/emoji/glass/symbol-glass/sagittarius.png",
];

// --- INTERFACES ---
interface FloatingIcon {
  id: number;
  src: string;
  left: number;
  size: number;
  duration: number;
  delay: number;
  dir: number;
}

interface SlideProps {
  address: string;
}

export default function Slide3({ address }: SlideProps) {
  // State Management
  const [loading, setLoading] = useState(true);
  const [buckets, setBuckets] = useState<number[]>(new Array(12).fill(0));
  const [maxIndex, setMaxIndex] = useState(0);
  const [animateBars, setAnimateBars] = useState(false);
  const [backgroundIcons, setBackgroundIcons] = useState<FloatingIcon[]>([]);

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // --- EFFECT: Initialize Background Animation (Client Side) ---
  useEffect(() => {
    const icons = Array.from({ length: 15 }).map((_, index) => {
      const src = ZODIAC_ICONS[index % ZODIAC_ICONS.length];
      return {
        id: index,
        src,
        left: Math.random() * 95, 
        size: 25 + Math.random() * 35,
        duration: 20 + Math.random() * 25,
        delay: Math.random() * -30, 
        dir: Math.random() > 0.5 ? 1 : -1
      };
    });
    setBackgroundIcons(icons);
  }, []);

  // --- EFFECT: Fetch Transaction History ---
  useEffect(() => {
    if (!address) return;

    const fetchHistory = async () => {
      setLoading(true);
      
      try {
        const response = await fetch(
          `${EXPLORER_API}?module=account&action=txlist&address=${address}&startblock=0&endblock=99999999&sort=asc`
        );
        const data = await response.json();

        if (data.status === "1" && Array.isArray(data.result)) {
          const newBuckets = new Array(12).fill(0);
          
          data.result.forEach((tx: any) => {
            if (!tx.timeStamp) return;
            // EVM timestamps are in seconds, JS needs milliseconds
            const ts = parseInt(tx.timeStamp);
            if (isNaN(ts)) return;
            const date = new Date(ts * 1000);
            
            // Filter for 2025 if needed, or just map all history to months
            // Currently maps all history to months (Seasonal Rhythm)
            const month = date.getMonth(); 
            if (month >= 0 && month < 12) newBuckets[month]++;
          });

          setBuckets(newBuckets);
          const maxVal = Math.max(...newBuckets);
          // Default to current month (0) if no data
          setMaxIndex(maxVal > 0 ? newBuckets.indexOf(maxVal) : 0);
        }
      } catch (err) {
        console.error("Failed to fetch history", err);
      } finally {
        setLoading(false);
        // Trigger bar animation shortly after data load
        setTimeout(() => setAnimateBars(true), 100);
      }
    };

    fetchHistory();
  }, [address]);

  // Chart Calculations
  const maxValue = Math.max(...buckets, 1);
  const totalTxs = buckets.reduce((a, b) => a + b, 0);
  
  // Dynamic Height Calculation
  const getHeight = (val: number) => {
    if (isNaN(val) || val === 0 || loading || !animateBars) return "4px"; 
    // Minimum 10% height for visibility
    return `${Math.max((val / maxValue) * 100, 10)}%`;
  };

  return (
    <div
      className="s3"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        padding: "32px 24px",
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
          --purple-200: #BB86FC; /* Accent / Secondary Text */
          --purple-500: #6200EE; /* Brand / Active State */
          --purple-700: #3700B3; /* Depth / Pressed State */
        }

        .s3 {
          --ease-smooth: cubic-bezier(0.22, 1, 0.36, 1);
        }

        /* =========================================
           2. ANIMATIONS
           ========================================= */
        
        /* Falling Background Icons */
        @keyframes cosmicFall {
          from { transform: translateY(-100px) rotate(0deg); }
          to { transform: translateY(110vh) rotate(var(--rot-end)); }
        }

        /* Content Fade In */
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(15px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .anim-item {
          opacity: 0;
          animation: fadeUp 0.8s var(--ease-smooth) forwards;
        }

        /* =========================================
           3. CHART STYLES
           ========================================= */
        .bar-wrapper {
          flex: 1;
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          align-items: center;
          gap: 8px;
          height: 100%;
          position: relative;
          z-index: 10;
        }

        .bar {
          width: 100%;
          border-radius: 4px;
          /* Long transition for "growing" effect */
          transition: height 1.5s var(--ease-smooth), background-color 0.3s ease;
          position: relative;
        }

        /* Active Month (Purple 500 + Glow) */
        .bar.active {
          background-color: var(--purple-500);
          box-shadow: 0 0 25px rgba(98, 0, 238, 0.8);
        }

        /* Regular Month (Purple 200 + Transparency) */
        .bar.normal {
          background-color: rgba(187, 134, 252, 0.4); 
          border: 1px solid rgba(187, 134, 252, 0.1);
        }
        
        /* Empty Month (Ghosted Purple 200) */
        .bar.empty {
           background-color: rgba(187, 134, 252, 0.15); 
        }

        /* =========================================
           4. VISUAL EFFECTS
           ========================================= */

        /* Tint icons to Purple/Amethyst */
        .tinted-icon {
            filter: sepia(1) hue-rotate(220deg) saturate(200%) opacity(0.4);
            mix-blend-mode: screen;
        }
        
        /* Mask to fade out icons at top/bottom */
        .bg-fade-mask {
            mask-image: linear-gradient(to bottom, black 40%, transparent 95%);
            -webkit-mask-image: linear-gradient(to bottom, black 40%, transparent 95%);
        }
        
        /* Text Data Transitions */
        .data-fade {
            transition: opacity 0.5s ease;
            opacity: 0;
        }
        .data-visible {
            opacity: 1;
        }
      `}</style>

      {/* --- LAYER 1: ZODIAC BACKGROUND --- */}
      <div 
        className="bg-fade-mask"
        style={{ 
            position: "absolute", 
            inset: 0, 
            zIndex: 0, 
            pointerEvents: "none", 
            overflow: "hidden"
        }}
      >
        {backgroundIcons.map((icon) => (
            <div
                key={icon.id}
                className="tinted-icon"
                style={{
                    position: "absolute",
                    left: `${icon.left}%`,
                    top: -50,
                    width: icon.size,
                    height: icon.size,
                    // @ts-ignore: Custom CSS variable for rotation
                    "--rot-end": `${icon.dir * 360}deg`,
                    animation: `cosmicFall ${icon.duration}s linear infinite`,
                    animationDelay: `${icon.delay}s`,
                }}
            >
                <Image 
                    src={icon.src} 
                    alt="" 
                    fill 
                    sizes="100px"
                    style={{ objectFit: "contain" }}
                    // Handle broken images gracefully
                    onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        if(target.parentElement) target.parentElement.style.display = 'none';
                    }}
                />
            </div>
        ))}
      </div>

      {/* --- LAYER 2: CONTENT --- */}
      <div style={{ position: "relative", zIndex: 10, display: "flex", flexDirection: "column", height: "100%" }}>
          
          {/* HEADER */}
          <div className="anim-item" style={{ marginTop: 10, animationDelay: "0ms" }}>
            <Typography variant="display-2" style={{ color: "var(--white)", fontWeight: 800, lineHeight: 1.1 }}>
              Activity <br />
              <span style={{ color: "var(--purple-500)" }}>Rhythm</span>
            </Typography>
            <Typography variant="body-1" style={{ marginTop: 8, color: "var(--purple-200)" }}>
              Your 2025 frequency.
            </Typography>
          </div>

          {/* STATS AREA (Bottom Text) */}
          <div className="anim-item" style={{ marginTop: "auto", marginBottom: 40, display: "flex", gap: 24, animationDelay: "200ms" }}>
            
            {/* Peak Month Stat */}
            <div style={{ flex: 1 }}>
              <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--purple-500)" }}>
                Peak Month
              </Typography>
              <div style={{ display: "flex", alignItems: "center", gap: 12, height: "32px" }}>
                <Typography 
                    variant="h3" 
                    className={!loading ? "data-visible" : "data-fade"} 
                    style={{ marginTop: 4, fontWeight: 700, color: "var(--white)" }}
                >
                  {months[maxIndex]}
                </Typography>
              </div>
              <div style={{ height: "20px" }}>
                <Typography 
                    variant="body-2-regular" 
                    className={!loading ? "data-visible" : "data-fade"}
                    style={{ color: "var(--purple-200)" }}
                >
                    {`${buckets[maxIndex]} txs`}
                </Typography>
              </div>
            </div>

            {/* Separator Line */}
            <div style={{ width: 1, backgroundColor: "rgba(187, 134, 252, 0.3)" }} />

            {/* Total Txs Stat */}
            <div style={{ flex: 1 }}>
              <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--purple-500)" }}>
                Total Txs
              </Typography>
              <div style={{ display: "flex", alignItems: "center", height: "32px" }}>
                <Typography 
                    variant="h3" 
                    className={!loading ? "data-visible" : "data-fade"}
                    style={{ marginTop: 4, fontWeight: 700, color: "var(--white)" }}
                >
                    {totalTxs}
                </Typography>
              </div>
            </div>
          </div>

          {/* CHART VISUALIZATION */}
          <div style={{ height: "220px", width: "100%", display: "flex", alignItems: "flex-end", gap: 8, marginBottom: 10 }}>
            {buckets.map((val, i) => {
                const isMax = i === maxIndex && val > 0;
                const isEmpty = val === 0;
                const height = getHeight(val); 
                
                return (
                <div key={i} className="bar-wrapper">
                    {/* The Bar Itself */}
                    <div 
                      className={`bar ${isMax ? "active" : isEmpty ? "empty" : "normal"}`}
                      style={{
                          height: height,
                          transitionDelay: `${i * 40}ms`
                      }}
                    />
                    
                    {/* Month Label */}
                    <Typography 
                      variant="caption-2-bold" 
                      className="anim-item"
                      style={{ 
                          fontSize: 11,
                          animationDelay: `${50 + (i * 30)}ms`,
                          opacity: isEmpty ? 0.6 : 1, 
                          color: isMax ? "var(--white)" : "var(--purple-200)"
                      }}
                    >
                      {months[i].charAt(0)}
                    </Typography>
                </div>
                );
            })}
          </div>
      </div>
    </div>
  );
}