"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { Wallet } from "lucide-react";
import { useWeb3Modal } from "@web3modal/wagmi/react";
import { useAccount } from "wagmi";

export default function Header() {
  const { open } = useWeb3Modal();
  const { address, isConnected } = useAccount();
  const [mounted, setMounted] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  // Handle hydration and scroll listener
  useEffect(() => {
    setMounted(true);
    const handleScroll = () => {
      // UPDATE: Threshold increased to 50px to avoid jumpiness at the very top
      setIsScrolled(window.scrollY > 50);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Helper to shorten wallet address
  const shortAddr = (a: string) => {
    if (!a) return "";
    return `${a.slice(0, 6)}…${a.slice(-4)}`;
  };

  return (
    <>
      <style jsx global>{`
        @import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;700;900&display=swap");
        
        .ink-header-container {
          font-family: "Inter", sans-serif;
          position: fixed;
          z-index: 50;
          display: flex;
          align-items: center;
          justify-content: space-between;
          
          /* UPDATE: Slower duration (0.7s) and smoother curve (ease-in-out) */
          /* cubic-bezier(0.4, 0, 0.2, 1) is the standard "Material Design" smooth curve */
          transition: all 0.7s cubic-bezier(0.4, 0, 0.2, 1);
          
          /* Stable Centering */
          left: 0;
          right: 0;
          margin-left: auto;
          margin-right: auto;
        }

        /* --- LOGO SIZING --- */
        .logo-wrapper {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.7s ease;
        }
        
        /* Mobile Default: Smaller Logo */
        .logo-img {
          width: 32px;
          height: 32px;
          position: relative;
        }

        /* Desktop: Standard Logo */
        @media (min-width: 640px) {
          .logo-img {
            width: 40px;
            height: 40px;
          }
        }

        /* --- BRAND TEXT --- */
        .brand-text {
          display: none;
          flex-direction: column;
          margin-left: 12px;
          transition: opacity 0.5s ease;
        }
        
        @media (min-width: 640px) {
          .brand-text {
            display: flex;
          }
        }

        /* --- CONNECT BUTTON --- */
        .connect-btn {
          height: 40px;
          padding: 0 16px;
          border-radius: 99px;
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 14px;
          font-weight: 800;
          transition: all 0.3s ease;
          border: none;
        }
        
        @media (min-width: 640px) {
          .connect-btn {
            height: 44px;
            padding: 0 20px;
            font-size: 15px;
          }
        }
      `}</style>

      <header
        className="ink-header-container"
        style={{
          // --- POSITIONING ---
          top: isScrolled ? "20px" : "0px",
          
          // --- WIDTH TRANSITION ---
          // Using percentages ensures a smooth fluid transition
          width: isScrolled ? "90%" : "100%",
          maxWidth: isScrolled ? "1200px" : "100%",
          
          // --- HEIGHT ---
          height: isScrolled ? "64px" : "80px",
          
          padding: isScrolled ? "0 24px" : "0 32px",
          
          // --- VISUAL STYLE ---
          backgroundColor: isScrolled ? "rgba(10, 10, 10, 0.85)" : "transparent",
          backdropFilter: isScrolled ? "blur(16px)" : "none",
          
          border: isScrolled ? "1px solid rgba(187, 134, 252, 0.15)" : "1px solid transparent",
          borderBottom: isScrolled ? "1px solid rgba(187, 134, 252, 0.15)" : "1px solid rgba(255, 255, 255, 0.0)",
          
          borderRadius: isScrolled ? "24px" : "0px",
          boxShadow: isScrolled ? "0 10px 40px rgba(0,0,0,0.5)" : "none",
        }}
      >
        {/* --- LEFT SIDE: LOGO & BRAND --- */}
        <Link
          href="/"
          style={{
            textDecoration: "none",
            display: "flex",
            alignItems: "center",
          }}
        >
          <div className="logo-wrapper">
            <div className="logo-img">
                <Image
                src="/ink-logo-purple-icon.png"
                alt="Ink Logo"
                fill
                style={{ objectFit: "contain", filter: "drop-shadow(0 0 10px rgba(98, 0, 238, 0.4))" }}
                />
            </div>
          </div>

          <div 
            className="brand-text" 
            style={{ 
              // Fade out text slightly on scroll to reduce visual noise (optional)
              opacity: isScrolled ? 0.9 : 1 
            }}
          >
            <span style={{ fontSize: "18px", fontWeight: 900, color: "#FFFFFF", lineHeight: 1 }}>
              Ink Wrapped
            </span>
            <span style={{ fontSize: "11px", color: "#BB86FC", fontWeight: 700, letterSpacing: "1px", textTransform: "uppercase" }}>
              2025
            </span>
          </div>
        </Link>

        {/* --- RIGHT SIDE: CONNECT BUTTON --- */}
        <button
          className="connect-btn"
          onClick={() => open()}
          style={{
            backgroundColor: mounted && isConnected ? "rgba(255,255,255,0.08)" : "#6200EE",
            color: "#FFFFFF",
            border: mounted && isConnected ? "1px solid rgba(187,134,252,0.3)" : "none",
            boxShadow: mounted && isConnected ? "none" : "0 4px 20px rgba(98,0,238,0.3)",
          }}
          onMouseEnter={(e) => {
            if (!isConnected) {
                e.currentTarget.style.backgroundColor = "#3700B3";
                e.currentTarget.style.transform = "translateY(-1px)";
            } else {
                e.currentTarget.style.borderColor = "#BB86FC";
                e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.12)";
            }
          }}
          onMouseLeave={(e) => {
            if (!isConnected) {
                e.currentTarget.style.backgroundColor = "#6200EE";
                e.currentTarget.style.transform = "translateY(0)";
            } else {
                e.currentTarget.style.borderColor = "rgba(187,134,252,0.3)";
                e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.08)";
            }
          }}
        >
          {mounted && isConnected ? (
            <>
              <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#00E076", boxShadow: "0 0 8px #00E076" }} />
              <span style={{ fontFamily: "monospace", letterSpacing: "0.5px" }}>
                {address ? shortAddr(address) : "Connected"}
              </span>
            </>
          ) : (
            <>
              <Wallet size={16} strokeWidth={2.5} />
              <span>Connect</span>
            </>
          )}
        </button>
      </header>
    </>
  );
}