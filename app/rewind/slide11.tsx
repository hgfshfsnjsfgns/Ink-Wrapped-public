"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { Typography } from "@inkonchain/ink-kit";

// --- CONFIGURATION ---
const EXPLORER_API = "https://explorer.inkonchain.com/api";

interface TokenDef {
  symbol: string;
  decimals?: number;
  logo?: string;
}

// Hardcoded map for high-quality logos of major tokens on Ink
const TOKEN_MAP: Record<string, TokenDef> = {
  // Stablecoins & Majors
  "0x2d270e6886d130d724215a266106e6832161eaed": { symbol: "USDC", logo: "/logo/usdc.png" },
  "0x0200c29006150606b650577bbe7b6248f58470c1": { symbol: "USDT0", logo: "/logo/usdt0.png" },
  "0xf1815bd50389c46847f0bda824ec8da914045d14": { symbol: "USDC.e", logo: "/logo/usdc.png" },
  "0x1217bfe6c773eec6cc4a38b5dc45b92292b6e189": { symbol: "OUSDT", logo: "/logo/ousdt.jpg" },
  "0xe343167631d89b6ffc58b88d6b7fb0228795491d": { symbol: "USDG", logo: "/logo/usdg.png" },
  "0x80eede496655fb9047dd39d9f418d5483ed600df": { symbol: "frxUSD", logo: "/logo/frxUSD.png" },
  "0xfc421ad3c883bf9e7c4f42de845c4e4405799e73": { symbol: "GHO", logo: "/logo/gho.png" },
  "0x4200000000000000000000000000000000000006": { symbol: "WETH", logo: "/logo/weth.png" },
  "0xa3d68b74bf0528fdd07263c60d6488749044914b": { symbol: "weETH", logo: "/logo/weETH.png" },
  
  // BTC Variants
  "0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98": { symbol: "kBTC", logo: "/logo/kBTC.png" },
  "0xae4efbc7736f963982aacb17efa37fcbab924cb3": { symbol: "SolvBTC", logo: "/logo/solvBTC.png" },
  "0xc99f5c922dae05b6e2ff83463ce705ef7c91f077": { symbol: "xSolvBTC", logo: "/logo/xSolvBTC.png" },
  "0xd3c8da379d71a33bfee8875f87ac2748beb1d58d": { symbol: "uniBTC", logo: "/logo/uniBTC.png" },
  "0xa161132371c94299d215915d4cbc3b629e2059be": { symbol: "brBTC", logo: "/logo/brBTC.png" },

  // Community & Memes
  "0x0606fc632ee812ba970af72f8489baaa443c4b98": { symbol: "ANITA", logo: "/logo/anita.png" },
  "0x0c5e2d1c98cd265c751e02f8f3293bc5764f9111": { symbol: "SHROOMY", logo: "/logo/shroomy.jpg" },
  "0xd642b49d10cc6e1bc1c6945725667c35e0875f22": { symbol: "PURPLE", logo: "/logo/purple.png" },
  "0x20c69c12abf2b6f8d8ca33604dd25c700c7e70a5": { symbol: "CAT", logo: "/logo/cat.png" },
  "0x2a1bce657f919ac3f9ab50b2584cfc77563a02ec": { symbol: "AK47", logo: "/logo/ak47.webp" },
  "0x3d63825b0d8669307366e6c8202f656b9e91d368": { symbol: "WGC", logo: "/logo/wgc.png" },
  "0x17906b1cd88aa8efaefc5e82891b52a22219bd45": { symbol: "SUPR", logo: "/logo/seed.png" },

  // Others
  "0x71052bae71c25c78e37fd12e5ff1101a71d9018f": { symbol: "LINK", logo: "/logo/link.png" },
  "0x64445f0aecc51e94ad52d8ac56b7190e764e561": { symbol: "WFRAX", logo: "/logo/wfrax.png" },
  "0xf50258d3c1dd88946c567920b986a12e65b50dac": { symbol: "XAUT", logo: "/logo/xaut.png" },
  "0x53ad50d3b6fcacb8965d3a49cb722917c7dae1f3": { symbol: "ACRED", logo: "/logo/ACRED.png" },
};

interface TopTokenData {
  symbol: string;
  logo?: string;
  count: number;
  address: string;
}

