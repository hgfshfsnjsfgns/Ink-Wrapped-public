"use client";

import React from "react";

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    // Base container: Sets global background and text color
    // We REMOVED margins, paddings, and max-width here to allow
    // the RewindPage to control the full viewport (100dvh/100vw).
    <div className="ink:min-h-screen ink:bg-background-dark ink:text-text-primary">
      {children}
    </div>
  );
}