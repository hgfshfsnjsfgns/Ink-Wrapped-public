import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "@inkonchain/ink-kit/style.css"; 
import "./globals.css"; 

import AppShell from "./app-shell";
import { Web3ModalProvider } from "./context/Web3Modal";

const inter = Inter({ subsets: ["latin"] });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#000000",
};

export const metadata: Metadata = {
  title: {
    default: "Ink Wrapped",
    template: "%s • Ink Wrapped",
  },
  description: "A Spotify-style yearly recap of your Ink on-chain activity.",
  icons: {
    icon: "/ink.png", 
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="ink:dark-theme">
      <body
        // Ajout de 'antialiased' pour un rendu de texte plus net
        className={`${inter.className} antialiased`} 
        style={{
          margin: 0,
          padding: 0,
          // UTILISER 100% au lieu de 100vw pour éviter le scroll horizontal causé par la scrollbar
          width: "100%", 
          // Permet au body de grandir avec le contenu, évitant le double scroll si le contenu dépasse
          minHeight: "100vh", 
          display: "flex",
          flexDirection: "column",
          background: "#000000",
          color: "#FFFFFF",
          // Empêche le scroll horizontal parasite
          overflowX: "hidden", 
        }}
      >
        <Web3ModalProvider>
          <AppShell>{children}</AppShell>
        </Web3ModalProvider>
      </body>
    </html>
  );
}