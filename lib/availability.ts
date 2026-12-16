// Cálculo de horas libres — zona horaria America/Caracas (UTC-4, sin DST).
// Caracas no tiene horario de verano, así que el offset fijo -04:00 es correcto.

export type CitaIntervalo = {
  fecha_hora_inicio: string; // ISO con zona, ej. 2026-12-16T09:00:00-04:00
  fecha_hora_fin: string;
};

export type CalcularHuecosInput = {
  /** Fecha en formato YYYY-MM-DD (día de Caracas). */
  fecha: string;
  horario_apertura: string; // "09:00"
  horario_cierre: string; // "17:00"
  duracionMinutos: number;
  /** Citas de ese negocio ese día. Las canceladas ya vienen filtradas,
   *  pero se vuelven a ignorar aquí por seguridad si traen estado. */
  citas: (CitaIntervalo & { estado?: string })[];
};

const OFFSET_CARACAS = "-04:00";

function parseHora(hora: string): { h: number; m: number } {
  const [h, m] = hora.split(":").map(Number);
  return { h, m: m || 0 };
}

/** Construye un Date para un día + hora en hora de Caracas. */
export function fechaHoraCaracas(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00${OFFSET_CARACAS}`);
}

/** Fecha de hoy en Caracas, YYYY-MM-DD. */
export function hoyEnCaracas(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Hora HH:MM de un Date, en Caracas. */
export function horaEnCaracas(date: Date): string {
  return new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/**
 * Genera los huecos libres en pasos de `duracionMinutos` desde la apertura
 * hasta el cierre (el último hueco debe terminar antes o en el cierre).
 * Excluye cualquier hueco que se solape con una cita no cancelada y,
 * si la fecha es hoy, los huecos que ya pasaron.
 */
export function calcularHuecosLibres({
  fecha,
  horario_apertura,
  horario_cierre,
  duracionMinutos,
  citas,
}: CalcularHuecosInput): string[] {
  const apertura = parseHora(horario_apertura);
  const cierre = parseHora(horario_cierre);
  const duracionMs = duracionMinutos * 60_000;

  const inicioDia = fechaHoraCaracas(
    fecha,
    `${String(apertura.h).padStart(2, "0")}:${String(apertura.m).padStart(2, "0")}`,
  );
  const finDia = fechaHoraCaracas(
    fecha,
    `${String(cierre.h).padStart(2, "0")}:${String(cierre.m).padStart(2, "0")}`,
  );

  const ocupados = citas
    .filter((c) => c.estado !== "cancelada")
    .map((c) => ({
      inicio: new Date(c.fecha_hora_inicio).getTime(),
      fin: new Date(c.fecha_hora_fin).getTime(),
    }))
    .filter((c) => Number.isFinite(c.inicio) && Number.isFinite(c.fin));

  const ahora = Date.now();
  const esHoy = fecha === hoyEnCaracas();
  const huecos: string[] = [];

  for (
    let inicio = inicioDia.getTime();
    inicio + duracionMs <= finDia.getTime();
    inicio += duracionMs
  ) {
    const fin = inicio + duracionMs;
    if (esHoy && fin <= ahora) continue; // ya pasó
    const solapa = ocupados.some((o) => inicio < o.fin && fin > o.inicio);
    if (!solapa) huecos.push(horaEnCaracas(new Date(inicio)));
  }

  return huecos;
}
