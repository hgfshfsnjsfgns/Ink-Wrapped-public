"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { Typography } from "@inkonchain/ink-kit";

// --- CONFIGURATION ---
const EXPLORER_API = "https://explorer.inkonchain.com/api";

interface TokenDef {
  symbol: string;
  decimals: number;
  logo?: string;
}

// Hardcoded map for high-quality logos of major tokens on Ink
const TOKEN_MAP: Record<string, TokenDef> = {
  // Stablecoins
  "0x2d270e6886d130d724215a266106e6832161eaed": { symbol: "USDC", decimals: 6, logo: "/logo/usdc.png" },
  "0xf1815bd50389c46847f0bda824ec8da914045d14": { symbol: "USDC.e", decimals: 6, logo: "/logo/usdc.png" },
  "0x0200c29006150606b650577bbe7b6248f58470c1": { symbol: "USDT", decimals: 6, logo: "/logo/usdt0.png" },
  "0x1217bfe6c773eec6cc4a38b5dc45b92292b6e189": { symbol: "OUSDT", decimals: 6, logo: "/logo/ousdt.jpg" },
  "0xe343167631d89b6ffc58b88d6b7fb0228795491d": { symbol: "USDG", decimals: 18, logo: "/logo/usdg.png" },
  "0x80eede496655fb9047dd39d9f418d5483ed600df": { symbol: "frxUSD", decimals: 18, logo: "/logo/frxUSD.png" },
  "0xfc421ad3c883bf9e7c4f42de845c4e4405799e73": { symbol: "GHO", decimals: 18, logo: "/logo/gho.png" },
  
  // Majors
  "0x4200000000000000000000000000000000000006": { symbol: "WETH", decimals: 18, logo: "/logo/weth.png" },
  "0xa3d68b74bf0528fdd07263c60d6488749044914b": { symbol: "weETH", decimals: 18, logo: "/logo/weETH.png" },
  
  // BTC Variants
  "0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98": { symbol: "kBTC", decimals: 8, logo: "/logo/kBTC.png" },
  "0xae4efbc7736f963982aacb17efa37fcbab924cb3": { symbol: "SolvBTC", decimals: 18, logo: "/logo/solvBTC.png" },
  "0xc99f5c922dae05b6e2ff83463ce705ef7c91f077": { symbol: "xSolvBTC", decimals: 18, logo: "/logo/xSolvBTC.png" },
  "0xd3c8da379d71a33bfee8875f87ac2748beb1d58d": { symbol: "uniBTC", decimals: 8, logo: "/logo/uniBTC.png" },
  "0xa161132371c94299d215915d4cbc3b629e2059be": { symbol: "brBTC", decimals: 8, logo: "/logo/brBTC.png" },

  // Community & Memes
  "0x0606fc632ee812ba970af72f8489baaa443c4b98": { symbol: "ANITA", decimals: 18, logo: "/logo/anita.png" },
  "0x0c5e2d1c98cd265c751e02f8f3293bc5764f9111": { symbol: "SHROOMY", decimals: 18, logo: "/logo/shroomy.jpg" },
  "0xd642b49d10cc6e1bc1c6945725667c35e0875f22": { symbol: "PURPLE", decimals: 18, logo: "/logo/purple.png" },
  "0x20c69c12abf2b6f8d8ca33604dd25c700c7e70a5": { symbol: "CAT", decimals: 18, logo: "/logo/cat.png" },
  "0x2a1bce657f919ac3f9ab50b2584cfc77563a02ec": { symbol: "AK47", decimals: 18, logo: "/logo/ak47.webp" },
  "0x3d63825b0d8669307366e6c8202f656b9e91d368": { symbol: "WGC", decimals: 18, logo: "/logo/wgc.png" },
  "0x17906b1cd88aa8efaefc5e82891b52a22219bd45": { symbol: "SUPR", decimals: 18, logo: "/logo/seed.png" },

  // Others
  "0x71052bae71c25c78e37fd12e5ff1101a71d9018f": { symbol: "LINK", decimals: 18, logo: "/logo/link.png" },
  "0x64445f0aecc51e94ad52d8ac56b7190e764e561": { symbol: "WFRAX", decimals: 18, logo: "/logo/wfrax.png" },
  "0xf50258d3c1dd88946c567920b986a12e65b50dac": { symbol: "XAUT", decimals: 18, logo: "/logo/xaut.png" },
  "0x53ad50d3b6fcacb8965d3a49cb722917c7dae1f3": { symbol: "ACRED", decimals: 6, logo: "/logo/ACRED.png" },
};

