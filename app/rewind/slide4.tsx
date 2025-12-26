"use client";

import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { Typography } from "@inkonchain/ink-kit";

const EXPLORER_API = "https://explorer.inkonchain.com/api";

// --- COMPONENT: COUNT UP ANIMATION ---
// Smoothly interpolates numbers from 0 to target value
const CountUp = ({ end, decimals = 0, suffix = "" }: { end: number, decimals?: number, suffix?: string }) => {
  const [value, setValue] = useState(0);

  useEffect(() => {
    let start = 0;
    const duration = 2000;
    const startTime = performance.now();

    const animate = (currentTime: number) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // Ease Out Expo function for premium feel
      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      
      const currentVal = start + (end - start) * ease;
      setValue(currentVal);

      if (progress < 1) {
        requestAnimationFrame(animate);
      }
    };

    requestAnimationFrame(animate);
  }, [end]);

  return (
    <span>
      {new Intl.NumberFormat("en-US", { 
        minimumFractionDigits: decimals, 
        maximumFractionDigits: decimals 
      }).format(value)}
      {suffix}
    </span>
  );
};

// --- MAIN COMPONENT ---
export default function Slide5({ address }: { address: string }) {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    day: 0,
    month: "...",
    year: "...",
    txCount: 0,
    volume: 0,
  });

  useEffect(() => {
    if (!address) return;

    const findPeakDay = async () => {
      try {
        const response = await fetch(
          `${EXPLORER_API}?module=account&action=txlist&address=${address}&startblock=0&endblock=99999999&sort=asc`
        );
        const data = await response.json();

        if (data.status === "1" && Array.isArray(data.result)) {
          // Dictionary to aggregate stats per day
          const days: Record<string, { count: number; value: bigint; ts: number }> = {};

          data.result.forEach((tx: any) => {
            if (!tx.timeStamp) return;
            const dateObj = new Date(parseInt(tx.timeStamp) * 1000);
            // Key format: YYYY-MM-DD
            const dateKey = `${dateObj.getFullYear()}-${dateObj.getMonth()}-${dateObj.getDate()}`;
            
            if (!days[dateKey]) {
              days[dateKey] = { count: 0, value: BigInt(0), ts: parseInt(tx.timeStamp) * 1000 };
            }
            
            days[dateKey].count += 1;
            // Accumulate value (BigInt to avoid precision loss)
            days[dateKey].value += BigInt(tx.value || 0);
          });

          // Find the day with the maximum transaction count
          let maxKey = "";
          let maxVal = -1;

          Object.entries(days).forEach(([key, d]) => {
            if (d.count > maxVal) {
              maxVal = d.count;
              maxKey = key;
            }
          });

          if (maxKey) {
            const best = days[maxKey];
            const dObj = new Date(best.ts);
            // Convert Wei to Ether for display
            const volEth = parseFloat(ethers.formatEther(best.value));

            setStats({
              day: dObj.getDate(),
              month: dObj.toLocaleDateString("en-US", { month: "short" }).toUpperCase(),
              year: dObj.getFullYear().toString(),
              txCount: best.count,
              volume: volEth
            });
          }
        }
      } catch (err) {
        console.error("Peak day error", err);
      } finally {
        setLoading(false);
      }
    };

    findPeakDay();
  }, [address]);

  return (
    <div
      className="s5"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        padding: "32px 24px",
        isolation: "isolate",
        containerType: "inline-size", // Enables container queries for typography
        backgroundColor: "var(--black)",
      }}
    >
      <style>{`
        /* =========================================
           1. CSS VARIABLES (STRICT INK MONOCHROME)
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

        .s5 {
          /* Animation Easing */
          --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
          --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
        }

        /* =========================================
           2. BACKGROUND EFFECTS
           ========================================= */
        
        /* Breathing Spotlight (Purple 500) */
        @keyframes spotlightPulse {
          0% { transform: translate(-50%, -50%) scale(0.8); opacity: 0.2; }
          50% { transform: translate(-50%, -50%) scale(1.2); opacity: 0.4; }
          100% { transform: translate(-50%, -50%) scale(0.8); opacity: 0.2; }
        }
        
        .spotlight {
          position: absolute;
          top: 50%; left: 50%;
          width: 140%; height: 140%;
          /* Radial Gradient using Purple 500 */
          background: radial-gradient(circle, rgba(98, 0, 238, 0.25) 0%, rgba(0,0,0,0) 65%);
          z-index: 0;
          animation: spotlightPulse 8s ease-in-out infinite;
          pointer-events: none;
        }

        /* Floating Particles (Purple 200) */
        @keyframes floatParticle {
            0% { transform: translateY(0px) scale(1); opacity: 0; }
            20% { opacity: 0.6; }
            80% { opacity: 0.6; }
            100% { transform: translateY(-120px) scale(0.5); opacity: 0; }
        }
        
        .particle {
            position: absolute;
            background: var(--purple-200); /* Purple 200 for accents */
            border-radius: 50%;
            opacity: 0;
            animation: floatParticle 6s linear infinite;
            filter: blur(1px);
        }

        /* =========================================
           3. ANIMATIONS
           ========================================= */
        @keyframes slideDown {
          from { opacity: 0; transform: translateY(-30px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes popIn {
          0% { opacity: 0; transform: scale(0.5); }
          60% { transform: scale(1.2); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .anim-header { animation: slideDown 0.8s var(--ease-out) forwards; }
        .anim-main { opacity: 0; animation: popIn 0.9s var(--ease-spring) 0.2s forwards; }
        .anim-card-1 { opacity: 0; animation: fadeInUp 0.6s var(--ease-out) 0.5s forwards; }
        .anim-card-2 { opacity: 0; animation: fadeInUp 0.6s var(--ease-out) 0.6s forwards; }

        /* =========================================
           4. RESPONSIVE TYPOGRAPHY & COMPONENTS
           ========================================= */
        
        /* Clamp calculation: min, preferred (container query), max */
        .responsive-title-top {
            font-size: clamp(1.5rem, 10cqi, 3rem) !important;
            line-height: 1.1;
        }
        .responsive-title-main {
            font-size: clamp(2.5rem, 12cqi, 4.5rem) !important; 
            line-height: 1;
        }
        .responsive-big-number {
            font-size: clamp(5rem, 30cqi, 9rem) !important;
            line-height: 0.9;
            font-variant-numeric: tabular-nums; 
        }

        /* Glass Stat Card (Purple 700 Bg / Purple 200 Border) */
        .stat-card {
            border-radius: 16px;
            padding: 16px 8px;
            text-align: center;
            /* Base Purple 700 with transparency (0.2) */
            background: rgba(55, 0, 179, 0.2); 
            /* Base Purple 200 with transparency (0.3) */
            border: 1px solid rgba(187, 134, 252, 0.3); 
            backdrop-filter: blur(10px);
            transition: transform 0.3s ease;
        }
        
        .stat-card:hover {
            transform: translateY(-2px);
            border-color: rgba(187, 134, 252, 0.6);
        }
      `}</style>

      {/* --- LAYER 1: BACKGROUND VISUALS --- */}
      <div className="spotlight" aria-hidden="true" />
      
      {/* Decorative Particles */}
      <div className="particle" style={{ width: 4, height: 4, left: '20%', top: '80%', animationDelay: '0s', animationDuration: '5s' }} />
      <div className="particle" style={{ width: 6, height: 6, left: '80%', top: '60%', animationDelay: '1.5s', animationDuration: '7s' }} />
      <div className="particle" style={{ width: 3, height: 3, left: '50%', top: '90%', animationDelay: '2.5s', animationDuration: '4s' }} />
      <div className="particle" style={{ width: 5, height: 5, left: '10%', top: '40%', animationDelay: '0.5s', animationDuration: '6s' }} />
      <div className="particle" style={{ width: 2, height: 2, left: '90%', top: '20%', animationDelay: '3s', animationDuration: '8s' }} />

      {/* --- LAYER 2: HEADER CONTENT --- */}
      <div className="anim-header" style={{ marginTop: 10, textAlign: "center", zIndex: 2, width: "100%" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          <Typography 
            variant="display-2" 
            className="responsive-title-top"
            style={{ fontWeight: 800, color: "var(--white)" }}
          >
            Peak
          </Typography>
          
          <Typography 
            variant="display-2" 
            className="responsive-title-main"
            style={{ 
              fontWeight: 900, 
              color: "var(--purple-500)", /* Brand Color Highlight */
              width: "100%",      
              maxWidth: "100%",
              overflowWrap: "normal",
              whiteSpace: "nowrap"
            }}
          >
            Performance
          </Typography>
        </div>

        <Typography 
          variant="body-1" 
          style={{ marginTop: 8, color: "var(--purple-200)" /* Secondary Text Color */ }}
        >
          Your most active day.
        </Typography>
      </div>

      {/* --- LAYER 3: MAIN DATA (CENTER) --- */}
      <div 
        className="anim-main"
        style={{ 
          flex: 1, 
          display: "flex", 
          flexDirection: "column", 
          alignItems: "center", 
          justifyContent: "center",
          zIndex: 2,
          marginTop: -10 
        }}
      >
        {/* Month Label */}
        <Typography 
          variant="h2" 
          style={{ 
            textTransform: "uppercase", 
            letterSpacing: "0.1em", 
            fontSize: "1.5rem", 
            color: "var(--purple-200)" 
          }}
        >
          {loading ? "..." : stats.month}
        </Typography>

        {/* Big Date Number */}
        <Typography 
          variant="display-1" 
          className="responsive-big-number"
          style={{ 
            fontWeight: 800,
            color: "var(--white)",
            textShadow: "0 0 40px rgba(98, 0, 238, 0.5)" /* Soft Purple 500 Glow */
          }}
        >
          {loading ? "00" : <CountUp end={stats.day} />}
        </Typography>

        {/* Year Label */}
        <Typography 
          variant="h3" 
          style={{ opacity: 0.5, marginTop: 4, color: "var(--purple-200)" }}
        >
          {loading ? "..." : stats.year}
        </Typography>
      </div>

      {/* --- LAYER 4: FOOTER STATS --- */}
      <div style={{ width: "100%", zIndex: 2, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        
        {/* Stat Card 1: Transactions */}
        <div className="anim-card-1 stat-card">
           <Typography variant="h3" style={{ fontWeight: 700, color: "var(--white)" }}>
             {loading ? "-" : <CountUp end={stats.txCount} />}
           </Typography>
           <Typography 
             variant="caption-2-bold" 
             style={{ 
               color: "var(--purple-200)", 
               textTransform: "uppercase", 
               fontSize: "0.7rem", 
               whiteSpace: "nowrap" 
             }}
           >
             Transactions
           </Typography>
        </div>

        {/* Stat Card 2: Volume */}
        <div className="anim-card-2 stat-card">
           <Typography variant="h3" style={{ fontWeight: 700, color: "var(--white)" }}>
             {loading ? "-" : <CountUp end={stats.volume} decimals={2} />}
           </Typography>
           <Typography 
             variant="caption-2-bold" 
             style={{ 
               color: "var(--purple-200)", 
               textTransform: "uppercase", 
               fontSize: "0.7rem", 
               whiteSpace: "nowrap" 
             }}
           >
             ETH Volume
           </Typography>
        </div>

      </div>
    </div>
  );
}