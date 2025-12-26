"use client";

import React, { ReactNode, useState, useEffect } from "react";
import { createWeb3Modal } from "@web3modal/wagmi/react";
import { defaultWagmiConfig } from "@web3modal/wagmi/react/config";
import { WagmiProvider, cookieStorage, createStorage } from "wagmi";
import { ink } from "wagmi/chains";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// ✅ 1. SERVER-SIDE POLYFILL
// Prevents "ReferenceError: indexedDB is not defined" when using Coinbase/WalletConnect on the server.
if (typeof window === "undefined") {
  const noop = () => {};
  (global as any).indexedDB = {
    open: () => ({
      result: {
        objectStoreNames: { contains: () => false },
        createObjectStore: noop,
        transaction: () => ({ objectStore: () => ({ put: noop, get: noop }) }),
      },
      addEventListener: noop,
      removeEventListener: noop,
      onsuccess: noop,
      onerror: noop,
    }),
  };
}

// ✅ 2. PROJECT ID
// Using the specific ID you provided.
const projectId =
  process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "543a497ea940c60991c7a0cdf8f6db66";

// ✅ 3. METADATA
const metadata = {
  name: "Ink Wrapped",
  description: "Ink Wrapped 2025",
  url: "https://ink-wrapped.vercel.app",
  icons: ["https://avatars.githubusercontent.com/u/37784886"],
};

const chains = [ink] as const;

// ✅ 4. CONFIGURATION (Enable All Connection Types)
// We use defaultWagmiConfig to automatically set up connectors for QR Codes & Extensions.
const config = defaultWagmiConfig({
  chains,
  projectId,
  metadata,
  // SSR must be true for Next.js to work with cookies, the polyfill above fixes the crash.
  ssr: true,
  storage: createStorage({
    storage: cookieStorage
  }) as any,
  // Enable QR Code for mobile scanning
  enableWalletConnect: true,
  // Enable browser extensions (MetaMask, Rabby, etc.)
  enableInjected: true,
  // Enable EIP-6963 for better multi-wallet detection
  enableEIP6963: true,
  // Enable Coinbase Wallet (Popup & Mobile)
  enableCoinbase: true,

});

// ✅ 5. INITIALIZE MODAL
createWeb3Modal({
  wagmiConfig: config,
  projectId,
  enableAnalytics: true,
  themeVariables: {
    "--w3m-accent": "#6200EE", // Ink Purple
    "--w3m-border-radius-master": "12px",
  },
  // Ensures "WalletConnect" option is visible to trigger the QR Code
  allWallets: "SHOW", 
});

const queryClient = new QueryClient();

// ✅ 6. PROVIDER COMPONENT
export function Web3ModalProvider({ children }: { children: ReactNode }) {
  // Handle hydration to prevent server/client mismatch
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        {/* Render children only when browser is ready */}
        {mounted ? children : null}
      </QueryClientProvider>
    </WagmiProvider>
  );
}