import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Manifest PWA por negocio (Entrega 4): nombre, color primario y
// start_url propios de cada negocio según su slug.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const { data } = await supabase
    .from("negocios")
    .select("nombre, slug, color_primario")
    .eq("slug", slug)
    .maybeSingle();
  const negocio = data as
    | { nombre: string; slug: string; color_primario: string }
    | null;

  const nombre = negocio?.nombre ?? "Reservas";
  const color = negocio?.color_primario ?? "#0E7490";

  const manifest = {
    name: `${nombre} — Reservas`,
    short_name: nombre,
    description: `Reserva tu cita en ${nombre} en línea.`,
    start_url: `/${slug}`,
    scope: `/${slug}`,
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: color,
    icons: [
      {
        src: `/${slug}/icon.svg`,
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };

  return NextResponse.json(manifest, {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
