/**
 * Estadisticas del panel SmartIOT calculadas en el navegador a partir de lo que
 * devuelve el backend (/iot/devices, /telemetry/*, /access/attempts).
 * Funciones puras: no hacen peticiones ni dependen de Angular.
 */
import { AccessAttempt, IotDeviceInfo, ReadingPoint, TelemetryAlert, TelemetryDevice } from '../model/telemetry.model';

export type PeriodKey = '24h' | '7d' | '30d';

export const PERIOD_HOURS: Record<PeriodKey, number> = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30 };

export const NO_LOCATION_KEY = '__sin-ubicacion__';

// ---------------- Zonas ----------------

/** Dispositivo unificado: registro (IoT-Access) + ultima telemetria (IoT-Telemetry). */
export interface ZoneDevice {
  deviceCode: string;
  deviceId: number | null;
  name: string;
  location: string;
  deviceType: string;
  capabilities: string[];
  status: string;
  lastSeenAt: string | null;
  firmwareVersion: string | null;
  temperature: number | null;
  humidity: number | null;
  readingAt: string | null;
  measuresClimate: boolean;
  /** Reporta el estado de las luces de presencia (magnitud LIGHT) */
  hasLighting: boolean;
  /** Ultimo estado reportado de las luces: true encendidas, false apagadas, null sin dato */
  lightOn: boolean | null;
  lightAt: string | null;
  /** Nodo de riego: humedad del suelo (SOIL_MOISTURE) y/o aspersor (SPRINKLER) */
  hasIrrigation: boolean;
  /** Ultimo estado reportado del aspersor: true regando, false detenido, null sin dato */
  sprinklerOn: boolean | null;
  sprinklerAt: string | null;
  soilMoisture: number | null;
  soilAt: string | null;
}

export interface Zone {
  key: string;
  label: string;
  devices: ZoneDevice[];
}

export function zoneKey(location: string | null | undefined): string {
  const normalized = (location ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
  return normalized || NO_LOCATION_KEY;
}

/** Agrupa los dispositivos por su `location`. Los que solo aparecen en Telemetry van a "Sin ubicación". */
export function buildZones(registry: IotDeviceInfo[], telemetry: TelemetryDevice[]): Zone[] {
  const telemetryByCode = new Map(telemetry.map(device => [device.deviceCode, device]));
  const devices: ZoneDevice[] = [];

  for (const device of registry) {
    if (device.status.toUpperCase() === 'DECOMMISSIONED') continue;
    devices.push(merge(device, telemetryByCode.get(device.deviceCode)));
    telemetryByCode.delete(device.deviceCode);
  }
  for (const orphan of telemetryByCode.values()) {
    devices.push(merge(null, orphan));
  }

  const zones = new Map<string, Zone>();
  for (const device of devices) {
    const key = zoneKey(device.location);
    let zone = zones.get(key);
    if (!zone) {
      zone = { key, label: key === NO_LOCATION_KEY ? 'Sin ubicación' : device.location.trim().replace(/\s+/g, ' '), devices: [] };
      zones.set(key, zone);
    }
    zone.devices.push(device);
  }

  return [...zones.values()]
    .map(zone => ({ ...zone, devices: zone.devices.sort((a, b) => a.deviceCode.localeCompare(b.deviceCode)) }))
    .sort((a, b) => (a.key === NO_LOCATION_KEY ? 1 : b.key === NO_LOCATION_KEY ? -1 : a.label.localeCompare(b.label, 'es')));
}

function merge(registry: IotDeviceInfo | null, telemetry: TelemetryDevice | undefined): ZoneDevice {
  const latest = (magnitude: string) => telemetry?.latest?.find(reading => reading.magnitude === magnitude);
  const temperature = latest('TEMPERATURE');
  const humidity = latest('HUMIDITY');
  const light = latest('LIGHT');
  const sprinkler = latest('SPRINKLER');
  const soil = latest('SOIL_MOISTURE');
  const capabilities = registry?.capabilities.map(c => c.toUpperCase()) ?? [];
  const readingAt = [temperature?.capturedAt, humidity?.capturedAt].filter((v): v is string => !!v).sort().pop() ?? null;

  return {
    deviceCode: registry?.deviceCode ?? telemetry?.deviceCode ?? '',
    deviceId: registry?.id ?? telemetry?.deviceId ?? null,
    name: registry?.name || telemetry?.name || registry?.deviceCode || telemetry?.deviceCode || '',
    location: registry?.location ?? '',
    deviceType: registry?.deviceType ?? '',
    capabilities,
    // El registro (IoT-Access) es la fuente del estado; Telemetry solo si el dispositivo no esta registrado.
    status: (registry?.status || telemetry?.connectionStatus || '').toUpperCase(),
    lastSeenAt: registry?.lastSeenAt ?? telemetry?.lastHeartbeatAt ?? null,
    firmwareVersion: registry?.firmwareVersion ?? null,
    temperature: temperature?.value ?? null,
    humidity: humidity?.value ?? null,
    readingAt,
    measuresClimate:
      capabilities.includes('TEMPERATURE') || capabilities.includes('HUMIDITY') || !!temperature || !!humidity,
    hasLighting: !!light,
    lightOn: light ? light.value >= 0.5 : null,
    lightAt: light?.capturedAt ?? null,
    hasIrrigation: (registry?.deviceType ?? '').toUpperCase() === 'IRRIGATION' || capabilities.includes('SPRINKLER')
      || capabilities.includes('SOIL_MOISTURE') || !!sprinkler || !!soil,
    sprinklerOn: sprinkler ? sprinkler.value >= 0.5 : null,
    sprinklerAt: sprinkler?.capturedAt ?? null,
    soilMoisture: soil?.value ?? null,
    soilAt: soil?.capturedAt ?? null
  };
}

// ---------------- Accesos ----------------

export interface AccessSummary {
  total: number;
  granted: number;
  denied: number;
  /** 0..1, null si no hay intentos */
  denialRate: number | null;
}

export function summarizeAccess(attempts: AccessAttempt[]): AccessSummary {
  const denied = attempts.filter(a => a.result === 'DENIED').length;
  return {
    total: attempts.length,
    granted: attempts.length - denied,
    denied,
    denialRate: attempts.length ? denied / attempts.length : null
  };
}

/** Variacion relativa (0.25 = +25 %). null si el periodo anterior no tiene base. */
export function relativeChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return (current - previous) / previous;
}