// --- MAIN COMPONENT ---
export default function Slide13({ address }: { address: string }) {
  const [loading, setLoading] = useState(true);
  const [topTokens, setTopTokens] = useState<TopTokenData[]>([]);

  // --- LOGIC: FETCH TOKEN ACTIVITY ---
  useEffect(() => {
    if (!address) return;

    const fetchTokenActivity = async () => {
      try {
        const response = await fetch(
          `${EXPLORER_API}?module=account&action=tokentx&address=${address}&startblock=0&endblock=99999999&sort=asc`
        );
        const data = await response.json();

        if (data.status === "1" && Array.isArray(data.result)) {
          const counts: Record<string, number> = {};

          // Count transactions per contract
          data.result.forEach((tx: any) => {
            const contract = tx.contractAddress.toLowerCase();
            counts[contract] = (counts[contract] || 0) + 1;
          });

          // Sort by frequency and map to display data
          const sorted = Object.entries(counts)
            .map(([addr, count]) => {
              const known = TOKEN_MAP[addr];
              let symbol = known?.symbol || "UNK";
              let logo = known?.logo;

              // Fallback: Try to get symbol from transaction data
              if (symbol === "UNK") {
                const sample = data.result.find((t: any) => t.contractAddress.toLowerCase() === addr);
                if (sample?.tokenSymbol) symbol = sample.tokenSymbol;
              }
              
              return { address: addr, count, symbol, logo };
            })
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);

          setTopTokens(sorted);
        }
      } catch (err) {
        console.error("Top tokens error", err);
      } finally {
        setLoading(false);
      }
    };

    fetchTokenActivity();
  }, [address]);

  return (
    <div
      className="s13"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "grid",
        gridTemplateRows: "auto 1fr",
        placeItems: "center",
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
          --purple-200: #BB86FC; /* Light / Accent */
          --purple-500: #6200EE; /* Primary / Brand */
          --purple-700: #3700B3; /* Dark / Depth */
          
          /* Glassmorphism */
          --card-bg: rgba(55, 0, 179, 0.2); 
          --card-border: rgba(187, 134, 252, 0.3); 
        }

        .s13 {
          --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
        }

        /* =========================================
           2. ANIMATIONS
           ========================================= */
        
        /* List Item Slide In */
        @keyframes slideUpFade {
          from { opacity: 0; transform: translateY(40px); }
          to { opacity: 1; transform: translateY(0); }
        }

        /* Header Fade In */
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        .header-anim {
          animation: fadeIn 0.8s ease-out forwards;
          text-align: center;
          margin-bottom: 32px;
          width: 100%;
        }

        /* =========================================
           3. LAYOUT & STYLES
           ========================================= */
        
        .list-container {
          width: 100%;
          max-width: 360px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        /* Token Card (Glassmorphism) */
        .token-item {
          display: flex;
          align-items: center;
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          padding: 12px 16px;
          border-radius: 16px;
          backdrop-filter: blur(10px);
          opacity: 0; 
          animation: slideUpFade 0.7s var(--ease-out) forwards;
          transition: transform 0.2s ease;
        }
        
        .token-item:active {
            transform: scale(0.98);
            background: rgba(55, 0, 179, 0.3);
        }

        /* Ranking Styles (Monochrome Hierarchy) */
        .rank-badge {
          font-weight: 900;
          margin-right: 16px;
          min-width: 24px;
        }

        .rank-1 { color: var(--purple-500); text-shadow: 0 0 10px rgba(98, 0, 238, 0.5); }
        .rank-2 { color: var(--purple-200); opacity: 0.9; }
        .rank-3 { color: var(--purple-200); opacity: 0.7; }
        .rank-n { color: var(--white); opacity: 0.4; }

        /* Logo Styling */
        .logo-container {
          position: relative;
          width: 40px;
          height: 40px;
          margin-right: 16px;
          border-radius: 50%;
          overflow: hidden;
          background: rgba(255,255,255,0.05);
          display: grid;
          place-items: center;
        }

        .logo-glow {
            box-shadow: 0 0 20px rgba(98, 0, 238, 0.4);
        }
      `}</style>

      {/* --- HEADER --- */}
      <div className="header-anim">
        <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "2px", color: "var(--purple-200)" }}>
          Leaderboard
        </Typography>
        <Typography variant="display-2" style={{ fontWeight: 800, marginTop: 4, color: "var(--white)" }}>
          Top 5 Tokens
        </Typography>
        <Typography variant="body-2-regular" style={{ opacity: 0.6, marginTop: 4, color: "var(--white)" }}>
          By total interactions
        </Typography>
      </div>

      {/* --- TOKEN LIST --- */}
      <div className="list-container">
        {loading ? (
          <div style={{ textAlign: "center", opacity: 0.5, marginTop: 20, color: "var(--purple-200)" }}>Crunching numbers...</div>
        ) : topTokens.length === 0 ? (
          <div style={{ textAlign: "center", opacity: 0.5, marginTop: 20, color: "var(--purple-200)" }}>No token history found.</div>
        ) : (
          topTokens.map((token, index) => {
            const rankClass = index === 0 ? 'rank-1' : index === 1 ? 'rank-2' : index === 2 ? 'rank-3' : 'rank-n';
            return (
              <div 
                key={token.address} 
                className="token-item"
                style={{ animationDelay: `${index * 0.12}s` }} 
              >
                {/* Rank Number */}
                <div className={`rank-badge ${rankClass}`}>
                  #{index + 1}
                </div>

                {/* Token Logo */}
                <div className={`logo-container ${index === 0 ? 'logo-glow' : ''}`}>
                  {token.logo ? (
                    <Image 
                      src={token.logo} 
                      alt={token.symbol}
                      fill
                      sizes="40px"
                      style={{ objectFit: "cover" }}
                    />
                  ) : (
                    // Fallback visual in Ink Purple
                    <div style={{ width: "100%", height: "100%", background: "linear-gradient(135deg, var(--purple-500), var(--purple-700))", opacity: 0.8 }} />
                  )}
                </div>

                {/* Token Info */}
                <div style={{ flex: 1 }}>
                  <Typography variant="h3" style={{ fontWeight: 700, fontSize: "1.2rem", color: "var(--white)" }}>
                    {token.symbol}
                  </Typography>
                </div>

                {/* Transaction Count */}
                <div style={{ textAlign: "right" }}>
                    <Typography 
                      variant="caption-1-bold" 
                      style={{ 
                        color: "var(--purple-200)", 
                        background: "rgba(187, 134, 252, 0.1)", 
                        padding: "4px 10px", 
                        borderRadius: "10px" 
                      }}
                    >
                      {token.count} txs
                    </Typography>
                </div>
              </div>
            );
          })
        )}
      </div>
      
      {/* --- BACKGROUND DECORATION --- */}
      <div 
        aria-hidden="true"
        style={{
          position: "absolute",
          top: "10%",
          right: "-30%",
          width: 300,
          height: 300,
          background: "radial-gradient(circle, rgba(55, 0, 179, 0.15) 0%, rgba(0,0,0,0) 70%)",
          borderRadius: "50%",
          pointerEvents: "none",
          zIndex: 0
        }}
      />

    </div>
  );
}