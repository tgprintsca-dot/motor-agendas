import type { Metadata, Viewport } from "next";
import { supabase } from "@/lib/supabase";

type Props = {
  params: Promise<{ slug: string }>;
};

type NegocioBasico = {
  nombre: string;
  slug: string;
  color_primario: string;
};

async function cargarNegocio(slug: string): Promise<NegocioBasico | null> {
  const { data } = await supabase
    .from("negocios")
    .select("nombre, slug, color_primario")
    .eq("slug", slug)
    .maybeSingle();
  return (data as NegocioBasico | null) ?? null;
}

// Metadatos PWA por negocio (Entrega 4): la página pública y el panel
// del admin enlazan al manifest de este negocio, no al genérico.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const negocio = await cargarNegocio(slug);
  if (!negocio) {
    return { title: "Reservas", manifest: "/manifest.webmanifest" };
  }
  return {
    title: `${negocio.nombre} — Reservas`,
    description: `Reserva tu cita en ${negocio.nombre} en línea.`,
    manifest: `/${slug}/manifest.webmanifest`,
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: negocio.nombre,
    },
    icons: {
      icon: `/${slug}/icon.svg`,
      apple: `/${slug}/icon.svg`,
    },
  };
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  const { slug } = await params;
  const negocio = await cargarNegocio(slug);
  return {
    width: "device-width",
    initialScale: 1,
    themeColor: negocio?.color_primario ?? "#0E7490",
  };
}

export default function LayoutNegocio({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