export interface TimeBucket {
  start: Date;
  label: string;
  granted: number;
  denied: number;
}

/** Intentos por hora (periodo 24 h) o por dia (7 d / 30 d), incluyendo los buckets vacios. */
export function accessTimeline(attempts: AccessAttempt[], from: Date, to: Date, period: PeriodKey): TimeBucket[] {
  const hourly = period === '24h';
  const start = new Date(from);
  if (hourly) {
    start.setMinutes(0, 0, 0);
  } else {
    start.setHours(0, 0, 0, 0);
  }

  const buckets: TimeBucket[] = [];
  for (let t = start.getTime(); t <= to.getTime(); t = nextStep(t, hourly)) {
    const date = new Date(t);
    buckets.push({ start: date, label: hourly ? `${pad(date.getHours())}:00` : `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`, granted: 0, denied: 0 });
  }

  for (const attempt of attempts) {
    const time = new Date(attempt.occurredAt).getTime();
    // Busqueda del bucket: lineal hacia atras es suficiente (<= 720 buckets, <= 500 intentos)
    for (let i = buckets.length - 1; i >= 0; i--) {
      if (time >= buckets[i].start.getTime()) {
        if (attempt.result === 'DENIED') buckets[i].denied++;
        else buckets[i].granted++;
        break;
      }
    }
  }
  return buckets;
}

/** Avanza una hora o un dia de calendario (respeta cambios de horario). */
function nextStep(time: number, hourly: boolean): number {
  const date = new Date(time);
  if (hourly) date.setHours(date.getHours() + 1);
  else date.setDate(date.getDate() + 1);
  return date.getTime();
}

export interface CountItem {
  key: string;
  count: number;
  share: number;
}

export function countBy<T>(items: T[], keyOf: (item: T) => string): CountItem[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = keyOf(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const total = items.length || 1;
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count, share: count / total }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** Matriz 7 x 24 (lunes = 0) con el numero de intentos por dia de la semana y hora local. */
export function weekdayHourMatrix(attempts: AccessAttempt[]): number[][] {
  const matrix = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const attempt of attempts) {
    const date = new Date(attempt.occurredAt);
    const weekday = (date.getDay() + 6) % 7;
    matrix[weekday][date.getHours()]++;
  }
  return matrix;
}

export interface CardRanking {
  card: string;
  denied: number;
  lastReason: string;
  lastAt: string;
  devices: string[];
}

/** Tarjetas con mas intentos denegados. El UID llega enmascarado desde el backend. */
export function topDeniedCards(attempts: AccessAttempt[], limit = 5): CardRanking[] {
  const byCard = new Map<string, CardRanking>();
  for (const attempt of attempts) {
    if (attempt.result !== 'DENIED') continue;
    const card = attempt.rfidUidMasked ?? 'Sin tarjeta';
    const entry = byCard.get(card) ?? { card, denied: 0, lastReason: attempt.reason, lastAt: attempt.occurredAt, devices: [] };
    entry.denied++;
    if (attempt.occurredAt > entry.lastAt) {
      entry.lastAt = attempt.occurredAt;
      entry.lastReason = attempt.reason;
    }
    if (!entry.devices.includes(attempt.deviceCode)) entry.devices.push(attempt.deviceCode);
    byCard.set(card, entry);
  }
  return [...byCard.values()].sort((a, b) => b.denied - a.denied || b.lastAt.localeCompare(a.lastAt)).slice(0, limit);
}

