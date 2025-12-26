"use client";

import React, { useEffect, useState, useMemo } from "react";
import Image from "next/image";
import { Typography } from "@inkonchain/ink-kit";

type Slide2Props = { address: string };

// --- UTILS ---

// Formats numbers with commas (e.g., 1,000)
function formatInt(n: number) {
  return new Intl.NumberFormat("en-US").format(Math.max(0, Math.floor(n)));
}

// Shortens wallet address for display
function shortAddr(a: string) {
  if (!a) return "";
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

// Clamps a number between a min and max value
function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

/**
 * Parses the CSV to determine the user's percentile.
 */
function getPercentileFromCsv(csvText: string, userTxCount: number): string {
  const lines = csvText.split(/\r?\n/);
  const dataLines = lines.slice(1);

  const tiers: { percent: string; minTx: number }[] = [];

  for (let line of dataLines) {
    if (!line.trim()) continue;
    const parts = line.replace(/"/g, "").split(",");

    if (parts.length >= 2) {
      const rankStr = parts[0].replace("%", "");
      const minTx = parseInt(parts[1], 10);

      if (!isNaN(minTx)) {
        tiers.push({ percent: rankStr, minTx: minTx });
      }
    }
  }

  tiers.sort((a, b) => b.minTx - a.minTx);

  for (let tier of tiers) {
    if (userTxCount >= tier.minTx) {
      return tier.percent;
    }
  }

  return "100";
}

// --- RANKING LOGIC & ASSETS ---
const RANK_ASSETS = {
  crown: "/emoji/classic/activity/crown.png",
  flash: "/emoji/classic/activity/flash.png",
  fire: "/emoji/classic/activity/fire.png",
  sparkling: "/emoji/classic/activity/sparkling.png",
  compass: "/emoji/classic/activity/compass.png",
  plant: "/emoji/classic/activity/plant.png",
};

// --- GLASS ICONS ---
const GLASS_ICONS = {
  tx: "/emoji/glass/account/tx.png",
  nft: "/emoji/glass/account/nft.png",
  token: "/emoji/glass/account/token.png",
  contract: "/emoji/glass/account/flash.png",
};

// Determines Tier Label, Visuals and Text Contrast based on TX count
const getTierInfo = (txCount: number) => {
  // Whale -> Purple 500 (Primary Brand) -> White Text
  if (txCount > 1000) return { label: "Whale", img: RANK_ASSETS.crown, color: "#6200EE", tier: "Diamond", textOnBadge: "#FFFFFF" };
  
  // Power User -> Purple 200 (Light Accent) -> Dark Purple Text for contrast
  if (txCount > 500)  return { label: "Power User", img: RANK_ASSETS.flash, color: "#BB86FC", tier: "Platinum", textOnBadge: "#3700B3" };
  
  // Active -> Purple 200 (Light Accent) -> Dark Purple Text for contrast
  if (txCount > 100)  return { label: "Active", img: RANK_ASSETS.fire, color: "#BB86FC", tier: "Gold", textOnBadge: "#3700B3" };
  
  // Regular -> Purple 700 (Depth) -> White Text
  if (txCount > 50)   return { label: "Regular", img: RANK_ASSETS.sparkling, color: "#3700B3", tier: "Silver", textOnBadge: "#FFFFFF" };
  
  // Explorer -> Purple 700 (Depth) -> White Text
  if (txCount > 10)   return { label: "Explorer", img: RANK_ASSETS.compass, color: "#3700B3", tier: "Bronze", textOnBadge: "#FFFFFF" };
  
  // Newcomer -> White (Neutral) -> Black Text for visibility (FIX)
  return { label: "Newcomer", img: RANK_ASSETS.plant, color: "#FFFFFF", tier: "Iron", textOnBadge: "#000000" };
};

interface FloatingItem {
  id: number;
  img: string;
  left: number;
  size: number;
  duration: number;
  delay: number;
}

const LANES = [5, 20, 35, 50, 65, 80, 95];
const EXPLORER_API = "https://explorer.inkonchain.com/api/v2";

export default function Slide2({ address }: Slide2Props) {
  const [loading, setLoading] = useState(true);
  const [animateBar, setAnimateBar] = useState(false);
  const [bgItems, setBgItems] = useState<FloatingItem[]>([]);
  
  const [stats, setStats] = useState({
    contracts: 0,
    tx: 0,
    nfts: 0,
    tokens: 0,
  });

  const [exactPercentile, setExactPercentile] = useState<string>("---");

  useEffect(() => {
    if (!address) return;

    const fetchData = async () => {
      try {
        const [countersRes, erc20Res, nftRes, csvRes] = await Promise.all([
          fetch(`${EXPLORER_API}/addresses/${address}/counters`),
          fetch(`${EXPLORER_API}/addresses/${address}/tokens?type=ERC-20`),
          fetch(`${EXPLORER_API}/addresses/${address}/tokens?type=ERC-721,ERC-1155`),
          fetch("/table.csv")
        ]);

        const countersData = await countersRes.json();
        const erc20Data = await erc20Res.json();
        const nftData = await nftRes.json();
        const csvText = await csvRes.text();

        const txCount = parseInt(countersData.transactions_count || "0");
        const tokensCount = erc20Data.items ? erc20Data.items.length : 0;

        let totalNfts = 0;
        if (nftData.items && Array.isArray(nftData.items)) {
          totalNfts = nftData.items.reduce((acc: number, item: any) => {
             return acc + parseFloat(item.value || item.amount || "0");
          }, 0);
        }

        const validationCount = parseInt(countersData.validations_count || "0");
        const estimatedContracts = validationCount > 0 ? validationCount : Math.floor(txCount * 0.3);

        setStats({
          contracts: estimatedContracts,
          tx: txCount,
          nfts: Math.floor(totalNfts),
          tokens: tokensCount,
        });

        const percentile = getPercentileFromCsv(csvText, txCount);
        setExactPercentile(percentile);

      } catch (e) {
        console.error("Fetch Error:", e);
      } finally {
        setLoading(false);
        setTimeout(() => setAnimateBar(true), 300);
      }
    };

    fetchData();
  }, [address]);

  const tierInfo = useMemo(() => getTierInfo(stats.tx), [stats.tx]);

  const progressPercent = useMemo(() => {
      const p = parseFloat(exactPercentile);
      if (isNaN(p)) return 10;
      return clamp(100 - p, 5, 100);
  }, [exactPercentile]);

  // Background Floating Animation
  useEffect(() => {
    if (loading || !tierInfo) return; 
    const items = Array.from({ length: 8 }).map((_, i) => {
      const laneBase = LANES[i % LANES.length];
      const jitter = (Math.random() * 10) - 5; 
      
      return {
        id: i,
        img: tierInfo.img,
        left: clamp(laneBase + jitter, 2, 98),
        size: 100 + Math.random() * 100,
        duration: 20 + Math.random() * 15,
        delay: -(Math.random() * 40), 
      };
    });
    setBgItems(items);
  }, [tierInfo, loading]);

  // Counter Animation
  const [v, setV] = useState({ contracts: 0, tx: 0, nfts: 0, tokens: 0 });
  useEffect(() => {
    if (loading) return;
    let raf = 0;
    const start = performance.now();
    const duration = 1200;

    const tick = (t: number) => {
      const p = clamp((t - start) / duration, 0, 1);
      const ease = 1 - Math.pow(1 - p, 4); 

      setV({
        contracts: Math.round(stats.contracts * ease),
        tx: Math.round(stats.tx * ease),
        nfts: Math.round(stats.nfts * ease),
        tokens: Math.round(stats.tokens * ease),
      });
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stats, loading]);

  return (
    <div
      className="ink:bg-background-dark ink:text-text-on-primary"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        padding: "24px",
        containerType: "inline-size",
        isolation: "isolate",
        backgroundColor: "var(--black)",
      }}
    >
      <style>{`
        /* =========================================
           CSS VARIABLES (INK MONOCHROME)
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

        /* --- Animations --- */
        @keyframes floatBg {
            from { transform: translateY(110vh) rotate(-10deg); opacity: 0; }
            15% { opacity: 0.15; }
            85% { opacity: 0.15; }
            to { transform: translateY(-20vh) rotate(10deg); opacity: 0; }
        }

        @keyframes slideIn { 
            from { opacity: 0; transform: translateY(15px); } 
            to { opacity: 1; transform: translateY(0); } 
        }
        
        /* --- Component Styles --- */
        
        .dashboard-card {
            background: rgba(55, 0, 179, 0.2);
            border: 1px solid rgba(187, 134, 252, 0.3);
            border-radius: 24px;
            padding: 20px;
            display: flex;
            flex-direction: column;
            justify-content: center;
            transition: all 0.3s ease;
            position: relative;
            z-index: 10;
            backdrop-filter: blur(12px);
            overflow: hidden;
            box-shadow: 0 10px 30px rgba(55, 0, 179, 0.2);
        }
        
        .dashboard-card:hover {
            transform: translateY(-2px);
            border-color: var(--purple-200);
            background: rgba(55, 0, 179, 0.3);
        }

        .card-glass-icon {
            position: absolute;
            bottom: -10px;
            right: -10px;
            width: 80px;
            height: 80px;
            opacity: 0.6;
            transform: rotate(-10deg);
            pointer-events: none;
            z-index: 0;
            filter: drop-shadow(0 0 10px var(--purple-500));
        }

        .stat-content { position: relative; z-index: 1; }

        .stat-value {
            font-size: clamp(2rem, 7cqw, 3rem); 
            font-weight: 800;
            line-height: 1.1;
            margin-top: 4px;
            color: var(--white);
        }

        .label-text {
            color: var(--purple-500);
            text-transform: uppercase;
            font-size: 0.75rem;
            letter-spacing: 0.1em;
            font-weight: 800;
        }

        .skel {
            background: rgba(187, 134, 252, 0.1);
            border-radius: 6px;
            animation: pulse 1.5s infinite;
        }
        @keyframes pulse { 0% { opacity: 0.3; } 50% { opacity: 0.6; } 100% { opacity: 0.3; } }
      `}</style>

      {/* --- BACKGROUND ANIMATION LAYER --- */}
      <div style={{ position: "absolute", inset: 0, zIndex: 0, pointerEvents: "none" }}>
        {!loading && bgItems.map((item) => (
            <div
                key={item.id}
                style={{
                    position: "absolute",
                    left: `${item.left}%`,
                    top: "100%",
                    width: item.size,
                    height: item.size,
                    animation: `floatBg ${item.duration}s linear infinite`,
                    animationDelay: `${item.delay}s`,
                    opacity: 0,
                    filter: "drop-shadow(0 0 20px var(--purple-500))", 
                }}
            >
                <Image 
                    src={item.img} 
                    alt="bg-icon" 
                    width={200}
                    height={200} 
                    style={{ width: "100%", height: "100%", objectFit: "contain" }}
                />
            </div>
        ))}
      </div>

      {/* --- HEADER --- */}
      <div style={{ 
          display: "flex", 
          justifyContent: "space-between", 
          alignItems: "center", 
          marginBottom: 16, 
          animation: "slideIn 0.6s ease-out", 
          position: "relative", 
          zIndex: 10 
      }}>
        <div>
            <Typography variant="body-2-bold" style={{ textTransform: "uppercase", letterSpacing: "1px", color: "var(--purple-500)" }}>
                2025 Wrapped
            </Typography>
            <Typography variant="h3" style={{ fontWeight: 800, color: "var(--white)" }}>
                {shortAddr(address)}
            </Typography>
        </div>
      </div>

      {/* --- HERO: RANK CARD --- */}
      <div 
        style={{ 
            background: `linear-gradient(135deg, ${tierInfo.color}44, rgba(0,0,0,0))`,
            border: `1px solid ${tierInfo.color}66`,
            borderRadius: 24,
            padding: "32px",
            marginBottom: 24,
            animation: "slideIn 0.6s ease-out 0.1s backwards",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            position: "relative",
            zIndex: 10,
            backdropFilter: "blur(12px)",
            flexShrink: 0 
        }}
      >
        <div style={{ position: "relative", zIndex: 2 }}>
             <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                 <div>
                    <Typography variant="caption-1-bold" style={{ color: "var(--purple-500)", textTransform: "uppercase" }}>
                        Global Rank
                    </Typography>
                    <div style={{ marginTop: 4 }}>
                        {loading ? (
                            <div className="skel" style={{width: 100, height: 32}} />
                        ) : (
                            <Typography variant="h2" style={{ color: "var(--white)", fontWeight: 900 }}>
                                Top {exactPercentile}%
                            </Typography>
                        )}
                    </div>
                 </div>
                 
                 {/* Badge with dynamic text color for contrast */}
                 <div style={{ background: tierInfo.color, padding: "4px 8px", borderRadius: 6 }}>
                     <Typography variant="caption-2-bold" style={{ color: tierInfo.textOnBadge }}>
                       {tierInfo.tier}
                     </Typography>
                 </div>
             </div>
             
             <div style={{ marginTop: 24 }}>
                 <Typography variant="display-2" style={{ fontWeight: 800, color: "var(--white)", fontSize: "2.5rem" }}>
                     {tierInfo.label}
                 </Typography>
                 <Typography variant="body-2-regular" style={{ color: "var(--purple-200)", marginTop: 4 }}>
                     Based on your onchain activity.
                 </Typography>
             </div>
        </div>

        {/* Decorative Image */}
        <div 
            style={{ 
                position: "absolute",
                bottom: "-30px", 
                right: "-30px",
                width: "200px", height: "200px",
                zIndex: 1, 
                opacity: 0.8,
                transform: "rotate(-15deg)",
                filter: `drop-shadow(0 0 40px ${tierInfo.color})` 
            }}
        >
            <Image src={tierInfo.img} alt={tierInfo.label} fill style={{ objectFit: "contain" }} />
        </div>

        {/* PROGRESS BAR */}
        <div style={{ position: "relative", zIndex: 2, width: "100%", height: 8, background: "rgba(0,0,0,0.5)", borderRadius: 10, overflow: "hidden", marginTop: 32 }}>
            <div 
                style={{ 
                    width: animateBar && !loading ? `${progressPercent}%` : "0%", 
                    height: "100%", 
                    background: tierInfo.color, 
                    transition: "width 1.5s cubic-bezier(0.22, 1, 0.36, 1)",
                    boxShadow: `0 0 10px ${tierInfo.color}` 
                }} 
            />
        </div>
      </div>

      {/* --- GRID STATS --- */}
      <div style={{ 
          display: "grid", 
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", 
          gap: 16, 
          flex: 1, 
          animation: "slideIn 0.6s ease-out 0.2s backwards",
          position: "relative", zIndex: 10
      }}>
        
        {/* TX Card */}
        <div className="dashboard-card">
            <div className="card-glass-icon">
                <Image src={GLASS_ICONS.tx} alt="tx" width={80} height={80} style={{ objectFit: "contain" }} />
            </div>
            <div className="stat-content">
                <Typography variant="caption-1-bold" className="label-text">TRANSACTIONS</Typography>
                {loading ? <div className="skel" style={{ width: "60%", height: 40 }} /> : (
                    <div className="stat-value">{formatInt(v.tx)}</div>
                )}
            </div>
        </div>

        {/* NFT Card */}
        <div className="dashboard-card">
            <div className="card-glass-icon">
                <Image src={GLASS_ICONS.nft} alt="nft" width={80} height={80} style={{ objectFit: "contain" }} />
            </div>
            <div className="stat-content">
                <Typography variant="caption-1-bold" className="label-text">COLLECTED NFTS</Typography>
                {loading ? <div className="skel" style={{ width: "50%", height: 40 }} /> : (
                    <div className="stat-value" style={{ color: "var(--purple-200)" }}>{formatInt(v.nfts)}</div>
                )}
            </div>
        </div>

        {/* Token Card */}
        <div className="dashboard-card">
            <div className="card-glass-icon">
                <Image src={GLASS_ICONS.token} alt="token" width={80} height={80} style={{ objectFit: "contain" }} />
            </div>
            <div className="stat-content">
                <Typography variant="caption-1-bold" className="label-text">TOKENS HELD</Typography>
                {loading ? <div className="skel" style={{ width: "40%", height: 40 }} /> : (
                    <div className="stat-value">{formatInt(v.tokens)}</div>
                )}
            </div>
        </div>

        {/* Contract Card */}
        <div className="dashboard-card">
            <div className="card-glass-icon">
                <Image src={GLASS_ICONS.contract} alt="contract" width={80} height={80} style={{ objectFit: "contain" }} />
            </div>
            <div className="stat-content">
                <Typography variant="caption-1-bold" className="label-text">CONTRACTS</Typography>
                {loading ? <div className="skel" style={{ width: "50%", height: 40 }} /> : (
                    <div className="stat-value">{formatInt(v.contracts)}</div>
                )}
            </div>
        </div>
        
      </div>
    </div>
  );
}