import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Nombres de tabla/columna exactos de ../supabase/schema.sql
export type Vocabulario = {
  cliente?: string;
  servicio?: string;
  staff?: string;
};

export type Negocio = {
  id: string;
  nombre: string;
  slug: string;
  logo_url: string | null;
  color_primario: string;
  datos_pago: string | null;
  whatsapp_negocio: string;
  // PIN del panel del dueño (Entrega 2). Se comprueba en la pantalla,
  // no es autenticación con Supabase Auth.
  pin_admin: string | null;
  horario_apertura: string; // "09:00"
  horario_cierre: string; // "17:00"
  vocabulario: Vocabulario;
  created_at: string;
  updated_at: string;
};

export type Servicio = {
  id: string;
  negocio_id: string;
  nombre: string;
  precio: number;
  duracion_minutos: number;
  dias_para_retorno: number | null;
  activo: boolean;
  created_at: string;
};

export type Cliente = {
  id: string;
  negocio_id: string;
  nombre: string;
  telefono_whatsapp: string;
  notas_ficha_tecnica: Record<string, unknown>;
  created_at: string;
};

export type EstadoCita =
  | "pendiente_pago"
  | "confirmada"
  | "completada"
  | "cancelada";

export type Cita = {
  id: string;
  negocio_id: string;
  cliente_id: string;
  servicio_id: string;
  fecha_hora_inicio: string;
  fecha_hora_fin: string;
  estado: EstadoCita;
  comprobante_url: string | null;
  created_at: string;
};

export const CARACAS_TZ = "America/Caracas";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// Sin credenciales reales no se puede consultar Supabase. Se usa un
// placeholder solo para que el proyecto compile / arranque y la página
// muestre el aviso de configuración en vez de romperse.
export const isSupabaseConfigured =
  Boolean(url) && Boolean(anonKey) && !url?.includes("tu-proyecto");

export const supabase: SupabaseClient = createClient(
  url || "https://placeholder.supabase.co",
  anonKey || "placeholder-anon-key",
);
