import { NextResponse } from "next/server";

/** Versión publicada (la fija el build). La pantalla la compara con la suya para avisar de actualizaciones. */
export async function GET() {
  return NextResponse.json(
    { version: process.env.NEXT_PUBLIC_BUILD_ID ?? "" },
    { headers: { "Cache-Control": "no-store" } }
  );
}
