"use client";

import React, { useEffect, useRef, useState } from "react";
import { Typography } from "@inkonchain/ink-kit";

// --- API CONSTANTS ---
const ETHERSCAN_API = "https://explorer.inkonchain.com/api";
const BS_V2_API = "https://explorer.inkonchain.com/api/v2";

// --- KNOWN LABELS (Hardcoded for performance) ---
const KNOWN_LABELS: Record<string, string> = {
  "0x4200000000000000000000000000000000000015": "L1Block",
  "0x4200000000000000000000000000000000000006": "WETH",
  "0x9f500d075118272b3564ac6ef2c70a9067fd2d3f": "DailyGM ☀️",
  "0x4c50254dafd191bba2a6e0517c1742caf1426df5": "Ink Bridge",
  "0xa8c1c38ff57428e5c3a34e0899be5cb385476507": "UniswapV2Router02",
  "0x63951637d667f23d5251dedc0f9123d22d8595be": "SwapRouter",
  "0x652e53c6a4fe39b6b30426d9c96376a105c89a95": "UniversalRouter",
  "0x01d40099fcd87c018969b0e8d4ab1633fb34763c": "UniversalRouter (alt)",
  "0x991d5546c4b442b4c5fdc4c8b8b8d131deb24702": "Slipstream Position",
  "0x1195cf65f83b3a5768f3c496d3a05ad6412c64b7": "CUBE",
  "0x0200c29006150606b650577bbe7b6248f58470c1": "USDT Extension",
  "0xf1815bd50389c46847f0bda824ec8da914045d14": "USDC",
  "0xef684c38f94f48775959ecf2012d7e864ffb9dd4": "Ink_SpokePool",
  "0x2bf2f59d2e318bb03c8956e7bc4c3e6c28bd0fc2": "UpgradeableProxy",
  "0x3eaa211d25c04a992a79b57c32d6f307332b187e": "LeafCLGauge",
  "0xf5042e6ffac5a625d4e7848e0b01373d8eb9e222": "RelayRouter",
  "0x864b314d4c5a0399368609581d3e8933a63b9232": "LiFiDiamond",
  "0x5839389261d1f38aac7c8e91dcda85646becb414": "SuperSwap",
  "0xeeeeee9ec4769a09a76a83c7bc42b185872860ee": "ERC20Router",
  "0xe70bfcae2620593a02d736b97ea4dea451b33301": "ERC721OmniHub",
};

// --- FALLBACK SUGGESTIONS ---
const SUGGESTED_APPS: TopItem[] = [
  { address: "0x9f500d075118272b3564ac6ef2c70a9067fd2d3f", name: "DailyGM ☀️", count: 0 },
  { address: "0x652e53c6a4fe39b6b30426d9c96376a105c89a95", name: "Uniswap", count: 0 },
  { address: "0xf5042e6ffac5a625d4e7848e0b01373d8eb9e222", name: "Relay", count: 0 },
  { address: "0x4c50254dafd191bba2a6e0517c1742caf1426df5", name: "Ink Bridge", count: 0 },
  { address: "0x1195cf65f83b3a5768f3c496d3a05ad6412c64b7", name: "CUBE", count: 0 },
];

// --- TYPES & UTILS ---
type TopItem = { address: string; name: string; count: number };

