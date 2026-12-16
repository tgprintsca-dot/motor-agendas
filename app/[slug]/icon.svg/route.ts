import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

// Icono PWA por negocio (Entrega 4): cuadrado redondeado con el color
// primario del negocio y su inicial en blanco. SVG, sin archivos PNG.
function escaparXml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function svgIcono(inicial: string, color: string): string {
  const letra = escaparXml((inicial || "R").charAt(0).toUpperCase());
  const relleno = escaparXml(color);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">` +
    `<rect width="512" height="512" rx="112" fill="${relleno}"/>` +
    `<text x="256" y="342" font-family="Arial, Helvetica, sans-serif" font-size="260" font-weight="bold" fill="#ffffff" text-anchor="middle">${letra}</text>` +
    `</svg>`
  );
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const { data } = await supabase
    .from("negocios")
    .select("nombre, color_primario")
    .eq("slug", slug)
    .maybeSingle();
  const negocio = data as { nombre: string; color_primario: string } | null;

  const svg = svgIcono(
    negocio?.nombre ?? "R",
    negocio?.color_primario ?? "#0E7490",
  );
  return new NextResponse(svg, {
    headers: {
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