// ---------------- Telemetria ----------------

export interface SeriesStats {
  /** Promedio ponderado por numero de lecturas de cada hora */
  mean: number;
  min: number;
  max: number;
  /** Desviacion estandar de los promedios horarios; null con menos de 2 intervalos */
  stdDev: number | null;
  /** Promedio de (max - min) de cada dia calendario con al menos 2 intervalos; null si no hay ninguno */
  dailyRange: number | null;
  readings: number;
  /** Intervalo con la lectura minima/maxima; null con un solo intervalo (no hay con que comparar) */
  minAt: string | null;
  maxAt: string | null;
}

export function seriesStats(points: ReadingPoint[]): SeriesStats | null {
  if (!points.length) return null;

  let weighted = 0;
  let weight = 0;
  let min = points[0];
  let max = points[0];
  for (const point of points) {
    const count = point.count > 0 ? point.count : 1;
    weighted += point.value * count;
    weight += count;
    if (point.min < min.min) min = point;
    if (point.max > max.max) max = point;
  }

  const average = points.reduce((sum, p) => sum + p.value, 0) / points.length;
  const variance = points.reduce((sum, p) => sum + (p.value - average) ** 2, 0) / points.length;

  // Un dia con un solo intervalo no dice nada de la variacion del dia: se excluye
  const days = new Map<string, { min: number; max: number; n: number }>();
  for (const point of points) {
    const date = new Date(point.t);
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    const day = days.get(key);
    days.set(key, day
      ? { min: Math.min(day.min, point.min), max: Math.max(day.max, point.max), n: day.n + 1 }
      : { min: point.min, max: point.max, n: 1 });
  }
  const ranges = [...days.values()].filter(day => day.n >= 2).map(day => day.max - day.min);
  const comparable = points.length >= 2;

  return {
    mean: weighted / weight,
    min: min.min,
    max: max.max,
    stdDev: comparable ? Math.sqrt(variance) : null,
    dailyRange: ranges.length ? ranges.reduce((a, b) => a + b, 0) / ranges.length : null,
    readings: points.reduce((sum, p) => sum + (p.count > 0 ? p.count : 0), 0),
    minAt: comparable ? min.t : null,
    maxAt: comparable ? max.t : null
  };
}

/** Correlacion de Pearson entre dos series alineadas por timestamp. null con menos de 3 pares. */
export function correlation(a: ReadingPoint[], b: ReadingPoint[]): number | null {
  const byTime = new Map(b.map(point => [new Date(point.t).getTime(), point.value]));
  const pairs: Array<[number, number]> = [];
  for (const point of a) {
    const other = byTime.get(new Date(point.t).getTime());
    if (other !== undefined) pairs.push([point.value, other]);
  }
  if (pairs.length < 3) return null;

  const meanX = pairs.reduce((s, [x]) => s + x, 0) / pairs.length;
  const meanY = pairs.reduce((s, [, y]) => s + y, 0) / pairs.length;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (const [x, y] of pairs) {
    cov += (x - meanX) * (y - meanY);
    varX += (x - meanX) ** 2;
    varY += (y - meanY) ** 2;
  }
  if (!varX || !varY) return null;
  return cov / Math.sqrt(varX * varY);
}

// ---------------- Conteos por dia / hora ----------------

export interface CountBucket {
  start: Date;
  label: string;
  count: number;
}

/** Cuenta fechas por hora (hourly) o por dia calendario en [from, to], incluyendo los buckets vacios. */
export function countSeries(times: string[], from: Date, to: Date, hourly: boolean): CountBucket[] {
  const start = new Date(from);
  if (hourly) start.setMinutes(0, 0, 0);
  else start.setHours(0, 0, 0, 0);

  const buckets: CountBucket[] = [];
  for (let t = start.getTime(); t <= to.getTime(); t = nextStep(t, hourly)) {
    const date = new Date(t);
    buckets.push({
      start: date,
      label: hourly
        ? `${pad(date.getHours())}:00`
        : `${date.toLocaleDateString('es-PE', { weekday: 'short' }).replace('.', '')} ${date.getDate()}`,
      count: 0
    });
  }
  for (const value of times) {
    const time = new Date(value).getTime();
    for (let i = buckets.length - 1; i >= 0; i--) {
      if (time >= buckets[i].start.getTime()) {
        buckets[i].count++;
        break;
      }
    }
  }
  return buckets;
}

