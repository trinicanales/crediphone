import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Identifica la versión publicada: la pantalla compara su versión con la del servidor (AvisoNuevaVersion)
  env: { NEXT_PUBLIC_BUILD_ID: process.env.GITHUB_SHA ?? String(Date.now()) },
  images: {
    unoptimized: true,
    remotePatterns: [
      // Cloudflare R2 — público (pub-*.r2.dev y dominio propio)
      {
        protocol: "https",
        hostname: "*.r2.dev",
      },
      {
        protocol: "https",
        hostname: "storage.crediphone.com.mx",
      },
      // Supabase — compatibilidad con fotos existentes antes de la migración
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      {
        protocol: "https",
        hostname: "ihvjjfsefnvcrczrcmhp.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
};

export default nextConfig;
