"use client";

import React from "react";
import Image from "next/image";
import { Typography } from "@inkonchain/ink-kit";

// --- INTERFACE ---
interface SlideProps {
  address: string;
}

export default function Slide1({ address }: SlideProps) {
  const year = 2025;

  return (
    <div
      className="s1"
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        overflow: "hidden",
        display: "grid",
        placeItems: "center",
        isolation: "isolate",
        backgroundColor: "var(--black)", // Fallback
      }}
    >
      <style>{`
        /* =========================================
           1. CSS VARIABLES (STRICT INK MONOCHROME)
           ========================================= */
        :root {
           /* Neutrals */
          --black: #000000;
          --white: #FFFFFF;

          /* Ink Palette */
          --purple-200: #BB86FC; /* Accent / Subtitles */
          --purple-500: #6200EE; /* Brand / Glows */
          --purple-700: #3700B3; /* Deep Depth */
        }

        .s1 {
          /* Animation Configuration */
          --T: 6s; /* Total duration */
          background-color: var(--black);
          color: var(--white);
        }

        /* =========================================
           2. ANIMATIONS (KEYFRAMES)
           ========================================= */

        /* SCENE 1: LOGO (Scale Down & Sharpen -> Blur Out) */
        @keyframes s1LogoAnim {
          0% {
            opacity: 0;
            transform: scale(4); /* Start massive */
            filter: blur(0px) drop-shadow(0 0 0 transparent);
          }
          15% {
            opacity: 1;
            transform: scale(1); /* Sharp and centered */
            /* Glow: Purple 500 (Brand) */
            filter: blur(0px) drop-shadow(0 0 30px var(--purple-500)); 
          }
          20% {
            transform: scale(1);
            /* Transition to background blur with Deep Shadow (Purple 700) */
            filter: blur(12px) drop-shadow(0 0 50px var(--purple-700)); 
            opacity: 0.6;
          }
          40% {
            opacity: 0.6;
            filter: blur(12px) drop-shadow(0 0 50px var(--purple-700));
          }
          45% { opacity: 0; }
          100% { opacity: 0; }
        }

        /* SCENE 1: TEXT (Fade In over Blurred Logo) */
        @keyframes s1TextAnim {
          0%, 18% { opacity: 0; transform: scale(0.9); }
          25% { opacity: 1; transform: scale(1); }
          40% { opacity: 1; }
          45% { opacity: 0; }
          100% { opacity: 0; }
        }

        /* SCENE 2: BOTTOM LOGO (Rising from Ink) */
        @keyframes s2LogoBottomAnim {
          0%, 45% { 
            opacity: 0; 
            transform: translateY(100%); 
          }
          55% { 
            opacity: 1; 
            /* Rises but stays partially cut off */
            transform: translateY(40%); 
          }
          95% { 
            opacity: 1; 
            transform: translateY(40%);
          }
          100% { opacity: 0; }
        }

        /* SCENE 2: TOP TEXT (Slide Down) */
        @keyframes s2TextTopAnim {
          0%, 45% { opacity: 0; transform: translateY(-20px); }
          55% { opacity: 1; transform: translateY(0); }
          95% { opacity: 1; }
          100% { opacity: 0; }
        }

        /* GLOBAL: FADE TO BLACK (Transition to next slide) */
        @keyframes fadeToBlack {
          0%, 90% { background-color: transparent; }
          100% { background-color: var(--black); }
        }

        /* =========================================
           3. UTILITIES
           ========================================= */
        
        /* Gradient Text using Purple 200 */
        .tGradient {
          background: linear-gradient(135deg, var(--white) 20%, var(--purple-200) 100%);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
        }

        /* Responsive Logo Container */
        .logo-container-center {
          width: min(60%, 220px); /* Responsive but capped size */
          animation: s1LogoAnim var(--T) cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
        }

        .logo-container-bottom {
           width: min(80%, 300px);
           animation: s2LogoBottomAnim var(--T) cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
           opacity: 0;
           /* Deep Glow */
           filter: drop-shadow(0 0 40px var(--purple-500));
        }

      `}</style>

      {/* =========================================
          LAYER 1: SCENE 1 (Centered Intro)
          ========================================= */}
      <div 
        style={{ 
          position: "absolute", inset: 0, 
          display: "grid", placeItems: "center", 
          zIndex: 2,
          pointerEvents: "none"
        }}
      >
        {/* Animated Logo */}
        <div className="logo-container-center" style={{ gridArea: "1 / 1" }}>
           <Image
            src="/ink-logo-purple-icon.png"
            alt="Ink Logo"
            width={500} height={500}
            style={{ width: "100%", height: "auto" }}
            priority
          />
        </div>

        {/* Text Overlay */}
        <div style={{ 
          gridArea: "1 / 1",
          zIndex: 10,
          textAlign: "center",
          animation: "s1TextAnim var(--T) ease-out forwards",
          padding: "0 20px"
        }}>
          <Typography 
            variant="display-2" 
            style={{ 
              color: "var(--white)", 
              fontSize: 'clamp(2.5rem, 8vw, 4rem)', /* Responsive Font */
              lineHeight: 1, 
              textShadow: '0 4px 20px rgba(0,0,0,0.5)' 
            }}
          >
            Ink Rewind
          </Typography>
          
          <Typography 
            variant="h3" 
            className="tGradient" 
            style={{ marginTop: 8 }}
          >
            {year}
          </Typography>
        </div>
      </div>

      {/* =========================================
          LAYER 2: SCENE 2 (Split View)
          ========================================= */}
      <div 
        style={{ 
          position: "absolute", inset: 0, 
          display: "flex", flexDirection: "column", justifyContent: "space-between", 
          zIndex: 3,
          pointerEvents: "none"
        }}
      >
        {/* Top Text Group */}
        <div style={{ 
          textAlign: "center", 
          marginTop: "15vh", /* Responsive spacing */
          animation: "s2TextTopAnim var(--T) ease-out forwards",
          opacity: 0,
          padding: "0 20px"
        }}>
           <Typography 
             variant="display-2" 
             style={{ 
               color: "var(--white)", 
               fontSize: 'clamp(2rem, 6vw, 3rem)' 
             }}
            >
             {year} is ending.
           </Typography>
           
           <Typography 
             variant="body-2-regular" 
             style={{ 
               /* STRICT: Purple 200 for secondary text */
               color: "var(--purple-200)", 
               marginTop: "8px",
               fontSize: "1.1rem"
             }}
            >
             Your onchain story is ready.
           </Typography>
        </div>

        {/* Bottom Rising Logo */}
        <div style={{ 
          width: "100%", 
          display: "flex", justifyContent: "center",
          overflow: "hidden",
          paddingBottom: 0
        }}>
           <div className="logo-container-bottom">
              <Image
                src="/ink-logo-purple-icon.png"
                alt="Ink Logo"
                width={600} height={600}
                style={{ width: "100%", height: "auto" }}
              />
           </div>
        </div>
      </div>

      {/* =========================================
          LAYER 3: GLOBAL FADE OUT
          ========================================= */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute", inset: 0, zIndex: 20,
          animation: "fadeToBlack var(--T) linear forwards",
        }}
      />
    </div>
  );
}