export interface BucketStats {
  total: number;
  /** Promedio por bucket (todos los buckets del periodo cuentan, tambien los vacios) */
  mean: number;
  min: number;
  max: number;
  /** Indices de los buckets con el maximo (para resaltarlos) */
  maxIndexes: number[];
}

export function bucketStats(buckets: CountBucket[]): BucketStats | null {
  if (!buckets.length) return null;
  const counts = buckets.map(b => b.count);
  const max = Math.max(...counts);
  const total = counts.reduce((a, b) => a + b, 0);
  return {
    total,
    mean: total / buckets.length,
    min: Math.min(...counts),
    max,
    maxIndexes: max > 0 ? counts.flatMap((c, i) => (c === max ? [i] : [])) : []
  };
}

// ---------------- Iluminaria (magnitud LIGHT) ----------------

export interface LightSession {
  deviceCode: string;
  /** Momento del encendido; si startedBefore, es el inicio del periodo */
  on: string;
  /** Momento del apagado; null si las luces siguen encendidas */
  off: string | null;
  /** Ya estaban encendidas al empezar el periodo: no cuenta como encendido del periodo */
  startedBefore: boolean;
  minutes: number;
}

/**
 * Convierte los cambios de estado (1 encendidas, 0 apagadas) en sesiones encendido -> apagado.
 * El firmware envia una lectura por cambio; las repetidas (p. ej. tras reiniciar) se ignoran.
 */
/**
 * Sesiones encendido/apagado a partir de cambios de estado (1/0).
 * `offMeansOnBefore`: si el primer dato del periodo es "apagado", estaba encendido desde antes.
 * Vale para las luces (el nodo solo reporta cambios), no para los aspersores, que tambien
 * reportan su estado al conectarse.
 */
export function lightSessions(deviceCode: string, points: ReadingPoint[], from: Date, to: Date,
                              offMeansOnBefore = true): LightSession[] {
  const sorted = [...points].sort((a, b) => a.t.localeCompare(b.t));
  const sessions: LightSession[] = [];
  let openAt: string | null = null;
  let startedBefore = false;
  let state: boolean | null = null;

  for (const point of sorted) {
    const on = point.value >= 0.5;
    if (on === state) continue;
    if (on) {
      openAt = point.t;
      startedBefore = false;
    } else {
      // Primer dato del periodo es "apagado": estaban encendidas desde antes
      const start = openAt ?? (state === null && offMeansOnBefore ? from.toISOString() : null);
      if (start) {
        sessions.push({
          deviceCode,
          on: start,
          off: point.t,
          startedBefore: openAt ? startedBefore : true,
          minutes: (new Date(point.t).getTime() - new Date(start).getTime()) / 60_000
        });
      }
      openAt = null;
    }
    state = on;
  }
  if (openAt) {
    sessions.push({
      deviceCode,
      on: openAt,
      off: null,
      startedBefore,
      minutes: Math.max(0, (to.getTime() - new Date(openAt).getTime()) / 60_000)
    });
  }
  return sessions;
}

// ---------------- Alertas ----------------

export interface AlertEpisode {
  deviceCode: string;
  kind: string;
  raisedAt: string;
  clearedAt: string | null;
}

/**
 * Empareja cada RAISED con el siguiente CLEARED del mismo dispositivo y tipo.
 * El backend guarda una fila por cambio de estado, no un registro por incidente.
 */
export function alertEpisodes(alerts: TelemetryAlert[]): AlertEpisode[] {
  const sorted = [...alerts].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const open = new Map<string, AlertEpisode>();
  const episodes: AlertEpisode[] = [];

  for (const alert of sorted) {
    const key = `${alert.deviceCode}|${alert.kind}`;
    const state = (alert.state ?? '').toUpperCase();
    if (state === 'RAISED') {
      if (!open.has(key)) {
        const episode = { deviceCode: alert.deviceCode, kind: alert.kind, raisedAt: alert.occurredAt, clearedAt: null };
        open.set(key, episode);
        episodes.push(episode);
      }
    } else if (state === 'CLEARED') {
      const episode = open.get(key);
      if (episode) {
        episode.clearedAt = alert.occurredAt;
        open.delete(key);
      }
    }
  }
  return episodes;
}

/** Minutos promedio entre RAISED y CLEARED de los episodios cerrados. */
export function meanResolutionMinutes(episodes: AlertEpisode[]): number | null {
  const closed = episodes.filter(e => e.clearedAt);
  if (!closed.length) return null;
  const total = closed.reduce((sum, e) => sum + (new Date(e.clearedAt!).getTime() - new Date(e.raisedAt).getTime()), 0);
  return total / closed.length / 60_000;
}

function pad(value: number): string {
  return value.toString().padStart(2, '0');
}
