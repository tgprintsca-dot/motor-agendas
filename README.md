# SaaS de reservas multi-negocio — Entrega 1

Un solo motor web que cambia logo, color y vocabulario según el slug del
negocio: `midominio.com/milagro-dental`, `midominio.com/estetica-glamour`, etc.

Stack: Next.js 15 (App Router) + React 19 + Tailwind CSS 4 + Supabase
(PostgreSQL + Storage). Mobile-first. Sin autenticación todavía: el panel
del dueño es la Entrega 2.

## 1. Base de datos (Supabase)

1. Crea un proyecto en Supabase.
2. En **SQL Editor**, pega todo el archivo
   `../supabase/schema.sql` y ejecútalo. Crea las tablas `negocios`,
   `servicios`, `clientes` y `citas`, las políticas RLS públicas de la
   Entrega 1, el bucket `comprobantes` y el negocio de prueba.
3. Copia la **Project URL** y la **anon public key** (Settings → API).

> Datos de prueba: el seed crea **Milagro Dental** (`milagro-dental`,
> color `#0E7490`, 09:00–17:00) con WhatsApp `584240000000` y datos de
> pago de prueba, y 5 procedimientos de prueba (Consulta $10, Limpieza
> $25, Blanqueamiento $60, Extracción $30, Empaste $20). **Cambiar el
> WhatsApp y los datos de pago por los reales antes de vender o publicar.**
> Los precios también son de prueba.

## 2. Correr en local

```bash
cd app
npm install
cp .env.example .env.local
# editar .env.local con NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev
```

Abrir: http://localhost:3000/milagro-dental

Otras rutas útiles:

- `npm run typecheck` — `tsc --noEmit`
- `npm run build` — build de producción
- `npm start` — servir el build

## 3. Cómo funciona la reserva pública (`/[slug]`)

1. Carga el negocio por `slug`: logo, nombre, `color_primario`,
   `datos_pago` y `vocabulario` (ej. dental: Paciente / Procedimiento /
   Doctor - Doctora).
2. Lista los `servicios` activos con precio y `duracion_minutos`.
3. Al elegir servicio y fecha, `lib/availability.ts` calcula las horas
   libres: pasos de la duración del servicio desde `horario_apertura`
   hasta `horario_cierre`, restando las citas de ese día con
   `estado != 'cancelada'`. Todo en zona horaria `America/Caracas`.
4. Pide nombre y WhatsApp, muestra los `datos_pago` y el monto, y sube
   la foto del comprobante al bucket `comprobantes` de Storage
   (`<slug>/<timestamp>-<archivo>`).
5. Busca el cliente por `negocio_id + telefono_whatsapp` o lo crea, e
   inserta la cita con `estado = 'pendiente_pago'` y `comprobante_url`.
6. Pantalla de éxito con botón que abre WhatsApp al
   `whatsapp_negocio` con los datos de la reserva ya escritos.

## 4. Despliegue en Vercel (Entrega 4, resumen)

1. Subir este proyecto a GitHub (sin `.env.local`).
2. En Vercel: New Project → importar el repo → Framework: Next.js.
3. En **Environment Variables** poner `NEXT_PUBLIC_SUPABASE_URL` y
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (las mismas de `.env.local`).
4. Deploy. La ruta pública será
   `https://<tu-proyecto>.vercel.app/milagro-dental`.

## 5. PWA — nota (se completa en la Entrega 4)

Hay un `public/manifest.webmanifest` genérico como placeholder y el
`layout.tsx` ya lo enlaza, con `theme-color` y modo standalone.
El nombre, los colores y el ícono **por negocio son dinámicos** (cada
negocio tiene su logo y su `color_primario`), así que en la Entrega 4 el
manifiesto se generará por slug en vez de ser un archivo fijo.

Aviso honesto sobre iPhone: iOS no muestra un botón automático de
"Agregar a pantalla de inicio" como Android. En iPhone la instalación
es manual: Compartir → Agregar a pantalla de inicio. En la Entrega 4
se pondrá esa instrucción dentro de la app.

## Archivos

- `app/[slug]/page.tsx` — pantalla pública de reserva.
- `app/layout.tsx`, `app/globals.css` — layout base + Tailwind.
- `lib/supabase.ts` — cliente Supabase + tipos exactos del esquema.
- `lib/availability.ts` — cálculo de horas libres (America/Caracas).
- `public/manifest.webmanifest` — placeholder PWA (ver §5).
