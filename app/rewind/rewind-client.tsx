"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ethers } from "ethers";
import { Input, Typography } from "@inkonchain/ink-kit";
import { ChevronLeft, ChevronRight, Loader2, Volume2, VolumeX } from "lucide-react";
import { bindStoryPlayer } from "./story-player.mjs";

// --- DYNAMIC SLIDE IMPORT LOGIC ---
type SlideComp = React.ComponentType<{ address: string }>;

interface SlideItem {
  label: string;
  Component: SlideComp;
}

const importAllSlides = (): SlideItem[] => {
  try {
    // @ts-ignore: Webpack specific context
    const context = require.context("./", false, /^.\/slide\d+\.tsx$/);

    return context
      .keys()
      .map((filename: string) => {
        const match = filename.match(/\d+/);
        const number = match ? parseInt(match[0], 10) : 0;
        return {
          filename,
          number,
          Component: context(filename).default as SlideComp,
        };
      })
      .sort((a: any, b: any) => a.number - b.number)
      .map((slide: any) => ({
        label: `Slide ${slide.number}`,
        Component: slide.Component,
      }));
  } catch (e) {
    console.warn("Dynamic imports failed.", e);
    return [];
  }
};

const DYNAMIC_SLIDES = importAllSlides();

// --- ENTRY POINT ---
export default function RewindClient() {
  return (
    <Suspense fallback={<FallbackScreen />}>
      <RewindPageInner />
    </Suspense>
  );
}

