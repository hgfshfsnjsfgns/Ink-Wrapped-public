import { ImageResponse } from "next/og";

export const runtime = "edge";

const EXPLORER_API_V2 = "https://explorer.inkonchain.com/api/v2";

// --- FONT LOADER (Inter) ---
async function loadGoogleFont(font: string, weight: number) {
  const url = `https://fonts.googleapis.com/css2?family=${font}:wght@${weight}&text=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789%23%20%21%2E%2C%3A%2F%3F`;
  const css = await fetch(url).then((res) => res.text());
  const resource = css.match(/src: url\((.+?)\) format\('(opentype|truetype)'\)/);
  if (resource && resource[1]) {
    const res = await fetch(resource[1]);
    return await res.arrayBuffer();
  }
  throw new Error("Failed to load font");
}

// --- UTILITIES ---
function shortAddr(a: string) {
  if (!a) return "";
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

function formatInt(n: number) {
  return new Intl.NumberFormat("en-US").format(Math.max(0, Math.floor(n)));
}

// --- CSV LOGIC (Matches Client Side) ---
function getPercentileFromCsv(csvText: string, userTxCount: number): string {
    const lines = csvText.split(/\r?\n/);
    const dataLines = lines.slice(1); // Skip header

    const tiers: { percent: string, minTx: number }[] = [];

    for (let line of dataLines) {
        if (!line.trim()) continue;
        const parts = line.replace(/"/g, '').split(',');
        
        if (parts.length >= 2) {
            const rankStr = parts[0].replace('%', '');
            const minTx = parseInt(parts[1], 10);

            if (!isNaN(minTx)) {
                tiers.push({ percent: rankStr, minTx: minTx });
            }
        }
    }

    // CRITICAL SORT: Highest TX requirement first
    tiers.sort((a, b) => b.minTx - a.minTx);

    for (let tier of tiers) {
        if (userTxCount >= tier.minTx) {
            return tier.percent;
        }
    }

    return "100"; // Fallback
}

// --- VISUAL RANK LOGIC ---
// Strictly adheres to Ink Monochrome Palette
function getRankInfo(txCount: number) {
  // Whale -> Purple 500 (Brand)
  if (txCount > 1000) return { tier: "Diamond", label: "Whale", img: "/emoji/classic/activity/crown.png", color: "#6200EE", textOnBadge: "#FFFFFF" };
  // Power User -> Purple 200 (Accent)
  if (txCount > 500) return { tier: "Platinum", label: "Power User", img: "/emoji/classic/activity/flash.png", color: "#BB86FC", textOnBadge: "#3700B3" };
  // Active -> Purple 200 (Accent)
  if (txCount > 100) return { tier: "Gold", label: "Active", img: "/emoji/classic/activity/fire.png", color: "#BB86FC", textOnBadge: "#3700B3" };
  // Regular -> Purple 700 (Depth)
  if (txCount > 50) return { tier: "Silver", label: "Regular", img: "/emoji/classic/activity/sparkling.png", color: "#3700B3", textOnBadge: "#FFFFFF" };
  // Explorer -> Purple 700 (Depth)
  if (txCount > 10) return { tier: "Bronze", label: "Explorer", img: "/emoji/classic/activity/compass.png", color: "#3700B3", textOnBadge: "#FFFFFF" };
  
  // Newcomer -> Special handling: Transparent BG + Purple Text (#BB86FC)
  return { tier: "Iron", label: "Newcomer", img: "/emoji/classic/activity/plant.png", color: "#FFFFFF", textOnBadge: "#BB86FC" };
}

// --- DATA FETCHING ---
async function fetchJson(url: string, ms = 4500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-store", headers: { 'User-Agent': 'InkWrappedOG/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    console.error("Fetch failed:", url, e);
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function fetchStats(address: string) {
  if (!address) return { tx: 0, nfts: 0, tokens: 0, contracts: 0 };
  try {
    const [counters, erc20, nft] = await Promise.all([
      fetchJson(`${EXPLORER_API_V2}/addresses/${address}/counters`),
      fetchJson(`${EXPLORER_API_V2}/addresses/${address}/tokens?type=ERC-20`),
      fetchJson(`${EXPLORER_API_V2}/addresses/${address}/tokens?type=ERC-721,ERC-1155`),
    ]);
    const tx = Number(counters?.transactions_count || 0);
    const tokens = Array.isArray(erc20?.items) ? erc20.items.length : 0;
    let nftsCount = 0;
    if (Array.isArray(nft?.items)) {
      nftsCount = nft.items.reduce((acc: number, it: any) => acc + (Number(it?.value ?? it?.amount ?? 0) || 0), 0);
    }
    const validations = Number(counters?.validations_count || 0);
    const contracts = validations > 0 ? validations : Math.floor(tx * 0.3);
    return {
      tx: Math.max(0, Math.floor(tx)),
      nfts: Math.max(0, Math.floor(nftsCount)),
      tokens: Math.max(0, Math.floor(tokens)),
      contracts: Math.max(0, Math.floor(contracts)),
    };
  } catch {
    return { tx: 0, nfts: 0, tokens: 0, contracts: 0 };
  }
}

// --- IMAGE HELPERS ---
function abToBase64(ab: ArrayBuffer) {
  const bytes = new Uint8Array(ab);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

async function loadPublicPngDataUrl(origin: string, publicPath: string) {
  try {
    const url = new URL(publicPath, origin).toString();
    const res = await fetch(url, { cache: "force-cache" });
    if (!res.ok) throw new Error("Err");
    const ab = await res.arrayBuffer();
    return `data:image/png;base64,${abToBase64(ab)}`;
  } catch {
    return "";
  }
}

// --- REQUEST HANDLER ---
export async function GET(req: Request) {
  const u = new URL(req.url);
  const origin = u.origin;
  const address = (u.searchParams.get("address") || "").trim();
  const year = (u.searchParams.get("year") || "2025").trim();
  const forcedRank = u.searchParams.get("rank");

  // Canvas Dimensions (Vertical Story Format for Download)
  const W = 1080;
  const H = 1440;
  const PADDING = 60;

  // Parallel Fetching: Stats, CSV Table, Fonts, and Icons
  const [stats, csvText, fontRegular, fontBold, fontBlack, images] = await Promise.all([
    fetchStats(address),
    fetch(new URL('/table.csv', origin)).then(res => res.text()).catch(() => ""), 
    loadGoogleFont("Inter", 400),
    loadGoogleFont("Inter", 700),
    loadGoogleFont("Inter", 900),
    Promise.all([
      loadPublicPngDataUrl(origin, "/emoji/glass/account/tx.png"),
      loadPublicPngDataUrl(origin, "/emoji/glass/account/nft.png"),
      loadPublicPngDataUrl(origin, "/emoji/glass/account/token.png"),
      loadPublicPngDataUrl(origin, "/emoji/glass/account/flash.png"),
    ])
  ]);

  const [txIcon, nftIcon, tokenIcon, contractIcon] = images;
  
  // 1. Determine Visual Rank Info
  const baseRankInfo = getRankInfo(stats.tx);

  // 2. Calculate Exact Percentile
  let finalPercent = "100"; 

  if (forcedRank) {
    finalPercent = forcedRank;
  } else if (csvText) {
    finalPercent = getPercentileFromCsv(csvText, stats.tx);
  }

  // Calculate Progress Bar Width (Top 1% = 99% filled, Top 100% = 5% filled)
  const percentNumber = parseFloat(finalPercent) || 100;
  
  // Load the Rank specific image (Crown, Fire, etc.)
  const rankIconImg = await loadPublicPngDataUrl(origin, baseRankInfo.img);

  // Glassmorphism Style Simulation (Satori doesn't support backdrop-filter)
  const glassStyle = {
    backgroundColor: "rgba(55,0,179,0.18)", // Purple 700 @ 18%
    border: "1px solid rgba(187,134,252,0.25)", // Purple 200 @ 25%
  };

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", backgroundColor: "#000000", color: "#FFFFFF", padding: PADDING, position: "relative", fontFamily: '"Inter", sans-serif', overflow: "hidden" }}>
        
        {/* === BACKGROUND === */}
        {/* Deep ambient gradients to simulate depth */}
        <div style={{ position: "absolute", left: -300, top: -300, width: W + 600, height: H + 600, display: "flex", background: "radial-gradient(circle at 20% 20%, rgba(98,0,238,0.40), transparent 50%), radial-gradient(circle at 80% 80%, rgba(55,0,179,0.35), transparent 50%)" }} />
        
        {/* Floating Pattern Icons (Decorative) */}
        <div style={{ position: "absolute", inset: 0, display: "flex" }}>
          {[
            { x: -50, y: 100, s: 250, r: -15, o: 0.12 }, { x: 800, y: -50, s: 300, r: 20, o: 0.10 },
            { x: -80, y: 600, s: 200, r: 45, o: 0.08 }, { x: 850, y: 500, s: 220, r: -30, o: 0.08 },
            { x: -50, y: 1100, s: 280, r: 10, o: 0.10 }, { x: 750, y: 1200, s: 320, r: -20, o: 0.12 },
            { x: 300, y: 550, s: 500, r: 0, o: 0.03 },
          ].map((pos, i) => (
            <div key={i} style={{ position: "absolute", left: pos.x, top: pos.y, width: pos.s, height: pos.s, display: "flex", opacity: pos.o, transform: `rotate(${pos.r}deg)` }}>
              {rankIconImg && <img src={rankIconImg} width={pos.s} height={pos.s} />}
            </div>
          ))}
        </div>

        {/* === HEADER === */}
        <div style={{ display: "flex", flexDirection: "column", marginBottom: 40, position: "relative", zIndex: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", flexDirection: "column" }}>
                    <div style={{ display: "flex", fontSize: 64, fontWeight: 900, letterSpacing: -2, lineHeight: 1 }}>Ink Wrapped {year}</div>
                    <div style={{ display: "flex", fontSize: 32, color: "#BB86FC", fontWeight: 700, marginTop: 12 }}>{address ? shortAddr(address) : "No Address"}</div>
                </div>
                {/* Static Badge */}
                <div style={{ display: "flex", padding: "12px 24px", borderRadius: 20, border: "1px solid rgba(187,134,252,0.4)", backgroundColor: "rgba(55,0,179,0.3)", fontSize: 24, fontWeight: 800, color: "#BB86FC", letterSpacing: 1, textTransform: "uppercase" }}>Global Rank</div>
            </div>
        </div>

        {/* === MAIN RANK CARD === */}
        <div style={{ 
            display: "flex", 
            flexDirection: "column", 
            borderRadius: 40, 
            padding: 50, 
            marginBottom: 40, 
            border: `2px solid ${baseRankInfo.color}66`, // Dynamic Border color
            background: `linear-gradient(135deg, ${baseRankInfo.color}44, rgba(0,0,0,0.2))`, // Dynamic Gradient
            position: "relative", 
            overflow: "hidden", 
            zIndex: 10, 
            boxShadow: "0 20px 50px rgba(0,0,0,0.5)" 
        }}>
            {/* Rank Header */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, position: "relative", zIndex: 2, width: '100%' }}>
                <div style={{ 
                    display: "flex", 
                    padding: baseRankInfo.tier === "Iron" ? "0px" : "10px 20px", // No padding for Iron (transparent)
                    borderRadius: 16, 
                    backgroundColor: baseRankInfo.tier === "Iron" ? "transparent" : baseRankInfo.color, // Transparent if Iron
                    fontSize: 28, 
                    fontWeight: 800, 
                    color: baseRankInfo.textOnBadge 
                }}>
                    {baseRankInfo.tier} Tier
                </div>
                <div style={{ display: "flex", fontSize: 36, fontWeight: 900, color: baseRankInfo.color === "#FFFFFF" ? "#FFFFFF" : baseRankInfo.color, textShadow: "0 2px 10px rgba(0,0,0,0.5)" }}>
                    Top {finalPercent}%
                </div>
            </div>

            {/* Rank Label */}
            <div style={{ display: "flex", flexDirection: "column", position: "relative", zIndex: 2 }}>
                <div style={{ display: "flex", fontSize: 100, fontWeight: 950, lineHeight: 1, letterSpacing: -3 }}>{baseRankInfo.label}</div>
                <div style={{ display: "flex", fontSize: 32, fontWeight: 600, color: "#BB86FC", marginTop: 16 }}>Based on your onchain activity.</div>
            </div>
            
            {/* Progress Bar */}
            <div style={{ display: "flex", marginTop: 48, width: "100%", height: 20, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.15)", overflow: "hidden", position: "relative", zIndex: 2 }}>
                <div style={{ display: "flex", width: `${Math.max(5, 100 - percentNumber)}%`, height: "100%", backgroundColor: baseRankInfo.color }} />
            </div>
            
            {/* Decorative Image (NO GLOW/DROP-SHADOW to avoid artifacts) */}
            {rankIconImg && (
                <div style={{ position: "absolute", right: -40, bottom: -60, width: 450, height: 450, display: "flex", opacity: 0.6, transform: "rotate(-15deg)" }}>
                    <img src={rankIconImg} width={450} height={450} alt="Rank Icon" />
                </div>
            )}
        </div>

        {/* === STATS GRID (2x2) === */}
        <div style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1, position: "relative", zIndex: 10 }}>
            {[[{ icon: txIcon, label: "Transactions", value: stats.tx, color: "#6200EE" }, { icon: nftIcon, label: "Collected NFTs", value: stats.nfts, color: "#BB86FC" }],
              [{ icon: tokenIcon, label: "Tokens Held", value: stats.tokens, color: "#6200EE" }, { icon: contractIcon, label: "Contracts", value: stats.contracts, color: "#6200EE" }]].map((row, i) => (
                <div key={i} style={{ display: "flex", flex: 1, gap: 24 }}>
                    {row.map((card, j) => (
                        <div key={j} style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", borderRadius: 32, padding: 40, ...glassStyle, position: "relative", overflow: "hidden" }}>
                            <div style={{ display: "flex", alignItems: "center", marginBottom: 20, position: "relative", zIndex: 2 }}>
                                {card.icon && <img src={card.icon} width={42} height={42} alt="Icon" />}
                                <div style={{ display: "flex", marginLeft: 16, fontSize: 20, fontWeight: 900, textTransform: "uppercase", color: card.color, letterSpacing: 1.5 }}>{card.label}</div>
                            </div>
                            <div style={{ display: "flex", fontSize: 80, fontWeight: 950, letterSpacing: -2, lineHeight: 1, position: "relative", zIndex: 2 }}>{formatInt(card.value)}</div>
                            {/* Decorative Background Icon */}
                            {card.icon && <div style={{ position: "absolute", right: -20, bottom: -20, width: 180, height: 180, opacity: 0.08, transform: "rotate(-10deg)", display: "flex" }}><img src={card.icon} width={180} height={180} alt="bg" /></div>}
                        </div>
                    ))}
                </div>
            ))}
        </div>

        {/* === FOOTER === */}
        <div style={{ position: "relative", zIndex: 10, marginTop: 40, display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 30, borderTop: "2px solid rgba(255,255,255,0.1)" }}>
          <div style={{ display: "flex", fontSize: 28, fontWeight: 700, color: "rgba(255,255,255,0.8)" }}>ink-wrapped.vercel.app</div>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <div style={{ height: 32, width: 32, borderRadius: 16, background: '#6200EE', display: 'flex' }}></div>
              <div style={{ display: "flex", fontSize: 32, fontWeight: 900, color: "#FFFFFF" }}>Ink onchain</div>
          </div>
        </div>
      </div>
    ),
    { width: W, height: H, fonts: [{ name: "Inter", data: fontRegular, style: "normal", weight: 400 }, { name: "Inter", data: fontBold, style: "normal", weight: 700 }, { name: "Inter", data: fontBlack, style: "normal", weight: 900 }] }
  );
}