"use client";

import React, { useEffect, useState } from "react";
import { Typography } from "@inkonchain/ink-kit";

const EXPLORER_API_V2 = "https://explorer.inkonchain.com/api/v2";

// --- UTILS ---

// Fisher-Yates shuffle to randomize displayed NFTs
function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Converts IPFS URIs to HTTP Gateways
const resolveMedia = (url?: string) => {
  if (!url) return null;
  let clean = url;
  if (clean.startsWith("ipfs://")) {
    clean = clean.replace("ipfs://", "https://ipfs.io/ipfs/");
  }
  return clean;
};

// Filter out videos to keep the lightweight image gallery feel
const isVideo = (url: string) => {
  return url.match(/\.(mp4|webm|mov|avi|m4v)$/i);
};

// --- MAIN COMPONENT ---
export default function Slide12({ address }: { address: string }) {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalCount: 0,
    collectionCount: 0,
    images: [] as string[],
  });

  useEffect(() => {
    if (!address) return;

    const fetchData = async () => {
      try {
        // --- TASK 1: Fetch exact COLLECTION count ---
        // Loops through collection endpoint to get total count
        const fetchCollectionsCount = async () => {
            let count = 0;
            let nextParams = null;
            let hasNext = true;
            let page = 0;
            const MAX_COL_PAGES = 10; // Limit for performance

            while (hasNext && page < MAX_COL_PAGES) {
                const url = new URL(`${EXPLORER_API_V2}/addresses/${address}/nft/collections`);
                if (nextParams) {
                    Object.entries(nextParams).forEach(([k, v]) => url.searchParams.set(k, String(v)));
                }
                const res = await fetch(url.toString());
                const data = await res.json();
                
                if (data.items) {
                    count += data.items.length;
                }
                
                if (data.next_page_params) {
                    nextParams = data.next_page_params;
                    page++;
                } else {
                    hasNext = false;
                }
            }
            return count;
        };

        // --- TASK 2: Fetch ITEMS (For total "Collected" count and Images) ---
        const fetchItemsAndImages = async () => {
            let totalQty = 0;
            let foundImages: string[] = [];
            let nextParams = null;
            let hasNext = true;
            let page = 0;
            const MAX_ITEM_PAGES = 5; // Performance limit

            while (hasNext && page < MAX_ITEM_PAGES) {
                const url = new URL(`${EXPLORER_API_V2}/addresses/${address}/nft`);
                url.searchParams.set("type", "ERC-721,ERC-1155");
                
                if (nextParams) {
                    Object.entries(nextParams).forEach(([k, v]) => url.searchParams.set(k, String(v)));
                }

                const res = await fetch(url.toString());
                const data = await res.json();

                if (data.items) {
                    for (const item of data.items) {
                        // Calculate Quantity
                        let qty = 1;
                        if (item.value) qty = parseInt(item.value);
                        else if (item.amount) qty = parseInt(item.amount);
                        if (isNaN(qty) || qty <= 0) qty = 1;
                        
                        totalQty += qty;

                        // Extract Image
                        const imgUrl = item.image_url || item.metadata?.image || item.token?.icon_url;
                        if (imgUrl) {
                            const resolved = resolveMedia(imgUrl);
                            if (resolved && !isVideo(resolved) && !foundImages.includes(resolved)) {
                                foundImages.push(resolved);
                            }
                        }
                    }
                }

                if (data.next_page_params) {
                    nextParams = data.next_page_params;
                    page++;
                } else {
                    hasNext = false;
                }
            }
            return { totalQty, foundImages };
        };

        // Parallel Execution for Speed
        const [colCount, itemsData] = await Promise.all([
            fetchCollectionsCount(),
            fetchItemsAndImages()
        ]);

        setStats({
          totalCount: itemsData.totalQty,
          collectionCount: colCount,
          images: shuffleArray(itemsData.foundImages).slice(0, 5), // Pick 5 random images
        });

      } catch (err) {
        console.error("Global NFT Fetch Error", err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [address]);

  return (
    <div
      className="s12"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        padding: "24px",
        isolation: "isolate",
        containerType: "size",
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
          --card-bg: rgba(55, 0, 179, 0.25); 
          --card-border: rgba(187, 134, 252, 0.3); 
        }

        .s12 {
          --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
        }

        /* =========================================
           2. ANIMATIONS
           ========================================= */
        
        /* Rotating Spotlight Background */
        @keyframes spotlightRotate {
          0% { transform: translate(-50%, -50%) rotate(0deg) scale(1); opacity: 0.2; }
          50% { opacity: 0.4; scale(1.2); }
          100% { transform: translate(-50%, -50%) rotate(360deg) scale(1); opacity: 0.2; }
        }
        
        .spotlight {
          position: absolute; top: 50%; left: 50%;
          width: 150%; height: 150%;
          background: radial-gradient(circle, rgba(98, 0, 238, 0.3) 0%, rgba(0,0,0,0) 70%);
          z-index: 0;
          animation: spotlightRotate 20s linear infinite;
          pointer-events: none;
        }

        /* Floating Card Animation */
        @keyframes float {
          0%, 100% { transform: translateY(0px) rotate(var(--r)); }
          50% { transform: translateY(-15px) rotate(var(--r-to)); }
        }

        /* Card Entrance Pop */
        @keyframes cardEnter {
          from { opacity: 0; transform: scale(0.5) translateY(50px); }
          to { opacity: 1; transform: scale(var(--s)) translateY(0); }
        }

        /* Stats Fade In */
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }

        /* =========================================
           3. STYLES & LAYOUT
           ========================================= */
        
        /* Responsive Title */
        .r-title { font-size: clamp(2rem, 8cqh, 3.5rem) !important; line-height: 1.1; }
        
        /* Central Stage for Floating Cards */
        .visual-stage {
          flex: 1;
          width: 100%;
          position: relative;
          perspective: 1000px;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        /* NFT Card Styling */
        .floating-card {
          position: absolute;
          border-radius: 16px;
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          box-shadow: 0 15px 40px rgba(55, 0, 179, 0.4); /* Deep Purple Shadow */
          overflow: hidden;
          animation: 
            cardEnter 0.8s var(--ease-spring) backwards,
            float var(--dur) ease-in-out infinite alternate;
          animation-delay: var(--delay), var(--delay-float);
          /* Custom Properties for Per-Card Variation */
          --r: 0deg; --r-to: 0deg; --s: 1; --dur: 4s; --delay: 0s; --delay-float: 0s;
          backdrop-filter: blur(5px);
        }

        .nft-img {
          width: 100%; height: 100%; object-fit: cover; display: block;
        }

        /* Layout Positions (Scattered) */
        .pos-0 { width: 180px; height: 180px; z-index: 10; --r: -3deg; --r-to: 3deg; --s: 1; --dur: 5s; --delay: 0.1s; --delay-float: 0.8s; border-color: var(--purple-200); }
        .pos-1 { width: 140px; height: 140px; left: 10%; top: 20%; z-index: 5; opacity: 0.9; filter: blur(0.5px); --r: 6deg; --r-to: 2deg; --s: 0.9; --dur: 6s; --delay: 0.2s; --delay-float: 0.2s; }
        .pos-2 { width: 130px; height: 130px; right: 12%; bottom: 25%; z-index: 6; opacity: 0.9; filter: blur(0.5px); --r: -5deg; --r-to: -8deg; --s: 0.85; --dur: 5.5s; --delay: 0.3s; --delay-float: 0.5s; }
        .pos-3 { width: 100px; height: 100px; right: 20%; top: 15%; z-index: 4; opacity: 0.7; filter: blur(1px); --r: 10deg; --r-to: 15deg; --s: 0.7; --dur: 7s; --delay: 0.4s; --delay-float: 1s; }
        .pos-4 { width: 90px; height: 90px; left: 20%; bottom: 15%; z-index: 8; opacity: 0.9; --r: -12deg; --r-to: -8deg; --s: 0.8; --dur: 4.5s; --delay: 0.5s; --delay-float: 0s; }

        /* Empty State Placeholder */
        .placeholder-card { width: 160px; height: 220px; background: var(--card-bg); border: 1px dashed var(--purple-200); border-radius: 16px; transform: rotate(-5deg); }
        
        /* Stats Card */
        .stat-box {
            background: var(--card-bg);
            border: 1px solid var(--card-border);
            border-radius: 20px;
            padding: 16px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            backdrop-filter: blur(12px);
            box-shadow: 0 10px 30px rgba(0,0,0,0.5);
        }
      `}</style>

      {/* --- BACKGROUND --- */}
      <div className="spotlight" aria-hidden="true" />

      {/* --- HEADER --- */}
      <div style={{ textAlign: "center", zIndex: 20, flexShrink: 0, animation: "fadeInUp 0.6s ease-out" }}>
        <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "2px", color: "var(--purple-200)" }}>
          The Gallery
        </Typography>
        <Typography variant="display-2" className="r-title" style={{ fontWeight: 800, color: "var(--white)" }}>
          Collector
        </Typography>
      </div>

      {/* --- VISUAL STAGE (Floating NFTs) --- */}
      <div className="visual-stage">
        {!loading && stats.images.length > 0 ? (
          stats.images.map((img, i) => (
            <div key={i} className={`floating-card pos-${i}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img 
                src={img} 
                alt="NFT" 
                className="nft-img" 
                onError={(e) => {
                    // Hide broken images seamlessly
                    const target = e.target as HTMLImageElement;
                    const parent = target.parentElement;
                    if(parent) parent.style.display = 'none';
                }}
              />
            </div>
          ))
        ) : (
          <div style={{ position: "relative", opacity: 0.5, animation: "float 4s ease-in-out infinite" }}>
              <div className="placeholder-card" />
              <Typography variant="body-2-regular" style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "100%", textAlign: "center", color: "var(--purple-200)" }}>
                {loading ? "Curating..." : "No art found"}
              </Typography>
          </div>
        )}
      </div>

      {/* --- FOOTER STATS --- */}
      <div style={{ 
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: 12,
        width: "100%",
        zIndex: 20, 
        flexShrink: 0, 
        animation: "fadeInUp 0.8s ease-out 0.4s backwards",
        paddingBottom: 10 
      }}>
        
        {/* Stat 1: Total Items */}
        <div className="stat-box">
          <Typography variant="h2" style={{ fontWeight: 800, color: "var(--white)" }}>
            {loading ? "..." : stats.totalCount}
          </Typography>
          <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", color: "var(--purple-200)" }}>
            Collected
          </Typography>
        </div>

        {/* Stat 2: Unique Collections */}
        <div className="stat-box">
          <Typography variant="h2" style={{ fontWeight: 800, color: "var(--white)" }}>
            {loading ? "..." : stats.collectionCount}
          </Typography>
          <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", color: "var(--purple-200)" }}>
            Collections
          </Typography>
        </div>

      </div>

    </div>
  );
}