"use client";

import React, { Suspense, useEffect, useMemo, useState, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { Typography } from "@inkonchain/ink-kit";
import { Download, X, Twitter, Loader2, Sparkles, CheckCircle, ExternalLink, PlusCircle, Link as LinkIcon } from "lucide-react";
import Header from "../../components/Header";

// Imports
import confetti from "canvas-confetti";
import { useAccount, useWriteContract, useWaitForTransactionReceipt, useReadContract } from "wagmi";

/* ========= SMART CONTRACT CONFIG ========= */
const NFT_CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_NFT_CONTRACT_ADDRESS as `0x${string}`;

const MINT_ABI = [
  {
    "inputs": [
      { "internalType": "address", "name": "to", "type": "address" },
      { "internalType": "string", "name": "uri", "type": "string" }
    ],
    "name": "mint",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [{ "internalType": "address", "name": "owner", "type": "address" }],
    "name": "balanceOf",
    "outputs": [{ "internalType": "uint256", "name": "", "type": "uint256" }],
    "stateMutability": "view",
    "type": "function"
  }
];

/* ========= UTILS ========= */
function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }
function formatInt(n: number) { return new Intl.NumberFormat("en-US").format(Math.max(0, Math.floor(n))); }
function shortAddr(a: string) { if (!a) return ""; return `${a.slice(0, 6)}…${a.slice(-4)}`; }

/**
 * Function to read CSV and find precise rank.
 */
function getPercentileFromCsv(csvText: string, userTxCount: number): string {
    const lines = csvText.split(/\r?\n/);
    const dataLines = lines.slice(1);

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

    // Sort by difficulty (High TX count first)
    tiers.sort((a, b) => b.minTx - a.minTx);

    for (let tier of tiers) {
        if (userTxCount >= tier.minTx) {
            return tier.percent;
        }
    }

    return "100";
}

/* ========= RANK LOGIC ========= */
const RANK_ASSETS = {
  crown: "/emoji/classic/activity/crown.png",
  flash: "/emoji/classic/activity/flash.png",
  fire: "/emoji/classic/activity/fire.png",
  sparkling: "/emoji/classic/activity/sparkling.png",
  compass: "/emoji/classic/activity/compass.png",
  plant: "/emoji/classic/activity/plant.png",
};

// Returns rank visuals strictly following Ink Monochrome palette
function getRankFromActivity(txCount: number) {
  if (txCount > 1000) return { label: "Whale", img: RANK_ASSETS.crown, color: "#6200EE", tier: "Diamond", textOnBadge: "#FFFFFF" };
  if (txCount > 500) return { label: "Power User", img: RANK_ASSETS.flash, color: "#BB86FC", tier: "Platinum", textOnBadge: "#3700B3" };
  if (txCount > 100) return { label: "Active", img: RANK_ASSETS.fire, color: "#BB86FC", tier: "Gold", textOnBadge: "#3700B3" };
  if (txCount > 50) return { label: "Regular", img: RANK_ASSETS.sparkling, color: "#3700B3", tier: "Silver", textOnBadge: "#FFFFFF" };
  if (txCount > 10) return { label: "Explorer", img: RANK_ASSETS.compass, color: "#3700B3", tier: "Bronze", textOnBadge: "#FFFFFF" };
  return { label: "Newcomer", img: RANK_ASSETS.plant, color: "#FFFFFF", tier: "Iron", textOnBadge: "#000000" };
}

/* ========= API CONSTANTS ========= */
const EXPLORER_API_V2 = "https://explorer.inkonchain.com/api/v2";
const EXPLORER_URL = "https://explorer.inkonchain.com";
const BASE_URL = "https://ink-wrapped.vercel.app";

function EndFallback() {
  return (
    <main style={{ minHeight: "100dvh", width: "100%", background: "#000", display: "grid", placeItems: "center" }}>
        <style>{`
            @keyframes spin { to { transform: rotate(360deg); } }
            .animate-spin { animation: spin 1s linear infinite; }
        `}</style>
      <Loader2 className="animate-spin" color="white" size={48} />
    </main>
  );
}

export default function EndPage() {
  return (
    <Suspense fallback={<EndFallback />}>
      <EndInner />
    </Suspense>
  );
}

