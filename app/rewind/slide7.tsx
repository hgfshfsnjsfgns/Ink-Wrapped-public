"use client";

import React, { useEffect, useState } from "react";
import { Typography } from "@inkonchain/ink-kit";

// --- CONFIGURATION ---
const EXPLORER_API = "https://explorer.inkonchain.com/api";

// --- COMPONENT: ANIMATED COUNTER ---
// Smoothly interpolates numbers for a premium feel
function CountUpAnimation({ end, duration = 2000 }: { end: number; duration?: number }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let startTime: number | null = null;
    let animationFrameId: number;

    const animate = (timestamp: number) => {
      if (!startTime) startTime = timestamp;
      const progress = timestamp - startTime;
      const percentage = Math.min(progress / duration, 1);
      // Ease Out Quart for smooth deceleration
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
export default function Slide8({ address }: { address: string }) {
  // State Initialization
  const [loading, setLoading] = useState(true);
  
  const [stats, setStats] = useState({
    uniqueContracts: 0,
    newIn2025: 0,
    repeatRate: 0,
    explorerType: "Scouting..."
  });

  // State for Matrix Rain visuals
  const [raindrops, setRaindrops] = useState<number[]>([]);

  // Initialize Raindrops on Mount
  useEffect(() => {
    setRaindrops(Array.from({ length: 20 }).map(() => Math.random() * 100));
  }, []);

  // --- LOGIC: ANALYZE CONTRACTS ---
  useEffect(() => {
    if (!address) return;

    const analyzeContracts = async () => {
      try {
        const response = await fetch(
          `${EXPLORER_API}?module=account&action=txlist&address=${address}&startblock=0&endblock=99999999&sort=asc`
        );
        const data = await response.json();

        if (data.status === "1" && Array.isArray(data.result)) {
          const txs = data.result;
          const firstSeenMap: Record<string, number> = {};
          const uniqueSet = new Set<string>();
          let totalInteractions = 0;

          txs.forEach((tx: any) => {
            // Filter out failed txs or contract creations (where to is null)
            if (!tx.to || tx.isError === "1") return;
            
            const to = tx.to.toLowerCase();
            const year = new Date(parseInt(tx.timeStamp) * 1000).getFullYear();

            // Track when we first saw this contract
            if (!firstSeenMap[to]) {
              firstSeenMap[to] = year;
            }
            uniqueSet.add(to);
            totalInteractions++;
          });

          const uniqueCount = uniqueSet.size;
          
          // Calculate how many were discovered specifically in 2025
          let new2025 = 0;
          uniqueSet.forEach((addr) => {
            if (firstSeenMap[addr] === 2025) new2025++;
          });

          // Calculate "Loyalty" (Repeat interactions with the same contracts)
          const repeat = totalInteractions > 0 
            ? ((totalInteractions - uniqueCount) / totalInteractions) * 100 
            : 0;

          // Assign Persona based on data
          let type = "Curious Tourist 🌍";
          if (uniqueCount > 50) type = "DeFi Degen 🧪";
          if (repeat > 90) type = "Loyal Farmer 🚜";
          if (uniqueCount < 5) type = "Casual Visitor 🧢";

          setStats({
            uniqueContracts: uniqueCount,
            newIn2025: new2025,
            repeatRate: Math.round(repeat),
            explorerType: type
          });
        }
      } catch (err) {
        console.error("Contract analysis error", err);
      } finally {
        setLoading(false);
      }
    };

    analyzeContracts();
  }, [address]);

  return (
    <div
      className="s8"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "40px 24px",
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

        .s8 {
          --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
        }

        /* =========================================
           2. ANIMATIONS
           ========================================= */
        
        /* Matrix Rain Fall */
        @keyframes rainFall {
          0% { transform: translateY(-100%); opacity: 0; }
          10% { opacity: 0.5; }
          90% { opacity: 0.5; }
          100% { transform: translateY(100vh); opacity: 0; }
        }

        /* The Rain Drop (Gradient Line) */
        .matrix-column {
          position: absolute;
          top: 0;
          width: 1px;
          height: 150px;
          /* Purple 500 Gradient */
          background: linear-gradient(to bottom, transparent, var(--purple-500));
          opacity: 0.3;
          animation: rainFall 4s linear infinite;
        }

        /* Content Fade In */
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .anim-1 { animation: fadeInUp 0.8s var(--ease-out) forwards; opacity: 0; }
        .anim-2 { animation: fadeInUp 0.8s var(--ease-out) 0.2s forwards; opacity: 0; }
        .anim-3 { animation: fadeInUp 0.8s var(--ease-out) 0.4s forwards; opacity: 0; }
        
        /* =========================================
           3. COMPONENT STYLES
           ========================================= */

        /* Stats Row Card (Glassmorphism) */
        .stat-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          /* Background: Purple 700 @ 20% */
          background: rgba(55, 0, 179, 0.2); 
          /* Border: Purple 200 @ 30% */
          border: 1px solid rgba(187, 134, 252, 0.3); 
          padding: 16px 20px;
          border-radius: 16px;
          margin-bottom: 12px;
          backdrop-filter: blur(5px);
        }

        /* Explorer Persona Badge */
        .explorer-badge {
            background: var(--purple-500); /* Primary Brand */
            padding: 10px 24px;
            border-radius: 50px;
            /* Glow Shadow */
            box-shadow: 0 0 20px rgba(98, 0, 238, 0.4);
            display: inline-block;
        }
      `}</style>

      {/* --- LAYER 1: MATRIX RAIN BACKGROUND --- */}
      <div style={{ position: "absolute", inset: 0, zIndex: 0, pointerEvents: "none" }}>
        {raindrops.map((left, i) => (
          <div 
            key={i} 
            className="matrix-column"
            style={{
              left: `${left}%`,
              animationDuration: `${2 + Math.random() * 3}s`,
              animationDelay: `${Math.random() * -5}s`,
              height: `${50 + Math.random() * 150}px`
            }}
          />
        ))}
      </div>

      {/* --- LAYER 2: CONTENT --- */}
      <div style={{ width: "100%", zIndex: 2, display: "flex", flexDirection: "column", alignItems: "center", flex: 1, justifyContent: "center" }}>
        
        {/* HEADER */}
        <div className="anim-1" style={{ marginBottom: "40px", textAlign: "center" }}>
          <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", color: "var(--purple-200)", letterSpacing: "2px" }}>
            Discovery Mode
          </Typography>
          
          <Typography variant="display-2" style={{ fontWeight: 800, marginTop: "8px", color: "var(--white)" }}>
            <CountUpAnimation end={stats.uniqueContracts} />
          </Typography>
          
          <Typography variant="h3" style={{ color: "rgba(255,255,255,0.7)", marginTop: 4 }}>
            Unique Contracts
          </Typography>
        </div>

        {/* DETAILS LIST */}
        <div className="anim-2" style={{ width: "100%", maxWidth: "400px" }}>
          
          {/* Row 1: New in 2025 */}
          <div className="stat-row">
            <Typography variant="body-2-bold" style={{ color: "var(--white)" }}>
              New in 2025 🆕
            </Typography>
            <Typography variant="h3" style={{ fontWeight: 700, color: "var(--purple-200)" }}>
              <CountUpAnimation end={stats.newIn2025} />
            </Typography>
          </div>

          {/* Row 2: Repeat Rate */}
          <div className="stat-row">
            <Typography variant="body-2-bold" style={{ color: "var(--white)" }}>
              Repeat Rate 🔁
            </Typography>
            <div style={{ textAlign: "right" }}>
              <Typography variant="h3" style={{ fontWeight: 700, color: "var(--purple-200)" }}>
                <CountUpAnimation end={stats.repeatRate} />%
              </Typography>
            </div>
          </div>

        </div>

        {/* FOOTER BADGE */}
        <div className="anim-3" style={{ marginTop: "40px" }}>
          <div className="explorer-badge">
            <Typography variant="body-2-bold" style={{ color: "var(--white)" }}>
              {loading ? "Calculating Profile..." : stats.explorerType}
            </Typography>
          </div>
        </div>

      </div>
    </div>
  );
}