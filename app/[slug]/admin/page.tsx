"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import {
  isSupabaseConfigured,
  supabase,
  type EstadoCita,
  type Negocio,
} from "@/lib/supabase";

type CitaAdmin = {
  id: string;
  cliente_id: string;
  servicio_id: string;
  fecha_hora_inicio: string;
  fecha_hora_fin: string;
  estado: EstadoCita;
  comprobante_url: string | null;
  clientes: { nombre: string; telefono_whatsapp: string } | null;
  servicios: { nombre: string; dias_para_retorno: number | null } | null;
};

// Un cliente que ya cumplió (o superó) el tiempo de retorno de un servicio
// y no tiene una cita futura para ese mismo servicio.
type PorVolver = {
  clienteId: string;
  servicioId: string;
  nombre: string;
  telefono: string;
  servicioNombre: string;
  ultimaCita: string;
  ultimoEstado: EstadoCita;
  diasPasados: number;
  diasRetorno: number;
  diasRetraso: number;
};

const ENLACE_RESERVAS = "https://motor-agendas.vercel.app";

// Días completos entre dos fechas (se comparan las fechas, no la hora).
function diasEntre(desde: Date, hasta: Date): number {
  const dia = 24 * 60 * 60 * 1000;
  const inicio = Date.UTC(
    desde.getUTCFullYear(),
    desde.getUTCMonth(),
    desde.getUTCDate(),
  );
  const fin = Date.UTC(
    hasta.getUTCFullYear(),
    hasta.getUTCMonth(),
    hasta.getUTCDate(),
  );
  return Math.floor((fin - inicio) / dia);
}

// Teléfono venezolano a formato internacional para wa.me:
// 0424... -> 58424... ; si ya empieza por 58 se deja como está.
function telefonoWaMe(telefono: string): string {
  const digitos = telefono.replace(/\D/g, "");
  if (digitos.startsWith("0")) return `58${digitos.slice(1)}`;
  return digitos;
}

function calcularPorVolver(citas: CitaAdmin[], ahora: Date): PorVolver[] {
  // Última cita no cancelada por cliente + servicio.
  const ultimas = new Map<string, CitaAdmin>();
  for (const cita of citas) {
    if (cita.estado === "cancelada") continue;
    const clave = `${cita.cliente_id}|${cita.servicio_id}`;
    const actual = ultimas.get(clave);
    if (
      !actual ||
      new Date(cita.fecha_hora_inicio) > new Date(actual.fecha_hora_inicio)
    ) {
      ultimas.set(clave, cita);
    }
  }

  const resultado: PorVolver[] = [];
  for (const cita of ultimas.values()) {
    const diasRetorno = cita.servicios?.dias_para_retorno ?? null;
    // Sin tiempo de retorno, el servicio no genera recordatorio.
    if (diasRetorno === null) continue;
    const fechaCita = new Date(cita.fecha_hora_inicio);
    // Si la última cita es futura, el cliente ya tiene cita: no vuelve.
    if (fechaCita > ahora) continue;
    const diasPasados = diasEntre(fechaCita, ahora);
    if (diasPasados < diasRetorno) continue;
    if (!cita.clientes) continue;
    resultado.push({
      clienteId: cita.cliente_id,
      servicioId: cita.servicio_id,
      nombre: cita.clientes.nombre,
      telefono: cita.clientes.telefono_whatsapp,
      servicioNombre: cita.servicios?.nombre ?? "Servicio",
      ultimaCita: cita.fecha_hora_inicio,
      ultimoEstado: cita.estado,
      diasPasados,
      diasRetorno,
      diasRetraso: diasPasados - diasRetorno,
    });
  }
  // Primero los que llevan más retraso.
  resultado.sort((a, b) => b.diasRetraso - a.diasRetraso);
  return resultado;
}

type Filtro = "todas" | "pendiente_pago" | "confirmada" | "cancelada";

const ETIQUETAS_ESTADO: Record<EstadoCita, string> = {
  pendiente_pago: "Pendiente de pago",
  confirmada: "Confirmada",
  completada: "Completada",
  cancelada: "Cancelada",
};

const COLORES_ESTADO: Record<EstadoCita, string> = {
  pendiente_pago: "bg-amber-100 text-amber-800",
  confirmada: "bg-emerald-100 text-emerald-800",
  completada: "bg-slate-100 text-slate-600",
  cancelada: "bg-red-100 text-red-700",
};

