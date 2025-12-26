"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { Typography } from "@inkonchain/ink-kit";

// --- CONFIGURATION ---
const EXPLORER_API = "https://explorer.inkonchain.com/api";
const DAILY_GM_CONTRACT = "0x9F500d075118272B3564ac6Ef2c70a9067Fd2d3F";
const FIRE_ICON = "/emoji/classic/activity/fire.png";

// --- HELPER: COUNT UP ANIMATION ---
function CountUpAnimation({ end, duration = 1500 }: { end: number; duration?: number }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let startTime: number | null = null;
    let animationFrameId: number;

    const animate = (timestamp: number) => {
      if (!startTime) startTime = timestamp;
      const progress = timestamp - startTime;
      const percentage = Math.min(progress / duration, 1);
      // Ease Out Quart for smooth landing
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
export default function Slide6({ address }: { address: string }) {
  // State Initialization
  const [stats, setStats] = useState({
    longestStreak: 0,
    currentStreak: 0,
    totalGms: 0,
    badge: "", 
    badgeColor: "#BB86FC" 
  });

  const [hasData, setHasData] = useState(false);

  // --- LOGIC: FETCH & CALCULATE STREAKS ---
  useEffect(() => {
    if (!address) return;

    const analyzeStreaks = async () => {
      try {
        const response = await fetch(
          `${EXPLORER_API}?module=account&action=txlist&address=${address}&startblock=0&endblock=99999999&sort=asc`
        );
        const data = await response.json();

        if (data.status === "1" && Array.isArray(data.result)) {
          // Filter for successful transactions to the GM Contract
          const gmTxs = data.result.filter((tx: any) => 
            tx.to && tx.to.toLowerCase() === DAILY_GM_CONTRACT.toLowerCase() &&
            tx.isError === "0"
          );

          if (gmTxs.length === 0) {
            setStats(s => ({ ...s, badge: "No GM yet 🌑", badgeColor: "#BB86FC" }));
            setHasData(true);
            return;
          }

          // Streak Logic Constants
          const ONE_DAY = 86400; 
          const MAX_GAP = ONE_DAY * 2; // 48 hours allowance to keep streak alive

          let maxStreak = 0;
          let currentRun = 1; 
          let prevTs = parseInt(gmTxs[0].timeStamp);

          // Iterate through history to find streaks
          for (let i = 1; i < gmTxs.length; i++) {
            const currentTs = parseInt(gmTxs[i].timeStamp);
            const diff = currentTs - prevTs;

            if (diff <= MAX_GAP) {
              currentRun++;
            } else {
              maxStreak = Math.max(maxStreak, currentRun);
              currentRun = 1;
            }
            prevTs = currentTs;
          }
          
          // Final check for the last run
          maxStreak = Math.max(maxStreak, currentRun);

          // Badge Assignment based on consistency
          let badgeLabel = "Casual 👋";
          let badgeCol = "#BB86FC"; // Purple 200 (Default)
          
          if (maxStreak >= 30) { badgeLabel = "Contract King 👑"; badgeCol = "#6200EE"; } // Purple 500
          else if (maxStreak >= 10) { badgeLabel = "Reliable 🛡️"; badgeCol = "#6200EE"; } // Purple 500
          else if (maxStreak >= 3) { badgeLabel = "Warming Up 🔥"; badgeCol = "#BB86FC"; } // Purple 200

          setStats({
            longestStreak: maxStreak,
            currentStreak: currentRun,
            totalGms: gmTxs.length,
            badge: badgeLabel,
            badgeColor: badgeCol
          });
          setHasData(true);
        }
      } catch (err) {
        console.error("Streak calculation error", err);
      }
    };

    analyzeStreaks();
  }, [address]);

  return (
    <div
      className="s6"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "grid",
        placeItems: "center",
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

        .s6 {
          --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
        }

        /* =========================================
           2. BACKGROUND ANIMATIONS
           ========================================= */
        
        /* Floating Particles */
        @keyframes floatFire {
            0% { transform: translateY(120vh) scale(0.5) rotate(-10deg); opacity: 0; }
            20% { opacity: 0.6; } 
            80% { opacity: 0.6; }
            100% { transform: translateY(-20vh) scale(1) rotate(10deg); opacity: 0; }
        }

        /* Hero Fire Pulse (Slow Background) */
        @keyframes slowPulse {
            0% { transform: translate(-50%, -45%) scale(1) rotate(-2deg); opacity: 0.2; }
            50% { transform: translate(-50%, -50%) scale(1.1) rotate(2deg); opacity: 0.3; }
            100% { transform: translate(-50%, -45%) scale(1) rotate(-2deg); opacity: 0.2; }
        }

        /* TINT FILTER: Converts Orange Fire to Ink Purple */
        .ink-fire-tint {
            filter: sepia(1) hue-rotate(220deg) saturate(350%) opacity(1);
            mix-blend-mode: screen;
        }

        /* =========================================
           3. UI ANIMATIONS
           ========================================= */
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        
        @keyframes pulseBadge {
          0% { box-shadow: 0 0 0 0 rgba(98, 0, 238, 0.4); } 
          70% { box-shadow: 0 0 0 10px rgba(98, 0, 238, 0); }
          100% { box-shadow: 0 0 0 0 rgba(98, 0, 238, 0); }
        }

        .anim-1 { animation: fadeInUp 0.8s var(--ease-out) forwards; opacity: 0; }
        .anim-2 { animation: fadeInUp 0.8s var(--ease-out) 0.2s forwards; opacity: 0; }
        .anim-3 { animation: fadeInUp 0.8s var(--ease-out) 0.4s forwards; opacity: 0; }
        .badge-enter { animation: fadeInUp 0.5s var(--ease-out) forwards; opacity: 0; }

        /* =========================================
           4. COMPONENTS
           ========================================= */
        
        /* Glassmorphism Card (Strict Guide Compliance) */
        .metric-card {
          /* Background: Purple 700 @ 20% */
          background: rgba(55, 0, 179, 0.2); 
          /* Border: Purple 200 @ 10-30% */
          border: 1px solid rgba(187, 134, 252, 0.3); 
          border-radius: 20px;
          padding: 20px;
          text-align: center;
          width: 100%;
          min-height: 100px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          align-items: center;
          gap: 4px;
          backdrop-filter: blur(10px);
        }
      `}</style>

      {/* --- LAYER 1: BACKGROUND VISUALS --- */}
      <div style={{ position: "absolute", inset: 0, zIndex: 0, pointerEvents: "none", overflow: "hidden" }}>
        
        {/* Hero Fire (Tinted Purple) */}
        <div
            className="ink-fire-tint"
            style={{
                position: "absolute",
                top: "50%",
                left: "50%",
                width: "90%",
                maxWidth: "600px",
                aspectRatio: "1/1",
                zIndex: -2,
                animation: "slowPulse 8s ease-in-out infinite",
            }}
        >
             <Image 
                src={FIRE_ICON} 
                alt="hero fire" 
                fill 
                style={{ objectFit: "contain" }} 
            />
        </div>

        {/* Floating Fire Particles */}
        {[...Array(8)].map((_, i) => (
            <div
                key={i}
                className="ink-fire-tint"
                style={{
                    position: "absolute",
                    left: `${Math.random() * 100}%`,
                    top: "100%",
                    width: `${40 + Math.random() * 60}px`,
                    height: `${40 + Math.random() * 60}px`,
                    zIndex: -1,
                    animation: `floatFire ${8 + Math.random() * 10}s linear infinite`,
                    animationDelay: `${-Math.random() * 10}s`,
                }}
            >
                <Image 
                    src={FIRE_ICON} 
                    alt="fire particle" 
                    width={100} height={100} 
                    style={{ width: "100%", height: "100%", objectFit: "contain" }} 
                />
            </div>
        ))}
      </div>

      {/* --- LAYER 2: FOREGROUND CONTENT --- */}
      <div style={{ zIndex: 2, width: "100%", padding: "24px", display: "flex", flexDirection: "column", height: "100%", justifyContent: "space-between" }}>
        
        {/* Header */}
        <div className="anim-1" style={{ marginTop: "40px", textAlign: "center" }}>
          <Typography variant="display-2" style={{ fontWeight: 800, color: "var(--white)" }}>
            Smart <span style={{ color: "var(--purple-500)" }}>GM</span>
          </Typography>
          <Typography variant="body-1" style={{ color: "var(--purple-200)", marginTop: 8 }}>
            Wait 24h. Don't wait 48h.
          </Typography>
        </div>

        {/* Main Metric: Longest Streak */}
        <div className="anim-2" style={{ textAlign: "center", margin: "auto 0" }}>
          <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "2px", color: "var(--purple-200)" }}>
            Longest Streak
          </Typography>
          
          {/* Large Counter with Glow */}
          <div style={{ 
            fontSize: "clamp(4rem, 15cqi, 8rem)", /* Responsive Typography */
            fontWeight: 900, 
            lineHeight: 1, 
            marginTop: "10px", 
            color: "var(--white)", 
            textShadow: "0 0 50px var(--purple-500)" 
          }}>
            <CountUpAnimation end={stats.longestStreak} duration={2000} />
          </div>
          
          <Typography variant="h3" style={{ color: "var(--white)", opacity: 0.9 }}>
            Perfect Cycles
          </Typography>
        </div>

        {/* Footer Stats & Badge */}
        <div className="anim-3" style={{ marginBottom: "20px", display: "flex", flexDirection: "column", gap: "24px" }}>
          
          {/* Dynamic Badge */}
          <div style={{ height: "48px", display: "flex", justifyContent: "center" }}>
            {hasData && (
                <div 
                    className="badge-enter"
                    style={{ 
                    background: stats.badgeColor, 
                    color: "#fff", 
                    padding: "12px 24px", 
                    borderRadius: "99px", 
                    fontWeight: "bold",
                    animation: "pulseBadge 2s infinite",
                    boxShadow: "0 0 20px rgba(98, 0, 238, 0.3)"
                    }}
                >
                    {stats.badge}
                </div>
            )}
          </div>

          {/* Secondary Metrics Grid */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            
            {/* Total GMs Card */}
            <div className="metric-card">
              <Typography variant="h3" style={{ fontWeight: 700, color: "var(--white)" }}>
                <CountUpAnimation end={stats.totalGms} />
              </Typography>
              <Typography variant="caption-2-bold" style={{ color: "var(--purple-200)" }}>
                VALID GMs
              </Typography>
            </div>
            
            {/* Current Run Card */}
            <div className="metric-card">
              <Typography variant="h3" style={{ fontWeight: 700, color: "var(--white)" }}>
                <CountUpAnimation end={stats.currentStreak} />
              </Typography>
              <Typography variant="caption-2-bold" style={{ color: "var(--purple-200)" }}>
                CURRENT RUN
              </Typography>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
}