"use client";

import React, { useEffect, useState } from "react";
import { Typography } from "@inkonchain/ink-kit";

// --- CONFIGURATION ---
const EXPLORER_API = "https://explorer.inkonchain.com/api";

// Known Addresses to force specific categories
const CATEGORY_MAP: Record<string, string> = {
  "0x9f500d075118272b3564ac6ef2c70a9067fd2d3f": "Social", // DailyGM
  "0x4c50254dafd191bba2a6e0517c1742caf1426df5": "Bridge", // Ink Bridge
};

// --- INTERFACES ---
interface CategoryData {
  label: string;
  count: number;
  percent: number;
  color: string;
}

// --- HELPER: HEX TO RGB ---
// Used to generate dynamic shadows with opacity
const hexToRgb = (hex: string) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}` : '255, 255, 255';
}

// --- MAIN COMPONENT ---
export default function Slide10({ address }: { address: string }) {
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<CategoryData[]>([]);
  const [dominant, setDominant] = useState("Analyzing...");

  useEffect(() => {
    if (!address) return;

    const analyzeCategories = async () => {
      setLoading(true);
      try {
        // Simulate a slightly longer network delay to allow the "Sequencing" animation to play
        await new Promise(resolve => setTimeout(resolve, 1500));
        
        const response = await fetch(
          `${EXPLORER_API}?module=account&action=txlist&address=${address}&startblock=0&endblock=99999999&sort=asc`
        );
        const data = await response.json();

        if (data.status === "1" && Array.isArray(data.result)) {
          // Initialize counters
          const stats: Record<string, number> = {
            "DeFi / Apps": 0,
            "Social": 0,
            "Bridge": 0,
            "Transfers": 0,
          };

          let total = 0;

          data.result.forEach((tx: any) => {
            if (tx.isError === "1") return;
            total++;

            const to = tx.to ? tx.to.toLowerCase() : "";
            const hasInput = tx.input && tx.input !== "0x";

            // 1. Check Known Contracts Map
            if (CATEGORY_MAP[to]) {
              stats[CATEGORY_MAP[to]]++;
              return;
            }

            // 2. Heuristics (Fallback logic)
            // If no input data and value > 0, it's likely a simple transfer
            if (!hasInput || (tx.value !== "0" && !hasInput)) {
              stats["Transfers"]++;
            } else {
              // Otherwise assume it's a contract interaction
              stats["DeFi / Apps"]++;
            }
          });

          // Define Colors based on Ink Monochrome Palette
          const colors: Record<string, string> = {
            "DeFi / Apps": "#6200EE", // Purple 500
            "Social": "#BB86FC",      // Purple 200
            "Bridge": "#3700B3",      // Purple 700
            "Transfers": "#FFFFFF"    // White
          };

          // Format and Sort Data
          const formatted: CategoryData[] = Object.entries(stats)
            .map(([label, count]) => ({
              label,
              count,
              percent: total > 0 ? Math.round((count / total) * 100) : 0,
              color: colors[label]
            }))
            .filter(c => c.count > 0)
            .sort((a, b) => b.percent - a.percent);

          setCategories(formatted);

          // Determine "Vibe" / Personality based on top category
          if (formatted.length > 0) {
            const top = formatted[0].label;
            if (top === "Social") setDominant("Community Builder 🤝");
            else if (top === "DeFi / Apps") setDominant("Power User ⚡️");
            else if (top === "Bridge") setDominant("Tourist 🧳");
            else setDominant("Hodler 💎");
          } else {
            setDominant("Ghost 👻");
          }
        }
      } catch (err) {
        console.error("Category error", err);
      } finally {
        setLoading(false);
      }
    };

    analyzeCategories();
  }, [address]);

  return (
    <div
      className="s10"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "grid",
        gridTemplateRows: "auto 1fr",
        padding: "32px 24px",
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

        .s10 {
          /* Elastic bezier allows the bar to overshoot slightly then settle */
          --ease-elastic: cubic-bezier(0.34, 1.56, 0.64, 1);
          --ease-smooth: cubic-bezier(0.4, 0.0, 0.2, 1);
        }

        /* =========================================
           2. ANIMATIONS
           ========================================= */
        
        /* Bar Filling Animation */
        @keyframes slideRight {
          from { width: 0%; }
          to { width: var(--target-width); }
        }

        /* Standard Staggered Fade In */
        @keyframes fadeInStagger {
          from { opacity: 0; transform: translateY(20px) scale(0.95); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        /* Floating DNA Background */
        @keyframes floatDNAEnhanced {
          0%, 100% { transform: translate(-50%, -40%) rotate(-8deg) scale(1); opacity: 0.12; }
          50% { transform: translate(-50%, -45%) rotate(-4deg) scale(1.05); opacity: 0.2; }
        }
        
        /* Loading Scan Effect */
        @keyframes scanBar {
            0% { width: 0%; opacity: 0.5; }
            50% { width: 100%; opacity: 1; }
            100% { width: 0%; opacity: 0.5; left: unset; right: 0; }
        }

        /* Vibe Tag Pop-In */
        @keyframes popIn {
          0% { opacity: 0; transform: translateX(-50%) scale(0.5); }
          70% { transform: translateX(-50%) scale(1.1); }
          100% { opacity: 1; transform: translateX(-50%) scale(1); }
        }

        /* =========================================
           3. LAYOUT & COMPONENTS
           ========================================= */
        
        .header-anim {
          animation: fadeInStagger 0.8s var(--ease-smooth) forwards;
          text-align: center;
          margin-bottom: 32px;
          z-index: 2;
        }

        .chart-container {
          display: flex;
          flex-direction: column;
          gap: 20px;
          justify-content: center;
          position: relative;
          z-index: 2;
          min-height: 200px;
        }

        /* Bar Wrapper */
        .bar-wrapper {
          width: 100%;
          opacity: 0; 
          animation: fadeInStagger 0.6s var(--ease-elastic) forwards;
        }

        .bar-labels {
          display: flex;
          justify-content: space-between;
          margin-bottom: 8px;
          font-weight: 600;
          letter-spacing: 0.5px;
        }

        /* The Empty Track */
        .bar-track {
          width: 100%;
          height: 14px;
          background: rgba(255,255,255,0.08);
          border-radius: 7px;
          overflow: hidden;
          box-shadow: inset 0 1px 2px rgba(0,0,0,0.2);
        }

        /* The Filled Bar */
        .bar-fill {
          height: 100%;
          border-radius: 7px;
          animation: slideRight 1.8s var(--ease-elastic) forwards;
          /* Dynamic shadow based on bar color */
          box-shadow: 0 0 10px rgba(var(--target-color-rgb), 0.4);
        }

        /* --- LOADING STATE --- */
        .sequencing-loader {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            height: 100%;
            gap: 20px;
        }
        
        .scan-track {
            width: 200px;
            height: 4px;
            background: rgba(187, 134, 252, 0.2);
            border-radius: 2px;
            position: relative;
            overflow: hidden;
        }
        .scan-bar {
            position: absolute;
            left: 0;
            top: 0;
            height: 100%;
            background: var(--purple-200);
            box-shadow: 0 0 8px var(--purple-200);
            animation: scanBar 2s ease-in-out infinite;
        }

        .loading-text {
            color: var(--purple-200);
            text-transform: uppercase;
            letter-spacing: 2px;
            font-size: 12px;
            font-weight: 700;
            opacity: 0.8;
        }

        /* --- DOMINANT VIBE TAG --- */
        .dominant-tag {
          position: absolute;
          bottom: 40px;
          left: 50%;
          animation: popIn 0.8s var(--ease-elastic) 0.8s forwards;
          opacity: 0;
          
          /* Glassmorphism Gradient */
          background: linear-gradient(135deg, rgba(98, 0, 238, 0.4), rgba(55, 0, 179, 0.6));
          padding: 10px 20px;
          border-radius: 24px;
          border: 1px solid rgba(187, 134, 252, 0.4);
          white-space: nowrap;
          backdrop-filter: blur(10px);
          z-index: 3;
          box-shadow: 0 4px 20px rgba(98, 0, 238, 0.3);
        }

        /* --- DNA BACKGROUND --- */
        .dna-bg {
            position: absolute;
            top: 50%;
            left: 50%;
            width: 130%;
            max-width: 600px;
            pointer-events: none;
            z-index: 0;
            animation: floatDNAEnhanced 12s ease-in-out infinite;
            filter: drop-shadow(0 0 30px rgba(98, 0, 238, 0.4));
            mix-blend-mode: screen; /* Blends cleanly with black bg */
        }
      `}</style>

      {/* --- HEADER --- */}
      <div className="header-anim">
        <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "2px", color: "var(--purple-200)" }}>
          The Breakdown
        </Typography>
        <Typography variant="display-2" style={{ fontWeight: 800, marginTop: 4, color: "var(--white)" }}>
          Your DNA
        </Typography>
      </div>

      {/* --- CHART SECTION --- */}
      <div className="chart-container">
        {loading ? (
          <div className="sequencing-loader">
             <div className="scan-track">
                <div className="scan-bar"></div>
             </div>
             <div className="loading-text">Sequencing On-Chain Data...</div>
          </div>
        ) : (
          categories.map((cat, i) => {
            const rgbColor = hexToRgb(cat.color);

            return (
            <div key={cat.label} className="bar-wrapper" style={{ animationDelay: `${i * 0.15}s` }}>
              <div className="bar-labels">
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <div style={{ width: 10, height: 10, borderRadius: "50%", background: cat.color, boxShadow: `0 0 8px ${cat.color}` }} />
                  <Typography variant="body-2-bold" style={{ color: "var(--white)", fontSize: "15px" }}>{cat.label}</Typography>
                </div>
                <Typography variant="body-2-bold" style={{ color: "var(--white)" }}>{cat.percent}%</Typography>
              </div>
              
              <div className="bar-track">
                <div 
                  className="bar-fill"
                  style={{ 
                    background: `linear-gradient(90deg, ${cat.color}, ${cat.color}dd)`,
                    // Use CSS Variable for animation target
                    // @ts-ignore: Custom CSS properties
                    "--target-width": `${cat.percent}%`,
                    "--target-color-rgb": rgbColor,
                    animationDelay: `${i * 0.15 + 0.2}s`
                  }}
                />
              </div>
            </div>
          )})
        )}
      </div>

      {/* --- VIBE TAG (Visible after loading) --- */}
      {!loading && (
        <div className="dominant-tag">
          <Typography variant="body-2-bold" style={{ color: "var(--white)", letterSpacing: "0.5px" }}>
            Vibe: <span style={{color: "var(--purple-200)"}}>{dominant}</span>
          </Typography>
        </div>
      )}

      {/* --- BACKGROUND --- */}
      <img src="/dna.png" alt="DNA Background" className="dna-bg" />
    </div>
  );
}