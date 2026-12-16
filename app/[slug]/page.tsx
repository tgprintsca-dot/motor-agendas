"use client";

import { use, useEffect, useMemo, useState } from "react";
import {
  calcularHuecosLibres,
  fechaHoraCaracas,
  hoyEnCaracas,
} from "@/lib/availability";
import {
  isSupabaseConfigured,
  supabase,
  type Negocio,
  type Servicio,
} from "@/lib/supabase";

type ResumenCita = {
  servicioNombre: string;
  fecha: string;
  hora: string;
  nombre: string;
  whatsapp: string;
};

function formatPrecio(precio: number): string {
  const n = Number(precio);
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

function formatFecha(fecha: string): string {
  // Mediodía para evitar que la zona horaria mueva el día.
  return new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(fechaHoraCaracas(fecha, "12:00"));
}

export default function PaginaReserva({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);

  const [negocio, setNegocio] = useState<Negocio | null>(null);
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [cargando, setCargando] = useState(true);
  const [noEncontrado, setNoEncontrado] = useState(false);

  const [servicioId, setServicioId] = useState<string>("");
  const [fecha, setFecha] = useState<string>(hoyEnCaracas());
  const [hora, setHora] = useState<string>("");
  const [citasDia, setCitasDia] = useState<
    { fecha_hora_inicio: string; fecha_hora_fin: string; estado: string }[]
  >([]);

  const [nombre, setNombre] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [comprobante, setComprobante] = useState<File | null>(null);

  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resumen, setResumen] = useState<ResumenCita | null>(null);

  const servicio = servicios.find((s) => s.id === servicioId) ?? null;
  const vocab = negocio?.vocabulario ?? {};
  const etiquetaCliente = vocab.cliente ?? "Cliente";
  const etiquetaServicio = vocab.servicio ?? "Servicio";

  // 1) Cargar negocio por slug y sus servicios activos.
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setCargando(false);
      return;
    }
    let cancelado = false;
    (async () => {
      setCargando(true);
      const { data, error: err } = await supabase
        .from("negocios")
        .select("*")
        .eq("slug", slug)
        .maybeSingle();
      if (cancelado) return;
      if (err || !data) {
        setNoEncontrado(true);
        setCargando(false);
        return;
      }
      const n = data as Negocio;
      setNegocio(n);
      const { data: servs } = await supabase
        .from("servicios")
        .select("*")
        .eq("negocio_id", n.id)
        .eq("activo", true)
        .order("nombre");
      if (!cancelado) {
        setServicios((servs ?? []) as Servicio[]);
        setCargando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [slug]);

  // 2) Al cambiar servicio o fecha, cargar las citas de ese día (sin canceladas)
  //    para calcular las horas libres.
  useEffect(() => {
    if (!negocio || !servicio || !fecha) {
      setCitasDia([]);
      return;
    }
    let cancelado = false;
    (async () => {
      const inicioDia = fechaHoraCaracas(fecha, "00:00");
      const finDia = new Date(inicioDia.getTime() + 24 * 60 * 60 * 1000);
      const { data } = await supabase
        .from("citas")
        .select("fecha_hora_inicio, fecha_hora_fin, estado")
        .eq("negocio_id", negocio.id)
        .gte("fecha_hora_inicio", inicioDia.toISOString())
        .lt("fecha_hora_inicio", finDia.toISOString())
        .neq("estado", "cancelada");
      if (!cancelado) {
        setCitasDia(
          (data ?? []) as {
            fecha_hora_inicio: string;
            fecha_hora_fin: string;
            estado: string;
          }[],
        );
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [negocio, servicio, fecha]);

  const huecos = useMemo(() => {
    if (!negocio || !servicio || !fecha) return [];
    return calcularHuecosLibres({
      fecha,
      horario_apertura: negocio.horario_apertura,
      horario_cierre: negocio.horario_cierre,
      duracionMinutos: servicio.duracion_minutos,
      citas: citasDia,
    });
  }, [negocio, servicio, fecha, citasDia]);

  // Cambiar de servicio o de fecha invalida la hora elegida.
  useEffect(() => {
    setHora("");
  }, [servicioId, fecha]);

  async function confirmarReserva() {
    if (!negocio || !servicio) return;
    const nombreLimpio = nombre.trim();
    const whatsappLimpio = whatsapp.trim();
    if (!nombreLimpio) return setError(`Escribe el nombre del ${etiquetaCliente.toLowerCase()}.`);
    if (whatsappLimpio.replace(/\D/g, "").length < 7)
      return setError("Escribe un WhatsApp válido.");
    if (!hora) return setError("Elige una hora disponible.");
    if (!comprobante) return setError("Sube la foto del comprobante de pago.");

    setError(null);
    setEnviando(true);
    try {
      // a) Subir comprobante a Storage, bucket "comprobantes".
      const nombreArchivo = comprobante.name
        .replace(/\s+/g, "-")
        .replace(/[^a-zA-Z0-9._-]/g, "");
      const ruta = `${negocio.slug}/${Date.now()}-${nombreArchivo}`;
      const { error: errSubida } = await supabase.storage
        .from("comprobantes")
        .upload(ruta, comprobante, {
          cacheControl: "3600",
          upsert: false,
          contentType: comprobante.type || undefined,
        });
      if (errSubida) throw new Error(`No se pudo subir el comprobante: ${errSubida.message}`);
      const {
        data: { publicUrl },
      } = supabase.storage.from("comprobantes").getPublicUrl(ruta);

      // b) Buscar o crear el cliente (único por negocio + WhatsApp).
      let clienteId: string | null = null;
      const { data: existente } = await supabase
        .from("clientes")
        .select("id")
        .eq("negocio_id", negocio.id)
        .eq("telefono_whatsapp", whatsappLimpio)
        .maybeSingle();
      if (existente) {
        clienteId = (existente as { id: string }).id;
      } else {
        const { data: creado, error: errCliente } = await supabase
          .from("clientes")
          .insert({
            negocio_id: negocio.id,
            nombre: nombreLimpio,
            telefono_whatsapp: whatsappLimpio,
          })
          .select("id")
          .single();
        if (errCliente) {
          // Carrera por la unicidad: otro registro lo creó primero, releer.
          const { data: relectura } = await supabase
            .from("clientes")
            .select("id")
            .eq("negocio_id", negocio.id)
            .eq("telefono_whatsapp", whatsappLimpio)
            .maybeSingle();
          clienteId = relectura
            ? (relectura as { id: string }).id
            : null;
          if (!clienteId)
            throw new Error(`No se pudo guardar el ${etiquetaCliente.toLowerCase()}: ${errCliente.message}`);
        } else {
          clienteId = (creado as { id: string }).id;
        }
      }

      // c) Insertar la cita como pendiente_pago.
      const inicio = fechaHoraCaracas(fecha, hora);
      const fin = new Date(
        inicio.getTime() + servicio.duracion_minutos * 60_000,
      );
      const { error: errCita } = await supabase.from("citas").insert({
        negocio_id: negocio.id,
        cliente_id: clienteId,
        servicio_id: servicio.id,
        fecha_hora_inicio: inicio.toISOString(),
        fecha_hora_fin: fin.toISOString(),
        estado: "pendiente_pago",
        comprobante_url: publicUrl,
      });
      if (errCita) throw new Error(`No se pudo guardar la cita: ${errCita.message}`);

      setResumen({
        servicioNombre: servicio.nombre,
        fecha,
        hora,
        nombre: nombreLimpio,
        whatsapp: whatsappLimpio,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ocurrió un error al confirmar la reserva.");
    } finally {
      setEnviando(false);
    }
  }

  const color = negocio?.color_primario ?? "#0E7490";
  const hoy = hoyEnCaracas();

  if (!isSupabaseConfigured) {
    return (
      <main className="mx-auto max-w-md px-4 py-10">
        <h1 className="text-xl font-bold">Falta configurar Supabase</h1>
        <p className="mt-2 text-sm text-slate-600">
          Copia <code>.env.example</code> a <code>.env.local</code> y pon tu{" "}
          <code>NEXT_PUBLIC_SUPABASE_URL</code> y{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>. Ver README.
        </p>
      </main>
    );
  }

  if (cargando) {
    return (
      <main className="mx-auto max-w-md px-4 py-10">
        <p className="text-sm text-slate-600">Cargando…</p>
      </main>
    );
  }

  if (noEncontrado || !negocio) {
    return (
      <main className="mx-auto max-w-md px-4 py-10">
        <h1 className="text-xl font-bold">Negocio no encontrado</h1>
        <p className="mt-2 text-sm text-slate-600">
          Revisa el enlace: no existe un negocio con el slug “{slug}”.
        </p>
      </main>
    );
  }

  // Pantalla de éxito.
  if (resumen) {
    const mensaje = [
      `Hola ${negocio.nombre}, quiero confirmar mi reserva:`,
      `${etiquetaServicio}: ${resumen.servicioNombre}`,
      `Fecha: ${formatFecha(resumen.fecha)}`,
      `Hora: ${resumen.hora}`,
      `${etiquetaCliente}: ${resumen.nombre}`,
      `WhatsApp: ${resumen.whatsapp}`,
      `Estado: pendiente de pago (comprobante enviado)`,
    ].join("\n");
    const urlWhatsApp = `https://wa.me/${negocio.whatsapp_negocio.replace(/\D/g, "")}?text=${encodeURIComponent(mensaje)}`;
    return (
      <main className="mx-auto max-w-md px-4 py-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm">
          <p className="text-3xl">✓</p>
          <h1 className="mt-2 text-xl font-bold">¡Reserva recibida!</h1>
          <p className="mt-2 text-sm text-slate-600">
            Tu cita quedó en <strong>pendiente de pago</strong>. El negocio la
            confirmará cuando revise tu comprobante.
          </p>
          <div className="mt-4 rounded-xl bg-slate-50 p-4 text-left text-sm">
            <p><strong>{etiquetaServicio}:</strong> {resumen.servicioNombre}</p>
            <p><strong>Fecha:</strong> {formatFecha(resumen.fecha)}</p>
            <p><strong>Hora:</strong> {resumen.hora}</p>
            <p><strong>{etiquetaCliente}:</strong> {resumen.nombre}</p>
          </div>
          <a
            href={urlWhatsApp}
            target="_blank"
            rel="noreferrer"
            className="mt-5 block rounded-xl px-4 py-3 text-center font-semibold text-white"
            style={{ backgroundColor: color }}
          >
            Enviar reserva por WhatsApp
          </a>
          <button
            type="button"
            onClick={() => {
              setResumen(null);
              setServicioId("");
              setHora("");
              setNombre("");
              setWhatsapp("");
              setComprobante(null);
            }}
            className="mt-3 w-full rounded-xl border border-slate-300 px-4 py-3 font-semibold"
          >
            Hacer otra reserva
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md px-4 pb-10">
      {/* Encabezado del negocio */}
      <header className="py-6 text-center">
        {negocio.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={negocio.logo_url}
            alt={`Logo de ${negocio.nombre}`}
            className="mx-auto h-20 w-20 rounded-full object-cover"
          />
        ) : (
          <div
            className="mx-auto flex h-20 w-20 items-center justify-center rounded-full text-2xl font-bold text-white"
            style={{ backgroundColor: color }}
          >
            {negocio.nombre.charAt(0)}
          </div>
        )}
        <h1 className="mt-3 text-2xl font-bold">{negocio.nombre}</h1>
        <p className="text-sm text-slate-500">
          Horario: {negocio.horario_apertura.slice(0, 5)} –{" "}
          {negocio.horario_cierre.slice(0, 5)}
        </p>
      </header>

      {/* 1) Servicios */}
      <section>
        <h2 className="text-base font-bold">
          1. Elige el {etiquetaServicio.toLowerCase()}
        </h2>
        <div className="mt-2 space-y-2">
          {servicios.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setServicioId(s.id)}
              className={`w-full rounded-xl border p-4 text-left ${
                servicioId === s.id
                  ? "border-transparent text-white"
                  : "border-slate-200 bg-white"
              }`}
              style={
                servicioId === s.id ? { backgroundColor: color } : undefined
              }
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold">{s.nombre}</span>
                <span className="font-bold">{formatPrecio(s.precio)}</span>
              </span>
              <span className="mt-1 block text-sm opacity-80">
                {s.duracion_minutos} minutos
                {s.dias_para_retorno
                  ? ` · Volver en ${s.dias_para_retorno} días`
                  : ""}
              </span>
            </button>
          ))}
          {servicios.length === 0 && (
            <p className="text-sm text-slate-600">
              Este negocio aún no tiene {etiquetaServicio.toLowerCase()}s publicados.
            </p>
          )}
        </div>
      </section>

      {/* 2) Fecha y hora */}
      {servicio && (
        <section className="mt-6">
          <h2 className="text-base font-bold">2. Elige fecha y hora</h2>
          <label className="mt-2 block text-sm font-medium" htmlFor="fecha">
            Fecha
          </label>
          <input
            id="fecha"
            type="date"
            min={hoy}
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3"
          />
          {fecha && (
            <p className="mt-1 text-sm text-slate-500 capitalize">
              {formatFecha(fecha)}
            </p>
          )}
          <div className="mt-3 grid grid-cols-3 gap-2">
            {huecos.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHora(h)}
                className={`rounded-xl border px-2 py-3 font-semibold ${
                  hora === h ? "border-transparent text-white" : "border-slate-200 bg-white"
                }`}
                style={hora === h ? { backgroundColor: color } : undefined}
              >
                {h}
              </button>
            ))}
          </div>
          {huecos.length === 0 && (
            <p className="mt-2 text-sm text-slate-600">
              No quedan horas libres ese día para este {etiquetaServicio.toLowerCase()}. Prueba otra fecha.
            </p>
          )}
        </section>
      )}

      {/* 3) Datos + pago + comprobante */}
      {servicio && hora && (
        <section className="mt-6">
          <h2 className="text-base font-bold">3. Tus datos y el pago</h2>
          <label className="mt-2 block text-sm font-medium" htmlFor="nombre">
            Nombre del {etiquetaCliente.toLowerCase()}
          </label>
          <input
            id="nombre"
            type="text"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Nombre y apellido"
            autoComplete="name"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3"
          />
          <label className="mt-3 block text-sm font-medium" htmlFor="whatsapp">
            WhatsApp
          </label>
          <input
            id="whatsapp"
            type="tel"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="Ej. 0414-1234567"
            autoComplete="tel"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3"
          />

          {negocio.datos_pago && (
            <div className="mt-4 rounded-xl bg-slate-100 p-4">
              <p className="text-sm font-bold">Datos para el pago</p>
              <p className="mt-1 whitespace-pre-line text-sm">{negocio.datos_pago}</p>
              {servicio && (
                <p className="mt-2 text-sm">
                  Monto a pagar: <strong>{formatPrecio(servicio.precio)}</strong>
                </p>
              )}
            </div>
          )}

          <label className="mt-4 block text-sm font-medium" htmlFor="comprobante">
            Foto del comprobante de pago
          </label>
          <input
            id="comprobante"
            type="file"
            accept="image/*"
            onChange={(e) => setComprobante(e.target.files?.[0] ?? null)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3"
          />
          {comprobante && (
            <p className="mt-1 text-sm text-slate-500">{comprobante.name}</p>
          )}

          {error && (
            <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>
          )}

          <button
            type="button"
            onClick={confirmarReserva}
            disabled={enviando}
            className="mt-4 w-full rounded-xl px-4 py-3 font-semibold text-white disabled:opacity-60"
            style={{ backgroundColor: color }}
          >
            {enviando ? "Guardando…" : "Confirmar reserva"}
          </button>
          <p className="mt-2 text-center text-xs text-slate-500">
            Tu cita quedará en pendiente de pago hasta que el negocio revise tu comprobante.
          </p>
        </section>
      )}
      <p className="mt-8 text-center text-xs text-slate-500">
        Instalar como app: iPhone, Compartir › Añadir a pantalla de inicio;
        Android, aviso de instalar.
      </p>
    </main>
  );
}