function EndInner() {
  const sp = useSearchParams();
  const router = useRouter();

  // Wagmi Hooks
  const { address: userAddress } = useAccount();
  const { data: hash, isPending: isWalletLoading, writeContract, error: mintError } = useWriteContract();
  
  // Read Balance to check prior mints
  const { data: balance } = useReadContract({
    address: NFT_CONTRACT_ADDRESS,
    abi: MINT_ABI,
    functionName: 'balanceOf',
    args: userAddress ? [userAddress] : undefined,
    query: { enabled: !!userAddress }
  });

  const nftCount = Number(balance || 0);
  const hasAlreadyMinted = nftCount > 0;

  const { isLoading: isConfirming, isSuccess: isConfirmed } = useWaitForTransactionReceipt({
    hash,
  });

  const address = (sp.get("address") || "").trim();
  const year = Number(sp.get("year") || 2025);
  const y = Number.isFinite(year) ? year : 2025;

  // Refs & State
  const captureRef = useRef<HTMLElement>(null);
  const [stats, setStats] = useState({ contracts: 0, tx: 0, nfts: 0, tokens: 0 });
  const [loading, setLoading] = useState(true);
  const [animateBar, setAnimateBar] = useState(false);
  const [showModal, setShowModal] = useState(false);
  
  const [exactPercentile, setExactPercentile] = useState<string>("---");

  const [isDownloading, setIsDownloading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  
  const [v, setV] = useState({ contracts: 0, tx: 0, nfts: 0, tokens: 0 });
  
  // Memoized Rank Calculation
  const rank = useMemo(() => getRankFromActivity(stats.tx), [stats.tx]);

  const progressPercent = useMemo(() => {
      const p = parseFloat(exactPercentile);
      if (isNaN(p)) return 10;
      return clamp(100 - p, 5, 100);
  }, [exactPercentile]);

  // Generate Image URL for Social Sharing
  const ogImageUrl = useMemo(() => {
    if (!address) return "";
    const params = new URLSearchParams();
    params.set("address", address);
    params.set("year", y.toString());
    return `/api/og?${params.toString()}`;
  }, [address, y]);

  useEffect(() => {
    setImgLoaded(false);
  }, [ogImageUrl]);

  const shareText = `My Ink Wrapped 2025 ✍️\n\n🏆 Rank: Top ${exactPercentile}% (${rank.label})\n💸 ${formatInt(stats.tx)} Transactions\n📜 ${formatInt(stats.contracts)} Contracts\n💎 ${formatInt(stats.tokens)} Tokens\n🖼️ ${formatInt(stats.nfts)} NFTs\n\n#INK #InkWrapped #Airdrop\n\nCheck yours 👇`;
  const xHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(BASE_URL)}`;

  /* --- COPY LINK LOGIC --- */
  const [copied, setCopied] = useState(false);
  
  const copyLink = async () => {
    const shareUrl = BASE_URL;
    
    if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
            await navigator.clipboard.writeText(shareUrl);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
            return; 
        } catch (err) {
            console.warn("Clipboard API failed, trying fallback...", err);
        }
    }

    // Fallback for non-secure contexts
    try {
        const textArea = document.createElement("textarea");
        textArea.value = shareUrl;
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        textArea.setAttribute("readonly", "");
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        const successful = document.execCommand('copy');
        document.body.removeChild(textArea);
        
        if (successful) {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    } catch (err) {
        console.error("Fatal error copying link:", err);
    }
  };

  /* --- CONFETTI ON MINT --- */
  useEffect(() => {
    if (isConfirmed) {
        const duration = 3 * 1000;
        const animationEnd = Date.now() + duration;
        const defaults = { startVelocity: 30, spread: 360, ticks: 60, zIndex: 9999 };
        const random = (min: number, max: number) => Math.random() * (max - min) + min;

        const interval: any = setInterval(function() {
            const timeLeft = animationEnd - Date.now();
            if (timeLeft <= 0) {
                return clearInterval(interval);
            }
            const particleCount = 50 * (timeLeft / duration);
            confetti({ ...defaults, particleCount, origin: { x: random(0.1, 0.3), y: Math.random() - 0.2 } });
            confetti({ ...defaults, particleCount, origin: { x: random(0.7, 0.9), y: Math.random() - 0.2 } });
        }, 250);
    }
  }, [isConfirmed]);

  const getImageFile = async () => {
    try {
        if (ogImageUrl) {
            const res = await fetch(ogImageUrl);
            if (res.ok) {
                const blob = await res.blob();
                return new File([blob], "ink-wrapped.png", { type: "image/png" });
            }
        }
    } catch (e) { console.warn("API OG fetch failed", e); }
    return null;
  };

  const handleDownloadImage = async () => {
    try {
        setIsDownloading(true);
        const file = await getImageFile();
        if (file) {
            const url = URL.createObjectURL(file);
            const link = document.createElement("a");
            link.href = url;
            link.download = `ink-wrapped-${y}-${address.slice(0,6)}.png`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);
        }
    } catch (e) { console.error(e); } finally { setIsDownloading(false); }
  };

  const handleMint = async () => {
    if (!userAddress) return alert("Please connect your wallet first (top right button)!");
    if (isConfirmed) return; 

    setIsUploading(true);

    try {
        const imageFile = await getImageFile();
        if (!imageFile) throw new Error("Failed to generate image");

        const formData = new FormData();
        formData.append("file", imageFile);
        formData.append("address", address);

        // Upload metadata to IPFS via API route
        const res = await fetch("/api/mint-upload", {
            method: "POST",
            body: formData,
        });

        const data = await res.json();
        if (!data.tokenUri) throw new Error("Failed to upload metadata to IPFS");

        setIsUploading(false);

        // Execute Contract Write
        writeContract({
            address: NFT_CONTRACT_ADDRESS,
            abi: MINT_ABI,
            functionName: "mint",
            args: [userAddress, data.tokenUri],
        });

    } catch (error) {
        console.error("Minting error:", error);
        alert("Error during preparation. Check console.");
        setIsUploading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    const fetchRecap = async () => {
      if (!address) {
        if (isMounted) { setStats({ contracts: 0, tx: 0, nfts: 0, tokens: 0 }); setLoading(false); setAnimateBar(true); }
        return;
      }
      try {
        const [countersRes, erc20Res, nftRes, csvRes] = await Promise.all([
          fetch(`${EXPLORER_API_V2}/addresses/${address}/counters`),
          fetch(`${EXPLORER_API_V2}/addresses/${address}/tokens?type=ERC-20`),
          fetch(`${EXPLORER_API_V2}/addresses/${address}/tokens?type=ERC-721,ERC-1155`),
          fetch("/table.csv")
        ]);

        const countersData = await countersRes.json();
        const erc20Data = await erc20Res.json();
        const nftData = await nftRes.json();
        const csvText = await csvRes.text();

        const txCount = parseInt(countersData?.transactions_count || "0", 10);
        const tokensCount = Array.isArray(erc20Data?.items) ? erc20Data.items.length : 0;
        let totalNfts = 0;
        if (Array.isArray(nftData?.items)) {
          totalNfts = nftData.items.reduce((acc: any, item: any) => acc + Number(item?.value ?? item?.amount ?? 0), 0);
        }
        const validationCount = parseInt(countersData?.validations_count || "0", 10);
        
        if (isMounted) {
          setStats({
            contracts: Math.max(0, validationCount > 0 ? validationCount : Math.floor(txCount * 0.3)),
            tx: Math.max(0, txCount),
            nfts: Math.max(0, Math.floor(totalNfts)),
            tokens: Math.max(0, tokensCount),
          });

          const percentile = getPercentileFromCsv(csvText, txCount);
          setExactPercentile(percentile);
        }
      } catch {
        if (isMounted) setStats({ contracts: 0, tx: 0, nfts: 0, tokens: 0 });
      } finally {
        if (isMounted) { setLoading(false); setTimeout(() => setAnimateBar(true), 250); }
      }
    };
    fetchRecap();
    return () => { isMounted = false; };
  }, [address]);

  // Smooth Counter Animation
  useEffect(() => {
    if (loading) return;
    let raf = 0;
    const start = performance.now();
    const duration = 1100;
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

  const getButtonText = () => {
    if (isConfirmed) return "Minted! 🎉";
    if (isConfirming) return "Confirming...";
    if (isWalletLoading) return "Check Wallet...";
    if (isUploading) return "Generating IPFS...";
    if (hasAlreadyMinted) return "Mint Another"; 
    return "Mint as NFT";
  };

  const isButtonDisabled = isUploading || isWalletLoading || isConfirming || isConfirmed;

  return (
    <main className="ink:bg-background-dark ink:text-text-on-primary"
      style={{ 
        minHeight: "100dvh", 
        width: "100%", 
        maxWidth: "100vw",
        background: "#000000", 
        position: "relative", 
        overflowX: "hidden",
        display: "flex", 
        flexDirection: "column",
        alignItems: "center"
      }}>
      
      <Header />

      <style>{`
        /* =========================================
           1. CSS VARIABLES (INK MONOCHROME)
           ========================================= */
        :root {
          /* Neutrals */
          --white: #FFFFFF;
          --black: #000000;

          /* Palette */
          --p-200: #BB86FC; /* Light / Accent */
          --p-500: #6200EE; /* Primary / Brand */
          --p-700: #3700B3; /* Dark / Depth */
          
          /* Special */
          --gold-start:#FFD700; --gold-end:#FFA500;
          --success: #00E676;
          --ease-out:cubic-bezier(0.16,1,0.3,1);
        }

        /* Loading Spinner */
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .animate-spin { animation: spin 1s linear infinite; }

        /* Fade Up */
        @keyframes fadeInUp { from { opacity:0; transform:translateY(14px);} to { opacity:1; transform:translateY(0);} }
        
        /* Background Glow Pulse */
        @keyframes pulseGlow { 0%,100% { opacity:.35; transform:translate(-50%,-50%) scale(1);} 50% { opacity:.65; transform:translate(-50%,-50%) scale(1.22);} }
        
        .bgGlow { position:fixed; inset:0; pointer-events:none; filter: blur(40px); background: radial-gradient(circle at 30% 25%, rgba(98,0,238,0.22), transparent 55%), radial-gradient(circle at 70% 70%, rgba(55,0,179,0.18), transparent 60%); z-index: 0; }
        
        /* --- LAYOUT --- */
        .wrap { 
            position:relative; 
            z-index:2; 
            width:100%; 
            min-height: 100dvh; 
            padding-top: 110px; 
            padding-bottom: 60px;
            padding-left: 20px;
            padding-right: 20px;
            display:flex; 
            justify-content:center;
            align-items: flex-start; 
            box-sizing: border-box; 
        }

        .container { 
            width:100%; 
            max-width: 1200px; 
            display:flex; 
            flex-direction: column; 
            gap: 24px; 
        }
        
        @media (min-width: 980px) { 
            .container { 
                display: grid; 
                grid-template-columns: 1.25fr 0.75fr; 
                align-items: start !important; 
                align-content: start !important;
                gap: 40px; 
            } 
            .wrap { 
                padding-top: 110px; 
                padding-left: 40px; 
                padding-right: 40px; 
            } 
            .actionsPanel { 
                order: 0 !important; 
                position: sticky; 
                top: 120px; 
                align-self: start !important;
                margin-top: 0 !important;
            } 
        }
        
        .actionsPanel { order: -1; }

        /* --- CARDS & PANELS --- */
        .panel { 
            border-radius: 28px; 
            padding: clamp(16px, 2.2vw, 24px); 
            background: rgba(55, 0, 179, 0.18); 
            border: 1px solid rgba(187, 134, 252, 0.22); 
            backdrop-filter: blur(10px); 
            overflow:hidden; 
            position:relative; 
        }
        
        .panelGlow { position:absolute; top:50%; left:50%; width: 340px; height: 340px; border-radius: 999px; background: radial-gradient(circle, rgba(187,134,252,0.22), rgba(98,0,238,0.10), transparent 65%); filter: blur(50px); animation: pulseGlow 5.2s ease-in-out infinite; pointer-events:none; }
        .contentZ { position:relative; z-index:2; }
        
        .rankCard { margin-top: 14px; border-radius: 26px; padding: 22px; border: 1px solid rgba(187,134,252,0.25); background: linear-gradient(135deg, rgba(98,0,238,0.16), rgba(0,0,0,0)); overflow:hidden; position:relative; }
        .rankBarTrack { width:100%; height: 8px; border-radius: 999px; background: rgba(0,0,0,0.35); overflow:hidden; margin-top: 18px; }
        .rankBarFill { height:100%; width: 0%; transition: width 1.4s cubic-bezier(0.22,1,0.36,1); border-radius: 999px; }
        
        .grid { display:grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 16px; }
        
        .statCard { min-height: 100px; border-radius: 22px; padding: 16px; background: rgba(55, 0, 179, 0.16); border: 1px solid rgba(187, 134, 252, 0.14); backdrop-filter: blur(8px); position:relative; overflow:hidden; display: flex; flex-direction: column; justify-content: center; }
        
        .value { font-size: clamp(1.8rem, 4vw, 2.6rem); font-weight: 900; line-height: 1.1; margin-top: 6px; color: var(--white); }
        .label { color: var(--p-500); text-transform: uppercase; letter-spacing: .12em; font-weight: 900; font-size: .75rem; }
        
        .skel { background: rgba(187,134,252,0.10); border-radius: 8px; height: 32px; width: 65%; animation: skpulse 1.35s infinite; margin-top: 6px; }
        @keyframes skpulse { 0% { opacity:.25;} 50% { opacity:.6;} 100% { opacity:.25;} }
        
        /* --- BUTTONS --- */
        .btnRow { display:flex; flex-direction: column; gap: 12px; margin-top: 24px; }
        .btnBase { height: 56px; border-radius: 16px; padding: 0 18px; font-weight: 900; font-size: 16px; display:flex; align-items:center; justify-content:center; gap: 10px; text-decoration:none; cursor:pointer; transition: all .2s ease; width: 100%; border:none; outline:none; }
        
        .btnPrimary { background: var(--p-500); color: var(--white); box-shadow: 0 10px 30px rgba(98,0,238,0.35); }
        .btnPrimary:hover { background: var(--p-700); transform: translateY(-2px); box-shadow: 0 14px 40px rgba(98,0,238,0.50); }
        
        .btnOutline { background: transparent; color: var(--p-200); border: 1px solid rgba(187,134,252,0.55); }
        .btnOutline:hover { border-color: rgba(187,134,252,0.85); background: rgba(187,134,252,0.05); transform: translateY(-1px); }
        
        .btnCopied { border-color: var(--success) !important; color: var(--success) !important; background: rgba(0, 230, 118, 0.1) !important; transform: scale(0.98); }

        .btnGold { background: linear-gradient(135deg, var(--gold-start), var(--gold-end)); color: #3e2700; box-shadow: 0 10px 30px rgba(255, 215, 0, 0.25); position: relative; overflow: hidden; }
        .btnGold:hover { transform: translateY(-2px); box-shadow: 0 14px 40px rgba(255, 215, 0, 0.40); filter: brightness(1.05); }
        .btnGold:disabled { opacity: 0.7; cursor: not-allowed; transform: none; box-shadow: none; filter: grayscale(0.2); }
        
        /* --- MODAL --- */
        .modalOverlay { position: fixed; inset: 0; z-index: 999; background: rgba(0,0,0,0.85); backdrop-filter: blur(12px); display: flex; align-items: center; justify-content: center; padding: 20px; animation: fadeInUp 0.3s ease-out; }
        .modalInner { width: 100%; max-width: 400px; background: #000; border: 1px solid rgba(187,134,252,0.3); border-radius: 24px; padding: 24px; position: relative; box-shadow: 0 0 50px rgba(98,0,238,0.25); }
        .closeBtn { position: absolute; top: 16px; right: 16px; color: var(--p-200); background: rgba(255,255,255,0.05); border-radius: 50%; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; cursor: pointer; border: none; }
        .previewContainer { aspect-ratio: 4/5; width: 100%; border-radius: 16px; overflow: hidden; position: relative; border: 1px solid rgba(187,134,252,0.2); margin-bottom: 20px; background: #111; }
        
        .explorerLink { display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--p-200); font-size: 14px; font-weight: 700; text-decoration: none; margin-top: 8px; transition: color 0.2s; }
        .explorerLink:hover { color: var(--white); text-decoration: underline; }
        
        .mintAlert { background: rgba(98,0,238,0.15); border: 1px solid var(--p-500); color: var(--p-200); padding: 12px; border-radius: 12px; font-size: 13px; text-align: center; margin-top: 8px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 6px; }
      `}</style>
      
      <div className="bgGlow" aria-hidden />

      <div className="wrap">
        <div className="container">
          
          {/* LEFT: RECAP (CAPTURE ZONE) */}
          <section className="panel" ref={captureRef} style={{ animation: "fadeInUp .8s var(--ease-out) .06s both" }}>
            <div className="panelGlow" aria-hidden />
            <div className="contentZ">
              <div style={{ textAlign: "center", marginBottom: 20 }}>
                <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "2px", color: "#BB86FC" }}>Final Recap</Typography>
                <Typography variant="display-2" style={{ marginTop: 10, fontWeight: 900, color: "#FFFFFF", fontSize: "clamp(2.1rem, 4.8vw, 3.4rem)", letterSpacing: "-1px", lineHeight: 1.05, textShadow: "0 10px 30px rgba(0,0,0,0.55)" }}>Ink Wrapped {y}</Typography>
                <Typography variant="body-1" style={{ marginTop: 10, color: "#BB86FC", opacity: 0.95 }}>{address ? `Wallet: ${shortAddr(address)}` : "No wallet detected."}</Typography>
              </div>

              <div className="rankCard" style={{ borderColor: `${rank.color}55`, background: `linear-gradient(135deg, ${rank.color}22, rgba(0,0,0,0))` }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div>
                    <Typography variant="caption-1-bold" style={{ color: "#6200EE", textTransform: "uppercase" }}>Global Rank</Typography>
                    <div style={{ marginTop: 4 }}>
                        {loading ? (
                            <div className="skel" style={{width: 100, height: 32}} />
                        ) : (
                            <Typography variant="h2" style={{ color: "#FFFFFF", fontWeight: 900, fontSize: "1.8rem" }}>
                                Top {exactPercentile}%
                            </Typography>
                        )}
                    </div>
                  </div>
                  <div style={{ background: rank.color, padding: "4px 10px", borderRadius: 8 }}>
                    <Typography variant="caption-2-bold" style={{ color: rank.textOnBadge }}>{rank.tier}</Typography>
                  </div>
                </div>
                
                <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: 24, gap: 12 }}>
                  <div>
                    <Typography variant="display-2" style={{ fontWeight: 900, color: "#FFFFFF", fontSize: "clamp(2rem, 5vw, 2.8rem)", lineHeight: 1 }}>
                        {rank.label}
                    </Typography>
                    <Typography variant="body-2-regular" style={{ color: "#BB86FC", marginTop: 8, fontSize: "0.85rem" }}>Based on your activity.</Typography>
                  </div>
                  <div style={{ width: 100, height: 100, position: "relative", opacity: 0.9, transform: "rotate(-12deg)", filter: `drop-shadow(0 0 30px ${rank.color})`, flex: "0 0 auto" }}>
                    <Image src={rank.img} alt={rank.label} fill style={{ objectFit: "contain" }} />
                  </div>
                </div>

                <div className="rankBarTrack">
                  <div className="rankBarFill" style={{ width: animateBar && !loading ? `${progressPercent}%` : "0%", background: rank.color }} />
                </div>
              </div>

              <div className="grid" style={{ animation: "fadeInUp .8s var(--ease-out) .16s both" }}>
                <div className="statCard">
                  <Typography className="label" variant="caption-1-bold">Transactions</Typography>
                  {loading ? <div className="skel" /> : <div className="value">{formatInt(v.tx)}</div>}
                </div>
                <div className="statCard">
                  <Typography className="label" variant="caption-1-bold">NFTs</Typography>
                  {loading ? <div className="skel" style={{ width: "55%" }} /> : <div className="value" style={{ color: "#BB86FC" }}>{formatInt(v.nfts)}</div>}
                </div>
                <div className="statCard">
                  <Typography className="label" variant="caption-1-bold">Tokens</Typography>
                  {loading ? <div className="skel" style={{ width: "50%" }} /> : <div className="value">{formatInt(v.tokens)}</div>}
                </div>
                <div className="statCard">
                  <Typography className="label" variant="caption-1-bold">Contracts</Typography>
                  {loading ? <div className="skel" style={{ width: "58%" }} /> : <div className="value">{formatInt(v.contracts)}</div>}
                </div>
              </div>
            </div>
          </section>

          {/* RIGHT: ACTIONS PANEL */}
          <aside className="panel actionsPanel" style={{ animation: "fadeInUp .8s var(--ease-out) .10s both", height: "fit-content" }}>
            <div className="panelGlow" aria-hidden />
            <div className="contentZ">
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <div style={{ width: 64, height: 64, borderRadius: 16, background: "rgba(0,0,0,0.35)", border: "1px solid rgba(187,134,252,0.25)", display: "grid", placeItems: "center", boxShadow: "0 10px 30px rgba(55,0,179,0.35)", flex: "0 0 auto" }}>
                  <Image src="/ink-logo-purple-icon.png" alt="Ink" width={48} height={48} style={{ objectFit: "contain" }} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="caption-2-bold" style={{ textTransform: "uppercase", letterSpacing: "2px", color: "#6200EE", fontWeight: 900 }}>Share</Typography>
                  <Typography variant="h3" style={{ marginTop: 4, fontWeight: 900, color: "#FFFFFF", lineHeight: 1.1 }}>Ink Wrapped</Typography>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 24 }}>
                
                {/* COPY LINK */}
                <button 
                    className={`btnBase btnOutline ${copied ? 'btnCopied' : ''}`} 
                    style={{ height: 50, fontSize: 15 }} 
                    onClick={copyLink}
                >
                    {copied ? <CheckCircle size={18} /> : <LinkIcon size={18} />}
                    {copied ? "Copied!" : "Copy Link"}
                </button>

                <button className="btnBase btnOutline" style={{ height: 50, fontSize: 15 }} onClick={() => router.push("/")}>
                    New Search
                </button>
              </div>

              <div className="btnRow">
                <a href={xHref} target="_blank" rel="noreferrer" className="btnBase btnPrimary">
                  <Twitter size={20} fill="white" />
                  Share on X
                </a>

                <button className="btnBase btnOutline" onClick={() => setShowModal(true)}>
                  <Download size={20} />
                  Download Image
                </button>

                <button 
                    className="btnBase btnGold" 
                    type="button" 
                    onClick={handleMint}
                    disabled={isButtonDisabled}
                >
                  {isButtonDisabled && !isConfirmed ? <Loader2 className="animate-spin" size={20} /> : (isConfirmed ? <CheckCircle size={20} /> : (hasAlreadyMinted ? <PlusCircle size={20} /> : <Sparkles size={20} />))}
                  {getButtonText()}
                </button>
                
                {isConfirmed && hash && (
                    <a 
                        href={`${EXPLORER_URL}/tx/${hash}`} 
                        target="_blank" 
                        rel="noreferrer"
                        className="explorerLink"
                    >
                        View transaction <ExternalLink size={14}/>
                    </a>
                )}

                {hasAlreadyMinted && !isConfirmed && (
                    <div className="mintAlert">
                        You own {nftCount} of these! You can mint more. 🟣
                    </div>
                )}
                
                {mintError && <div style={{color: 'red', fontSize: 12, textAlign: 'center'}}>Transaction Failed</div>}
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* --- PREVIEW MODAL --- */}
      {showModal && (
        <div className="modalOverlay" onClick={() => setShowModal(false)}>
          <div className="modalInner" onClick={(e) => e.stopPropagation()}>
            <button className="closeBtn" onClick={() => setShowModal(false)}><X size={18} /></button>
            <Typography variant="h3" style={{ color: "white", textAlign: "center", marginBottom: "4px", fontWeight: 900 }}>Share Your Stats</Typography>
            <Typography variant="body-2-regular" style={{ color: "#BB86FC", textAlign: "center", marginBottom: "20px" }}>Show the world your Ink journey.</Typography>

            <div className="previewContainer">
                {!imgLoaded && (
                    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", zIndex: 10 }}>
                        <Loader2 className="animate-spin" color="#BB86FC" size={40} />
                    </div>
                )}

                {ogImageUrl && (
                  <Image 
                    src={ogImageUrl} 
                    alt="Wrapped Preview" 
                    fill 
                    unoptimized 
                    className="object-cover" 
                    style={{ opacity: imgLoaded ? 1 : 0, transition: 'opacity 0.3s' }} 
                    onLoad={() => setImgLoaded(true)}
                  />
                )}
            </div>

            <button className="btnBase btnOutline" onClick={handleDownloadImage} disabled={isDownloading}>
              {isDownloading ? <Loader2 size={18} className="animate-spin mr-2"/> : <Download size={18} style={{ marginRight: 8 }} />}
              {isDownloading ? "Downloading..." : "Save Image"}
            </button>
          </div>
        </div>
      )}

      {/* --- PRELOADER (HIDDEN) --- */}
      {ogImageUrl && (
        <div style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', width: 1, height: 1, overflow: 'hidden', zIndex: -1 }}>
            <img src={ogImageUrl} alt="" aria-hidden="true" />
        </div>
      )}
    </main>
  );
}