// --- LOADING SCREEN ---
function FallbackScreen() {
  return (
    <main
      style={{
        height: "100dvh",
        width: "100vw",
        display: "grid",
        placeItems: "center",
        background: "radial-gradient(ellipse at top, rgba(55, 0, 179, 0.25) 0%, #000000 80%)",
        color: "#FFFFFF",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        <Loader2 className="animate-spin" size={32} color="#BB86FC" />
        <Typography variant="body-1" style={{ opacity: 0.8 }}>
          Loading Ink Rewind...
        </Typography>
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } } .animate-spin { animation: spin 1s linear infinite; }`}</style>
    </main>
  );
}

// --- MAIN LOGIC ---
function RewindPageInner() {
  const router = useRouter();
  const sp = useSearchParams();

  const addressParam = (sp.get("address") || "").trim();
  const yearParam = (sp.get("year") || "2025").trim();

  const [address, setAddress] = useState(addressParam);
  const [currentStep, setCurrentStep] = useState(1);

  // --- AUDIO LOGIC ---
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio("/music.mp3");
      audioRef.current.loop = true;
      audioRef.current.volume = 0.5;
    }

    // Attempt Auto-Play immediately
    const playPromise = audioRef.current.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => setIsPlaying(true))
        .catch((e) => {
          console.log("Autoplay blocked (waiting for interaction).", e);
          setIsPlaying(false);
        });
    }

    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const toggleAudio = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play();
      setIsPlaying(true);
    }
  };

  useEffect(() => {
    setAddress(addressParam);
  }, [addressParam]);

  const hasValidAddress = !!addressParam && ethers.isAddress(addressParam);

  useEffect(() => {
    if (hasValidAddress) setCurrentStep(1);
    else setCurrentStep(0);
  }, [hasValidAddress]);

  const totalSlides = DYNAMIC_SLIDES.length;

  const handleNext = useCallback(() => {
    if (currentStep >= totalSlides) {
      router.push(`/rewind/end?address=${encodeURIComponent(addressParam)}&year=${encodeURIComponent(yearParam)}`);
      return;
    }
    setCurrentStep((s) => s + 1);
  }, [currentStep, totalSlides, addressParam, yearParam, router]);

  const handlePrev = useCallback(() => {
    if (currentStep > 1) {
      setCurrentStep((s) => s - 1);
    }
  }, [currentStep]);

  const go = (addr: string) => {
    const v = addr.trim();
    if (!v) return;
    
    // Ensure music plays on user interaction if autoplay failed
    if (audioRef.current && !isPlaying) {
        audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
    }

    router.push(`/rewind?address=${encodeURIComponent(v)}&year=${encodeURIComponent(yearParam)}`);
  };

  return (
    <main
      style={{
        height: "100dvh",
        width: "100vw",
        position: "relative",
        overflow: "hidden",
        touchAction: "pan-y pinch-zoom",
        background: "radial-gradient(ellipse at top, rgba(55, 0, 179, 0.3) 0%, #000000 85%)",
        backgroundColor: "#000000",
        margin: 0,
        padding: 0,
      }}
    >
      <style>{`
        :root {
          --black: #000000;
          --white: #FFFFFF;
          --purple-200: #BB86FC;
          --purple-500: #6200EE;
          --purple-700: #3700B3;
        }

        .layout-wrapper {
          width: 100%;
          height: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          position: relative; 
        }

        /* --- PROGRESS BAR --- */
        .progress-container {
          position: absolute;
          top: 16px;
          left: 0;
          width: 100%;
          /* Right padding makes space for the music button */
          padding: 0 50px 0 16px; 
          z-index: 50;
          display: flex;
          gap: 6px;
          height: 4px;
          pointer-events: none; /* Allows clicks to pass through gaps */
        }

        .progress-pill {
          flex: 1;
          height: 100%;
          border-radius: 4px;
          transition: background 0.3s ease, box-shadow 0.3s ease;
        }
        
        .progress-pill.active {
          background: var(--white);
          box-shadow: 0 0 8px rgba(255,255,255,0.6);
        }
        
        .progress-pill.inactive {
          background: rgba(255, 255, 255, 0.2);
        }

        /* --- MUSIC BUTTON --- */
        .music-btn {
            position: absolute;
            /* CENTERING CALCULATION:
               Container Top: 16px.
               Pill Height: 4px. -> Center is at 18px relative to viewport.
               Button Height: 32px.
               To align center of button (16px) with center of pills (2px relative to container):
               Top should be 2px - 16px = -14px.
            */
            top: -14px; 
            right: 12px;
            z-index: 60;
            
            /* No Border, Transparent Background */
            background: transparent;
            border: none;
            color: rgba(255, 255, 255, 0.5); /* Subtle default state */
            
            width: 32px;
            height: 32px;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: all 0.2s ease;
            pointer-events: auto; /* Re-enable clicks */
        }
        
        .music-btn:hover {
            color: var(--purple-200);
            transform: scale(1.1);
            filter: drop-shadow(0 0 10px var(--purple-500)); /* Glow on hover */
        }

        /* --- STORY CONTAINER --- */
        .story-container {
          width: 100%;
          height: 100%;
          max-width: 100%;
          border: none;
          background: transparent;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          position: relative;
          z-index: 10;
          -webkit-user-select: none;
          user-select: none;
        }
        
        .story-container input {
          -webkit-user-select: text;
          user-select: text;
        }

        .story-key-controls button:not(:focus-visible) {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          overflow: hidden;
          clip-path: inset(50%);
        }

        .story-key-controls button:focus-visible {
          position: absolute;
          bottom: 20px;
          left: 50%;
          transform: translateX(-50%);
          z-index: 45;
          color: white;
          background: #3700b3;
          border: 0;
          border-radius: 12px;
          padding: 12px 20px;
        }

        /* --- NAV BUTTONS --- */
        .nav-btn {
          display: none;
          position: absolute;
          top: 50%;
          transform: translateY(-50%);
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(187, 134, 252, 0.2);
          color: var(--white);
          width: 56px;
          height: 56px;
          border-radius: 50%;
          cursor: pointer;
          z-index: 60;
          align-items: center;
          justify-content: center;
          transition: all 0.3s ease;
          backdrop-filter: blur(10px);
        }
        
        .nav-btn:hover {
          background: rgba(98, 0, 238, 0.3);
          border-color: var(--purple-200);
          transform: translateY(-50%) scale(1.1);
          box-shadow: 0 0 20px rgba(98, 0, 238, 0.4);
        }
        
        .nav-btn.left { left: calc(50% - 210px - 80px); } 
        .nav-btn.right { right: calc(50% - 210px - 80px); }

        /* --- DESKTOP VIEW --- */
        @media (min-width: 600px) {
          .story-container {
            width: 420px;
            height: 90vh;
            max-height: 850px;
            border-radius: 32px;
            border: 1px solid rgba(187, 134, 252, 0.2);
            background: #000000;
            box-shadow: 0 0 0 1px #000, 
                        0 20px 50px rgba(0,0,0,0.8),
                        0 0 100px rgba(98, 0, 238, 0.15);
          }

          .progress-container {
            position: relative;
            top: auto; left: auto;
            width: 420px;
            padding: 0 50px 0 0; 
            margin-bottom: 20px;
          }
          
          /* Music button position relative to the centered container */
          .music-btn {
             top: -14px; 
             right: -6px;
          }

          .nav-btn.visible {
            display: flex;
          }
        }
      `}</style>

      <div className="layout-wrapper">
        
        {/* DESKTOP NAV */}
        {hasValidAddress && currentStep > 1 && (
          <button className="nav-btn left visible" onClick={handlePrev} aria-label="Previous slide">
            <ChevronLeft size={32} />
          </button>
        )}

        {hasValidAddress && (
          <button className="nav-btn right visible" onClick={handleNext} aria-label="Next slide">
            <ChevronRight size={32} />
          </button>
        )}

        {/* PROGRESS BAR & MUSIC CONTROL */}
        {hasValidAddress && DYNAMIC_SLIDES.length > 0 && (
          <div className="progress-container">
            {DYNAMIC_SLIDES.map((_: SlideItem, i: number) => {
              const isActiveOrPast = i + 1 <= currentStep;
              return (
                <div
                  key={i}
                  className={`progress-pill ${isActiveOrPast ? "active" : "inactive"}`}
                />
              );
            })}
            
            {/* MUSIC BUTTON (Clean UI) */}
            <button className="music-btn" onClick={toggleAudio} title={isPlaying ? "Mute" : "Play Music"}>
                {isPlaying ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
          </div>
        )}

        {/* STORY CONTAINER */}
        <div className="story-container">
          
          {/* Exit Button */}
          {!hasValidAddress && (
            <div
              style={{
                padding: "20px 20px 10px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                width: "100%",
                zIndex: 30,
              }}
            >
              <Typography variant="caption-2-bold" style={{ color: "rgba(255,255,255,0.5)" }}>
                REWIND 2025
              </Typography>
              <button
                onClick={() => router.push("/")}
                style={{
                  background: "transparent",
                  color: "var(--purple-200)",
                  border: "1px solid var(--purple-200)",
                  padding: "6px 12px",
                  cursor: "pointer",
                  fontSize: "12px",
                  fontWeight: 700,
                  borderRadius: "99px",
                  textTransform: "uppercase",
                }}
              >
                Exit
              </button>
            </div>
          )}

          {/* Slide Content */}
          <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", width: "100%", position: "relative" }}>
            {!addressParam ? (
              <InputSection address={address} setAddress={setAddress} go={go} />
            ) : !hasValidAddress ? (
              <ErrorSection router={router} />
            ) : DYNAMIC_SLIDES.length === 0 ? (
              <NoSlidesSection />
            ) : (
              <StoryPlayer
                address={addressParam}
                year={yearParam}
                step={currentStep}
                slides={DYNAMIC_SLIDES}
                onNext={handleNext}
                onPrev={handlePrev}
              />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

// --- SUB-COMPONENTS ---

interface InputSectionProps {
  address: string;
  setAddress: (val: string) => void;
  go: (addr: string) => void;
}

function InputSection({ address, setAddress, go }: InputSectionProps) {
  return (
    <div
      style={{
        flex: 1,
        width: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        gap: 24,
        textAlign: "center",
        zIndex: 40,
      }}
    >
      <div>
        <Typography variant="h2" style={{ color: "#fff", marginBottom: 8, fontWeight: 800 }}>
          Paste an address
        </Typography>
        <Typography variant="body-1" style={{ color: "var(--purple-200)" }}>
          Start your Ink on-chain rewind.
        </Typography>
      </div>

      <div style={{ display: "flex", gap: 10, width: "100%", maxWidth: "320px" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Input
            type="text"
            placeholder="0x…"
            value={address}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAddress(e.target.value)}
          />
        </div>

        <button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            go(address);
          }}
          disabled={!address.trim()}
          style={{
            backgroundColor: "var(--purple-500)",
            color: "#fff",
            padding: "12px 24px",
            borderRadius: "12px",
            border: "none",
            fontWeight: 700,
            cursor: address.trim() ? "pointer" : "not-allowed",
            opacity: address.trim() ? 1 : 0.5,
            transition: "opacity 0.2s, transform 0.2s",
            boxShadow: "0 0 20px rgba(98, 0, 238, 0.4)",
          }}
        >
          Start
        </button>
      </div>
    </div>
  );
}

function ErrorSection({ router }: { router: { push: (path: string) => void } }) {
  return (
    <div
      style={{
        flex: 1,
        width: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        gap: 16,
        textAlign: "center",
        zIndex: 40,
      }}
    >
      <Typography variant="h2" style={{ color: "#fff" }}>
        Invalid address
      </Typography>
      <Typography variant="body-1" style={{ color: "var(--purple-200)" }}>
        Please paste a valid 0x address.
      </Typography>

      <button
        onClick={() => router.push("/")}
        style={{
          marginTop: "12px",
          backgroundColor: "transparent",
          color: "var(--purple-200)",
          padding: "12px 24px",
          borderRadius: "99px",
          border: "1px solid var(--purple-200)",
          fontWeight: 700,
          cursor: "pointer",
        }}
      >
        Go back
      </button>
    </div>
  );
}

function NoSlidesSection() {
  return (
    <div
      style={{
        flex: 1,
        width: "100%",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        textAlign: "center",
        color: "white",
      }}
    >
      <div>
        <Typography variant="h2" style={{ color: "#fff" }}>
          No slides found
        </Typography>
        <Typography variant="body-1" style={{ color: "var(--purple-200)", marginTop: 8 }}>
          Configuration error. Ensure slides are present in the directory.
        </Typography>
      </div>
    </div>
  );
}

// --- STORY PLAYER CONTROLLER ---
interface StoryPlayerProps {
  address: string;
  year: string;
  step: number;
  slides: SlideItem[];
  onNext: () => void;
  onPrev: () => void;
}

function StoryPlayer({ address, step, slides, onNext, onPrev }: StoryPlayerProps) {
  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (surface.current) return bindStoryPlayer(surface.current, { previous: onPrev, next: onNext });
  }, [step, onPrev, onNext]);

  const slideIndex = step - 1;
  const Current = slides[slideIndex]?.Component || null;

  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", width: "100%", height: "100%" }}>
      <div ref={surface} style={{ flex: 1, position: "relative", width: "100%", height: "100%" }}>
        
        {Current ? (
          <div key={slideIndex} style={{ width: "100%", height: "100%" }}>
            <Current address={address} />
          </div>
        ) : (
          <div style={{ display: "grid", placeItems: "center", height: "100%", color: "white" }}>
            <Typography variant="body-1">Slide Error</Typography>
          </div>
        )}

        <div className="story-key-controls">
          <button type="button" onClick={onPrev}>Previous slide</button>
          <button type="button" onClick={onNext}>Next slide</button>
        </div>
      </div>
    </div>
  );
}