// --- COMPONENT: ANIMATED COUNTER ---
function CountUpAnimation({ end, duration = 1500 }: { end: number; duration?: number }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let startTime: number | null = null;
    let animationFrameId: number;

    const animate = (timestamp: number) => {
      if (!startTime) startTime = timestamp;
      const progress = timestamp - startTime;
      const percentage = Math.min(progress / duration, 1);
      // Ease Out Quart
      const easeOut = 1 - Math.pow(1 - percentage, 4);
      
      setCount(Math.floor(easeOut * end));

      if (progress < duration) {
        animationFrameId = requestAnimationFrame(animate);
      } else {
        setCount(end);
      }
    };

    if (end > 0) {
      animationFrameId = requestAnimationFrame(animate);
    }

    return () => cancelAnimationFrame(animationFrameId);
  }, [end, duration]);

  return <>{count}</>;
}

// --- MAIN COMPONENT ---
export default function Slide11({ address }: { address: string }) {
  const [stats, setStats] = useState({
    uniqueCount: 0,
    topToken: { symbol: "", logo: "" },
    topTokenCount: 0,
    chips: [] as { symbol: string; logo: string }[]
  });

  const [hasData, setHasData] = useState(false);

  // --- LOGIC: FETCH & PROCESS TOKENS ---
  useEffect(() => {
    if (!address) return;

    const fetchTokens = async () => {
      try {
        // Fetch all ERC20 token transfers
        const response = await fetch(
          `${EXPLORER_API}?module=account&action=tokentx&address=${address}&startblock=0&endblock=99999999&sort=asc`
        );
        const data = await response.json();

        if (data.status === "1" && Array.isArray(data.result)) {
          const counts: Record<string, number> = {};
          const uniqueSet = new Set<string>();

          // Count interactions per token contract
          data.result.forEach((tx: any) => {
            const contract = tx.contractAddress.toLowerCase();
            uniqueSet.add(contract);
            counts[contract] = (counts[contract] || 0) + 1;
          });

          // Determine Top Token (Most Traded)
          let topContract = "";
          let topCount = 0;
          Object.entries(counts).forEach(([addr, cnt]) => {
            if (cnt > topCount) {
              topCount = cnt;
              topContract = addr;
            }
          });

          // Retrieve Token Data (Fallback to TX data if not in Map)
          const topTokenData = TOKEN_MAP[topContract] || { symbol: "UNK", logo: "" };
          if (topTokenData.symbol === "UNK" && topContract) {
            const sampleTx = data.result.find((t: any) => t.contractAddress.toLowerCase() === topContract);
            if (sampleTx) topTokenData.symbol = sampleTx.tokenSymbol;
          }

          // Create "Chips" List (Only those with logos in our map)
          const chipsList = Array.from(uniqueSet)
            .map(addr => {
               const def = TOKEN_MAP[addr];
               if (def && def.logo) return { symbol: def.symbol, logo: def.logo };
               return null;
            })
            .filter((token): token is { symbol: string; logo: string } => token !== null)
            .slice(0, 8); // Max 8 floating chips

          setStats({
            uniqueCount: uniqueSet.size,
            topToken: { symbol: topTokenData.symbol, logo: topTokenData.logo || "" },
            topTokenCount: topCount,
            chips: chipsList
          });
          setHasData(true);
        }
      } catch (err) {
        console.error("Token error", err);
      }
    };

    fetchTokens();
  }, [address]);

  return (
    <div
      className="s11"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        isolation: "isolate",
        containerType: "inline-size",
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

        .s11 {
          /* Animation Easings */
          --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
          --ease-out-smooth: cubic-bezier(0.33, 1, 0.68, 1);
        }

        /* =========================================
           2. ANIMATIONS
           ========================================= */
        
        /* Chip Entry Pop */
        @keyframes popEnter {
          0% { transform: scale(0) translateY(50px) rotateX(45deg); opacity: 0; }
          70% { transform: scale(1.1) translateY(-10px) rotateX(-10deg); opacity: 0.8; }
          100% { transform: scale(1) translateY(0) rotateX(0); opacity: 1; }
        }

        /* 3D Floating Tilt Effect */
        @keyframes floatTilt {
            0%, 100% { transform: translateY(0) rotateX(0) rotateY(0); }
            25% { transform: translateY(-15px) rotateX(5deg) rotateY(5deg); }
            50% { transform: translateY(0) rotateX(0) rotateY(0); }
            75% { transform: translateY(15px) rotateX(-5deg) rotateY(-5deg); }
        }
        
        /* Logo Pulse Glow */
        @keyframes pulseGlow {
            0%, 100% { filter: drop-shadow(0 0 10px rgba(98, 0, 238, 0.4)); }
            50% { filter: drop-shadow(0 0 25px rgba(98, 0, 238, 0.7)); }
        }

        /* =========================================
           3. BACKGROUND CHIPS
           ========================================= */
        
        .chip-wrapper {
            position: absolute;
            animation: popEnter 1.2s var(--ease-spring) backwards;
            perspective: 1000px;
            z-index: 0; /* Keep behind content */
        }

        /* Glassmorphism Chip */
        .chip-inner-float {
            /* Purple 700 @ 25% */
            background: rgba(55, 0, 179, 0.25);
            /* Purple 200 Border */
            border: 1px solid rgba(187, 134, 252, 0.2);
            padding: 8px 16px;
            border-radius: 99px;
            display: flex;
            align-items: center;
            gap: 8px;
            font-weight: 700;
            font-size: 14px;
            backdrop-filter: blur(12px);
            box-shadow: 0 10px 30px -5px rgba(0,0,0,0.5);
            color: var(--purple-200);
            animation: floatTilt 8s ease-in-out infinite;
            transform-style: preserve-3d;
        }

        /* Responsive Chip Positioning (Pushed to edges) */
        .pos-0 { top: 12%; left: 3%; }
        .pos-1 { top: 15%; right: 3%; }
        .pos-2 { bottom: 12%; left: 3%; }
        .pos-3 { bottom: 15%; right: 3%; }
        .pos-4 { top: 40%; left: -2%; }
        .pos-5 { top: 45%; right: -2%; }
        .pos-6 { top: 5%; left: 30%; }
        .pos-7 { bottom: 5%; right: 30%; }

        /* =========================================
           4. FOREGROUND CONTENT
           ========================================= */

        /* Animations for Card Content */
        .fade-content-visible {
            opacity: 1;
            transform: translateY(0);
            transition: opacity 0.8s ease-out, transform 0.8s var(--ease-out-smooth);
        }
        
        .fade-content-hidden {
            opacity: 0;
            transform: translateY(10px);
        }

        /* Main Stat Card (Glassmorphism) */
        .stat-block {
          background: rgba(55, 0, 179, 0.2); /* Purple 700 Depth */
          border: 1px solid rgba(187, 134, 252, 0.3); /* Purple 200 Border */
          padding: 24px;
          border-radius: 24px;
          text-align: center;
          width: 100%;
          max-width: 300px;
          
          /* Fixed height to prevent layout shift */
          min-height: 140px; 
          
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 12px;
          
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
        }

        .logo-glow-pulse {
          animation: pulseGlow 3s ease-in-out infinite;
        }
      `}</style>

      {/* --- LAYER 1: FLOATING CHIPS --- */}
      {hasData && stats.chips.map((token, i) => (
        <div 
            key={i} 
            className={`chip-wrapper pos-${i % 8}`}
            style={{ animationDelay: `${i * 0.15}s` }}
        >
            <div 
                className="chip-inner-float"
                style={{ animationDelay: `${i * 0.5}s`, animationDuration: `${6 + i}s` }}
            >
                <Image 
                    src={token.logo} 
                    alt={token.symbol} 
                    width={24} 
                    height={24} 
                    style={{ borderRadius: "50%" }}
                />
                <span>{token.symbol}</span>
            </div>
        </div>
      ))}

      {/* --- LAYER 2: MAIN CONTENT --- */}
      <div style={{ zIndex: 10, width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: "40px" }}>
        
        {/* HEADER */}
        <div style={{ textAlign: "center" }}>
          <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "2px", color: "var(--purple-200)" }}>
            The Vault
          </Typography>
          <Typography variant="display-2" style={{ fontWeight: 800, color: "var(--white)" }}>
            Token Hunter
          </Typography>
        </div>

        {/* MAIN METRIC: UNIQUE ASSETS */}
        <div style={{ textAlign: "center", minHeight: "80px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
           <Typography variant="body-1" style={{ opacity: 0.6, color: "var(--purple-200)", marginBottom: "8px" }}>
             Unique Assets Collected
           </Typography>
           
           <Typography variant="display-1" style={{ fontWeight: 900, lineHeight: 1.1, color: "var(--white)" }}>
             <CountUpAnimation end={stats.uniqueCount} />
           </Typography>
        </div>

        {/* TOP TOKEN CARD */}
        <div className="stat-block">
             <div className={hasData && stats.uniqueCount > 0 ? "fade-content-visible" : "fade-content-hidden"} style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center" }}>
                <Typography variant="caption-2-bold" style={{ opacity: 0.7, textTransform: "uppercase", color: "var(--white)", marginBottom: "12px" }}>
                  Most Traded Asset
                </Typography>
                
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  {stats.topToken.logo && (
                    <div className="logo-glow-pulse">
                      <Image 
                        src={stats.topToken.logo} 
                        alt={stats.topToken.symbol} 
                        width={56} 
                        height={56} 
                        style={{ borderRadius: "50%" }}
                      />
                    </div>
                  )}
                  <div style={{ textAlign: "left" }}>
                    <Typography variant="h2" style={{ fontWeight: 800, lineHeight: 1, color: "var(--white)" }}>
                      {stats.topToken.symbol}
                    </Typography>
                    <Typography variant="body-2-bold" style={{ color: "var(--purple-200)" }}>
                      {stats.topTokenCount} interactions
                    </Typography>
                  </div>
                </div>
             </div>
        </div>

      </div>
    </div>
  );
}