function shortAddr(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

// --- MAIN COMPONENT ---
export default function Slide9({ address }: { address: string }) {
  const [loading, setLoading] = useState(true);
  const [topList, setTopList] = useState<TopItem[]>([]);
  const [isEmptyState, setIsEmptyState] = useState(false);
  
  // Cache for resolved names to avoid redundant API calls
  const nameCacheRef = useRef<Map<string, string>>(new Map());

  // --- LOGIC: RESOLVE CONTRACT NAMES ---
  const resolveLabel = async (addr: string, signal?: AbortSignal): Promise<string> => {
    const lc = addr.toLowerCase();
    
    // 1. Check Hardcoded List
    if (KNOWN_LABELS[lc]) return KNOWN_LABELS[lc];
    
    // 2. Check Cache
    const cached = nameCacheRef.current.get(lc);
    if (cached) return cached;
    
    // 3. API Strategy: Check Token -> Contract -> Address
    try {
      const r = await fetch(`${BS_V2_API}/tokens/${addr}`, { signal });
      if (r.ok) {
        const t = await r.json();
        const label = t?.symbol && t?.name ? `${t.name} (${t.symbol})` : t?.name || t?.symbol || null;
        if (label) { nameCacheRef.current.set(lc, label); return label; }
      }
    } catch {}
    
    try {
      const r = await fetch(`${BS_V2_API}/smart-contracts/${addr}`, { signal });
      if (r.ok) {
        const sc = await r.json();
        const label = sc?.name || sc?.contract_name || null;
        if (label) { nameCacheRef.current.set(lc, label); return label; }
      }
    } catch {}
    
    try {
      const r = await fetch(`${BS_V2_API}/addresses/${addr}`, { signal });
      if (r.ok) {
        const a = await r.json();
        const label = a?.name || a?.tag || null;
        if (label) { nameCacheRef.current.set(lc, label); return label; }
      }
    } catch {}
    
    // 4. Fallback to Short Address
    const fallback = shortAddr(addr);
    nameCacheRef.current.set(lc, fallback);
    return fallback;
  };

  // --- LOGIC: FETCH TRANSACTIONS & CALCULATE TOP APPS ---
  useEffect(() => {
    if (!address) return;
    
    const controller = new AbortController();
    
    const fetchTopContracts = async () => {
      setLoading(true);
      setIsEmptyState(false);
      
      try {
        const response = await fetch(
          `${ETHERSCAN_API}?module=account&action=txlist&address=${encodeURIComponent(address)}&startblock=0&endblock=99999999&sort=asc`,
          { signal: controller.signal }
        );
        const data = await response.json();
        
        if (data?.status === "1" && Array.isArray(data?.result) && data.result.length > 0) {
          const counts: Record<string, number> = {};
          const self = address.toLowerCase();
          
          for (const tx of data.result) {
            if (!tx?.to || tx?.isError === "1") continue;
            const toAddr = String(tx.to).toLowerCase();
            if (!toAddr || toAddr === self) continue;
            counts[toAddr] = (counts[toAddr] || 0) + 1;
          }
          
          const sorted = Object.entries(counts)
            .map(([addr, count]) => ({
              address: addr,
              name: KNOWN_LABELS[addr] || shortAddr(addr),
              count,
            }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);
            
          if (sorted.length === 0) {
            setTopList(SUGGESTED_APPS);
            setIsEmptyState(true);
          } else {
            // Resolve names in parallel
            const resolved: TopItem[] = await Promise.all(
              sorted.map(async (item) => ({
                ...item,
                name: await resolveLabel(item.address, controller.signal),
              }))
            );
            setTopList(resolved);
          }
        } else {
          setTopList(SUGGESTED_APPS);
          setIsEmptyState(true);
        }
      } catch (err) {
        if ((err as any)?.name !== "AbortError") {
          setTopList(SUGGESTED_APPS);
          setIsEmptyState(true);
        }
      } finally {
        setLoading(false);
      }
    };
    
    fetchTopContracts();
    return () => controller.abort();
  }, [address]);

  return (
    <div
      className="s9"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        // Padding: Responsive top padding, standardized sides
        padding: "clamp(24px, 4vh, 40px) 24px 0 24px", 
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
          
          /* Glassmorphism */
          --card-bg: rgba(55, 0, 179, 0.2);
          --card-border: rgba(187, 134, 252, 0.3);
        }

        .s9 {
          --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
        }

        /* =========================================
           2. ANIMATIONS
           ========================================= */
        @keyframes slideInRight {
          from { opacity: 0; transform: translateX(30px); }
          to { opacity: 1; transform: translateX(0); }
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        
        /* =========================================
           3. LAYOUT & STYLES
           ========================================= */
        
        .header-anim { 
          animation: fadeIn 0.8s ease-out forwards; 
          text-align: center; 
          flex: 0 0 auto;
          margin-bottom: 16px; /* Guaranteed minimum margin */
        }
        
        /* Flex container for the list items */
        .list-container {
          display: flex;
          flex-direction: column;
          /* Dynamic gap stretching vertically for better fill */
          gap: clamp(10px, 2.5vh, 24px);
          
          width: 100%;
          max-width: 440px;
          margin: 0 auto;
          
          /* Take remaining space */
          flex: 1; 
          
          /* Center content vertically by default */
          justify-content: center;
          
          min-height: 0;
          overflow-y: auto;
          padding-bottom: 24px;
          scrollbar-width: none; 
          -ms-overflow-style: none;
        }

        /* SAFETY MEDIA QUERY:
           If screen height is small (< 700px), disable centering to prevent 
           top cropping and ensure scrolling works naturally.
        */
        @media (max-height: 700px) {
            .list-container {
                justify-content: flex-start;
                padding-top: 10px;
            }
        }

        .list-container::-webkit-scrollbar { display: none; }

        /* List Item Card */
        .list-item {
          display: flex; align-items: center; justify-content: space-between;
          background: var(--card-bg); border: 1px solid var(--card-border);
          border-radius: 20px; 
          padding: clamp(14px, 2vh, 24px);
          opacity: 0;
          animation: slideInRight 0.6s var(--ease-out) forwards;
          transition: transform 0.2s; backdrop-filter: blur(5px); 
          gap: 16px;
          flex-shrink: 0;
        }
        .list-item:active { transform: scale(0.98); background: rgba(55, 0, 179, 0.4); }
        
        /* Item Components */
        .rank { 
            font-size: 16px; 
            font-weight: 900; 
            color: var(--purple-500); 
            min-width: 28px; 
            flex-shrink: 0; 
        }
        
        .info-col { 
            display: flex; 
            flex-direction: column; 
            overflow: hidden; 
            flex: 1; 
            min-width: 0; 
        }
        
        .count-badge {
          background: rgba(187, 134, 252, 0.15); 
          color: var(--purple-200);
          padding: 6px 12px; border-radius: 14px; font-size: 13px;
          font-weight: 800; min-width: 36px; text-align: center; flex-shrink: 0;
        }
        
        /* Highlight Suggestion Badge */
        .count-badge.suggestion {
          background: rgba(98, 0, 238, 0.3); 
          color: var(--white); 
          border: 1px solid var(--purple-500);
        }
      `}</style>

      {/* --- HEADER --- */}
      <div className="header-anim">
        <Typography
          variant="caption-2-bold"
          style={{ 
            textTransform: "uppercase", 
            letterSpacing: "3px", 
            color: "var(--purple-200)", /* Secondary Text */
            fontSize: "13px",
            marginBottom: "4px"
          }}
        >
          {isEmptyState ? "Ecosystem" : "The Favorites"}
        </Typography>
        
        <Typography
          variant="h2"
          style={{ 
            fontWeight: 800, 
            marginTop: 0, 
            color: "var(--white)",
            // Adaptive font size: Large on PC, legible on mobile
            fontSize: "clamp(32px, 7vh, 60px)",
            lineHeight: 1.05 
          }}
        >
          {isEmptyState ? "Trending on Ink" : "Your Top 5 Apps"}
        </Typography>
      </div>

      {/* --- LIST CONTAINER --- */}
      <div className="list-container">
        {loading ? (
          <div style={{ textAlign: "center", marginTop: 40, opacity: 0.5, color: "var(--purple-200)" }}>
            Analyzing...
          </div>
        ) : (
          topList.map((item, index) => (
            <div
              key={`${item.address}-${index}`}
              className="list-item"
              style={{ animationDelay: `${index * 0.15}s` }}
            >
              <span className="rank">#{index + 1}</span>

              <div className="info-col">
                <Typography
                  variant="body-2-bold"
                  style={{ 
                    color: "var(--white)",
                    whiteSpace: "nowrap", 
                    overflow: "hidden", 
                    textOverflow: "ellipsis", 
                    display: "block",
                    fontSize: "clamp(16px, 2vh, 18px)"
                  }}
                >
                  {item.name}
                </Typography>

                {/* Show address if name is different or missing */}
                {item.name !== item.address && !item.name.startsWith("0x") && (
                  <Typography
                    variant="caption-2-regular"
                    style={{
                      color: "var(--white)", opacity: 0.5, 
                      fontSize: "11px",
                      whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                      marginTop: "2px"
                    }}
                  >
                    {item.address.slice(0, 6)}...{item.address.slice(-4)}
                  </Typography>
                )}
              </div>

              {isEmptyState ? (
                <div className="count-badge suggestion">TRY</div>
              ) : (
                <div className="count-badge">{item.count}</div>
              )}
            </div>
          ))
        )}
      </div>

      {/* --- BACKGROUND DECORATION --- */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute", bottom: -50, right: -50, width: 250, height: 250,
          background: "radial-gradient(circle, rgba(55, 0, 179, 0.2) 0%, rgba(0,0,0,0) 70%)",
          borderRadius: "50%", pointerEvents: "none", zIndex: 0,
        }}
      />
    </div>
  );
}