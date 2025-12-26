// app/rewind/page.tsx
import type { Metadata, ResolvingMetadata } from "next";
import RewindClient from "./rewind-client";

// Empêche la mise en cache statique pour que les params soient toujours frais
export const dynamic = "force-dynamic";
export const revalidate = 0;

function ensureHttps(url: string) {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return `https://${url}`;
}

function getBaseUrl() {
  // ✅ Use this for ngrok / preview / prod
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return ensureHttps(explicit);

  const vercel = process.env.VERCEL_URL;
  if (vercel) return ensureHttps(vercel);

  // Fallback local
  return "https://ink-wrapped.vercel.app";
}

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

// 1. GENERATE METADATA (Server Side)
export async function generateMetadata(
  { searchParams }: Props,
  parent: ResolvingMetadata
): Promise<Metadata> {
  // 🔥 IMPORTANT: Await the params (Next.js 15 fix)
  const params = await searchParams;

  const base = getBaseUrl();
  const metadataBase = new URL(base);

  const address = typeof params.address === "string" ? params.address.trim() : "";
  const year = typeof params.year === "string" ? params.year.trim() : "2025";

  const pageUrl = address
    ? `${base}/rewind?address=${encodeURIComponent(address)}&year=${encodeURIComponent(year)}`
    : `${base}/rewind`;

  // ✅ Absolute URL mandatory for X cards
  const ogImageUrl = `${base}/api/og?address=${encodeURIComponent(address)}&year=${encodeURIComponent(year)}`;

  return {
    metadataBase,
    title: "Ink Wrapped",
    description: "A Spotify-style yearly recap of your Ink on-chain activity.",
    alternates: { canonical: pageUrl },

    openGraph: {
      title: "Ink Wrapped",
      description: "Your onchain story in Ink Monochrome.",
      url: pageUrl,
      type: "website",
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: "Ink Wrapped recap",
        },
      ],
    },

    twitter: {
      card: "summary_large_image",
      title: "Ink Wrapped",
      description: "Your onchain story in Ink Monochrome.",
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: "Ink Wrapped recap",
        },
      ],
    },

    other: {
      "twitter:url": pageUrl,
      "twitter:image:width": "1200",
      "twitter:image:height": "630",
    },
  };
}

// 2. MAIN PAGE COMPONENT (Server Side)
export default async function Page({ searchParams }: Props) {
  // On attend aussi les params ici, même si on ne les utilise pas directement
  // (RewindClient va récupérer les params via useSearchParams côté client, ce qui est OK)
  await searchParams;

  return <RewindClient />;
}