function formatFechaHora(inicio: string): { fecha: string; hora: string } {
  const d = new Date(inicio);
  const fecha = new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
  const hora = new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return { fecha, hora };
}

export default function PanelDueno({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);

  const [negocio, setNegocio] = useState<Negocio | null>(null);
  const [cargando, setCargando] = useState(true);
  const [noEncontrado, setNoEncontrado] = useState(false);

  const [pin, setPin] = useState("");
  const [desbloqueado, setDesbloqueado] = useState(false);
  const [errorPin, setErrorPin] = useState<string | null>(null);

  const [citas, setCitas] = useState<CitaAdmin[]>([]);
  const [cargandoCitas, setCargandoCitas] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [vista, setVista] = useState<"citas" | "por_volver">("citas");
  const [error, setError] = useState<string | null>(null);
  const [actualizandoId, setActualizandoId] = useState<string | null>(null);

  // Cargar negocio por slug.
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setCargando(false);
      return;
    }
    let cancelado = false;
    (async () => {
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
      setNegocio(data as Negocio);
      try {
        if (
          sessionStorage.getItem(`admin-unlocked-${slug}`) === "1"
        ) {
          setDesbloqueado(true);
        }
      } catch {
        // sessionStorage no disponible: se pide el PIN de nuevo.
      }
      setCargando(false);
    })();
    return () => {
      cancelado = true;
    };
  }, [slug]);

  const cargarCitas = useCallback(async () => {
    if (!negocio) return;
    setCargandoCitas(true);
    setError(null);
    const { data, error: err } = await supabase
      .from("citas")
      .select("id, cliente_id, servicio_id, fecha_hora_inicio, fecha_hora_fin, estado, comprobante_url, clientes(nombre, telefono_whatsapp), servicios(nombre, dias_para_retorno)")
      .eq("negocio_id", negocio.id)
      .order("fecha_hora_inicio", { ascending: true });
    if (err) {
      setError(`No se pudieron cargar las citas: ${err.message}`);
      setCitas([]);
    } else {
      setCitas((data ?? []) as unknown as CitaAdmin[]);
    }
    setCargandoCitas(false);
  }, [negocio]);

  useEffect(() => {
    if (desbloqueado && negocio) {
      void cargarCitas();
    }
  }, [desbloqueado, negocio, cargarCitas]);

  function entrarConPin() {
    if (!negocio) return;
    if (!negocio.pin_admin) {
      setErrorPin(
        "Este negocio aún no tiene PIN. Corre la migración de la Entrega 2 en Supabase.",
      );
      return;
    }
    if (pin.trim() === negocio.pin_admin) {
      setDesbloqueado(true);
      setErrorPin(null);
      try {
        sessionStorage.setItem(`admin-unlocked-${slug}`, "1");
      } catch {
        // Sin sessionStorage, la sesión dura solo esta visita.
      }
    } else {
      setErrorPin("PIN incorrecto. Inténtalo de nuevo.");
    }
  }

  function salir() {
    setDesbloqueado(false);
    setPin("");
    setCitas([]);
    try {
      sessionStorage.removeItem(`admin-unlocked-${slug}`);
    } catch {
      // Sin sessionStorage no hay nada que borrar.
    }
  }

  async function cambiarEstado(cita: CitaAdmin, nuevo: EstadoCita) {
    const accion = nuevo === "confirmada" ? "aprobar" : "cancelar";
    if (
      !window.confirm(
        `¿Seguro que quieres ${accion} la cita de ${cita.clientes?.nombre ?? "este cliente"}?`,
      )
    ) {
      return;
    }
    setActualizandoId(cita.id);
    setError(null);
    const { error: err } = await supabase
      .from("citas")
      .update({ estado: nuevo })
      .eq("id", cita.id);
    if (err) {
      setError(`No se pudo ${accion} la cita: ${err.message}`);
    } else {
      await cargarCitas();
    }
    setActualizandoId(null);
  }

  const vocab = negocio?.vocabulario ?? {};
  const etiquetaCliente = vocab.cliente ?? "Cliente";
  const etiquetaServicio = vocab.servicio ?? "Servicio";
  const color = negocio?.color_primario ?? "#0E7490";

  const citasFiltradas =
    filtro === "todas" ? citas : citas.filter((c) => c.estado === filtro);
  const pendientes = citas.filter((c) => c.estado === "pendiente_pago").length;
  const porVolver = useMemo(() => calcularPorVolver(citas, new Date()), [citas]);

  if (!isSupabaseConfigured) {
    return (
      <main className="mx-auto max-w-md px-4 py-10">
        <h1 className="text-xl font-bold">Falta configurar Supabase</h1>
        <p className="mt-2 text-sm text-slate-600">
          Copia <code>.env.example</code> a <code>.env.local</code> y pon tu{" "}
          <code>NEXT_PUBLIC_SUPABASE_URL</code> y{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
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

  // Pantalla del PIN.
  if (!desbloqueado) {
    return (
      <main className="mx-auto max-w-md px-4 py-10">
        <header className="py-6 text-center">
          <div
            className="mx-auto flex h-20 w-20 items-center justify-center rounded-full text-2xl font-bold text-white"
            style={{ backgroundColor: color }}
          >
            {negocio.nombre.charAt(0)}
          </div>
          <h1 className="mt-3 text-2xl font-bold">{negocio.nombre}</h1>
          <p className="text-sm text-slate-500">Panel del dueño</p>
        </header>
        <label className="mt-2 block text-sm font-medium" htmlFor="pin">
          PIN del negocio
        </label>
        <input
          id="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") entrarConPin();
          }}
          placeholder="4 dígitos"
          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-center text-xl tracking-widest"
        />
        {errorPin && (
          <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {errorPin}
          </p>
        )}
        <button
          type="button"
          onClick={entrarConPin}
          className="mt-4 w-full rounded-xl px-4 py-3 font-semibold text-white"
          style={{ backgroundColor: color }}
        >
          Entrar
        </button>
        <p className="mt-3 text-center text-xs text-slate-500">
          Solo el dueño conoce este PIN. Si lo olvidas, se cambia en Supabase,
          en la tabla de negocios.
        </p>
      </main>
    );
  }

  // Panel con las citas.
  return (
    <main className="mx-auto max-w-md px-4 pb-10">
      <header className="flex items-center justify-between py-6">
        <div>
          <h1 className="text-2xl font-bold">{negocio.nombre}</h1>
          <p className="text-sm text-slate-500">
            Panel del dueño · {pendientes} pendiente
            {pendientes === 1 ? "" : "s"} de pago
          </p>
        </div>
        <button
          type="button"
          onClick={salir}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
        >
          Salir
        </button>
      </header>

      <div className="flex gap-2">
        {(
          [
            ["citas", `Citas`],
            ["por_volver", `Por volver (${porVolver.length})`],
          ] as ["citas" | "por_volver", string][]
        ).map(([valor, texto]) => (
          <button
            key={valor}
            type="button"
            onClick={() => setVista(valor)}
            className={`flex-1 rounded-xl px-3 py-2 text-sm font-semibold ${
              vista === valor ? "text-white" : "border border-slate-300 bg-white"
            }`}
            style={vista === valor ? { backgroundColor: color } : undefined}
          >
            {texto}
          </button>
        ))}
      </div>

      {vista === "citas" && (
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ["todas", "Todas"],
            ["pendiente_pago", "Pendientes"],
            ["confirmada", "Confirmadas"],
            ["cancelada", "Canceladas"],
          ] as [Filtro, string][]
        ).map(([valor, texto]) => (
          <button
            key={valor}
            type="button"
            onClick={() => setFiltro(valor)}
            className={`shrink-0 rounded-full px-3 py-2 text-sm font-semibold ${
              filtro === valor ? "text-white" : "border border-slate-300 bg-white"
            }`}
            style={filtro === valor ? { backgroundColor: color } : undefined}
          >
            {texto}
          </button>
        ))}
      </div>
      )}

      <button
        type="button"
        onClick={() => void cargarCitas()}
        disabled={cargandoCitas}
        className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60"
      >
        {cargandoCitas ? "Actualizando…" : "Actualizar lista"}
      </button>

      {error && (
        <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {vista === "por_volver" ? (
        porVolver.length === 0 ? (
          <p className="mt-4 text-sm text-slate-600">
            Nadie por volver por ahora. Aquí aparecen los clientes que ya
            cumplieron el tiempo de retorno de su servicio y no tienen una
            cita futura.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {porVolver.map((cliente) => {
              const { fecha } = formatFechaHora(cliente.ultimaCita);
              const mensaje = `Hola ${cliente.nombre}, te escribe ${negocio.nombre}. Ya te toca volver para tu ${etiquetaServicio.toLowerCase()} ${cliente.servicioNombre}: pasaron ${cliente.diasPasados} días desde tu última cita (${fecha}). Reserva de nuevo aquí: ${ENLACE_RESERVAS}/${slug}`;
              return (
                <article
                  key={`${cliente.clienteId}|${cliente.servicioId}`}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold">{cliente.nombre}</p>
                      <p className="text-sm text-slate-600">
                        {cliente.servicioNombre}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${COLORES_ESTADO[cliente.ultimoEstado]}`}
                    >
                      {ETIQUETAS_ESTADO[cliente.ultimoEstado]}
                    </span>
                  </div>
                  <p className="mt-2 text-sm capitalize">
                    Última cita: {fecha}
                  </p>
                  <p className="text-sm text-slate-600">
                    Hace {cliente.diasPasados} días · Retorno cada{" "}
                    {cliente.diasRetorno} días
                  </p>
                  <p className="mt-1 text-sm font-semibold" style={{ color }}>
                    {cliente.diasRetraso === 0
                      ? "Le toca volver hoy"
                      : `${cliente.diasRetraso} días de retraso`}
                  </p>
                  <a
                    href={`https://wa.me/${telefonoWaMe(cliente.telefono)}?text=${encodeURIComponent(mensaje)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 block rounded-xl px-4 py-3 text-center font-semibold text-white"
                    style={{ backgroundColor: color }}
                  >
                    Recordar por WhatsApp
                  </a>
                </article>
              );
            })}
          </div>
        )
      ) : cargandoCitas && citas.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">Cargando citas…</p>
      ) : citasFiltradas.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">
          No hay citas en esta lista.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {citasFiltradas.map((cita) => {
            const { fecha, hora } = formatFechaHora(cita.fecha_hora_inicio);
            const whatsapp = cita.clientes?.telefono_whatsapp.replace(
              /\D/g,
              "",
            );
            return (
              <article
                key={cita.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">
                      {cita.clientes?.nombre ?? "Sin nombre"}
                    </p>
                    <p className="text-sm text-slate-600">
                      {cita.servicios?.nombre ?? "Servicio"}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${COLORES_ESTADO[cita.estado]}`}
                  >
                    {ETIQUETAS_ESTADO[cita.estado]}
                  </span>
                </div>
                <p className="mt-2 text-sm capitalize">{fecha}</p>
                <p className="text-sm font-semibold">{hora}</p>
                {whatsapp && (
                  <a
                    href={`https://wa.me/${whatsapp}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-block text-sm font-semibold"
                    style={{ color }}
                  >
                    WhatsApp: {cita.clientes?.telefono_whatsapp}
                  </a>
                )}
                {cita.comprobante_url ? (
                  <a
                    href={cita.comprobante_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 block"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={cita.comprobante_url}
                      alt="Comprobante de pago"
                      className="max-h-64 w-full rounded-xl object-contain bg-slate-100"
                    />
                    <span className="mt-1 block text-center text-xs text-slate-500">
                      Toca la foto para verla completa
                    </span>
                  </a>
                ) : (
                  <p className="mt-2 text-sm text-slate-500">
                    Sin comprobante.
                  </p>
                )}
                {cita.estado === "pendiente_pago" && (
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      disabled={actualizandoId === cita.id}
                      onClick={() => void cambiarEstado(cita, "confirmada")}
                      className="flex-1 rounded-xl px-4 py-3 font-semibold text-white disabled:opacity-60"
                      style={{ backgroundColor: color }}
                    >
                      Aprobar
                    </button>
                    <button
                      type="button"
                      disabled={actualizandoId === cita.id}
                      onClick={() => void cambiarEstado(cita, "cancelada")}
                      className="flex-1 rounded-xl border border-red-300 px-4 py-3 font-semibold text-red-700 disabled:opacity-60"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {vista === "citas" ? (
        <p className="mt-4 text-center text-xs text-slate-500">
          Las citas se ordenan por fecha, de la más próxima a la más lejana.
        </p>
      ) : (
        <p className="mt-4 text-center text-xs text-slate-500">
          Solo aparecen los servicios con tiempo de retorno. Los que llevan
          más retraso salen primero.
        </p>
      )}
    </main>
  );
}
