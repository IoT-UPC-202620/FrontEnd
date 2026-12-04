import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';

import {
  AccessAttempt,
  IotDeviceInfo,
  ReadingPoint,
  TelemetryAlert,
  TelemetryDevice,
  TelemetryMagnitude
} from '../model/telemetry.model';
import { SmartIotService } from './smart-iot.service';
import {
  LightSession,
  PERIOD_HOURS,
  PeriodKey,
  Zone,
  ZoneDevice,
  alertEpisodes,
  buildZones,
  lightSessions
} from '../utils/iot-analytics';

export const ATTEMPT_LIMIT = 500;
export const ALERT_LIMIT = 500;

export type DeviceReadings = Partial<Record<TelemetryMagnitude, ReadingPoint[]>>;

export interface SmartIotSnapshot {
  period: PeriodKey;
  registry: IotDeviceInfo[];
  telemetry: TelemetryDevice[];
  attempts: AccessAttempt[];
  previousAttempts: AccessAttempt[];
  alerts: TelemetryAlert[];
  /** Series horarias de temperatura, humedad y humedad del suelo por dispositivo */
  readings: Record<string, DeviceReadings>;
  /** Cambios de estado de las luces (LIGHT, sin agregar) por dispositivo */
  light: Record<string, ReadingPoint[]>;
  userNames: Record<number, string>;
  /** Cambios de estado de los aspersores (SPRINKLER, sin agregar) por dispositivo */
  sprinkler: Record<string, ReadingPoint[]>;
  from: Date;
  to: Date;
  previousFrom: Date;
  loadedAt: Date;
  failures: string[];
}

/**
 * Estado compartido de las paginas SmartIOT: periodo, zona seleccionada y los datos del backend.
 * Se carga una vez y se reutiliza al navegar entre Resumen, Iluminaria, Riego, Accesos y Telemetria.
 */
@Injectable({ providedIn: 'root' })
export class SmartIotStore {
  private readonly iot = inject(SmartIotService);

  readonly period = signal<PeriodKey>('7d');
  readonly selectedZoneKey = signal<string | null>(null);
  readonly loading = signal(false);
  readonly fatalError = signal('');
  readonly data = signal<SmartIotSnapshot | null>(null);

  /** Carga si no hay datos o si tienen mas de 2 minutos. */
  ensureLoaded(): void {
    const data = this.data();
    if (this.loading()) return;
    if (!data || data.period !== this.period() || Date.now() - data.loadedAt.getTime() > 120_000) this.load();
  }

  setPeriod(period: PeriodKey): void {
    if (period === this.period()) return;
    this.period.set(period);
    this.load();
  }

  selectZone(key: string | null): void {
    this.selectedZoneKey.set(this.selectedZoneKey() === key ? null : key);
  }

  load(): void {
    const period = this.period();
    const hours = PERIOD_HOURS[period];
    const to = new Date();
    const from = new Date(to.getTime() - hours * 3600_000);
    const previousFrom = new Date(from.getTime() - hours * 3600_000);
    const failures: string[] = [];
    const soft = <T>(source: Observable<T>, fallback: T, what: string): Observable<T> =>
      source.pipe(catchError(error => {
        console.error(`SmartIOT: ${what}`, error);
        failures.push(what);
        return of(fallback);
      }));

    this.loading.set(true);
    this.fatalError.set('');

    forkJoin({
      registry: soft(this.iot.getIotDevices(), [] as IotDeviceInfo[], 'registro de dispositivos (IoT-Access)'),
      telemetry: soft(this.iot.getTelemetryDevices(), [] as TelemetryDevice[], 'dispositivos de telemetría (IoT-Telemetry)'),
      attempts: soft(this.iot.getAccessAttemptsBetween(from, to, ATTEMPT_LIMIT), [] as AccessAttempt[], 'intentos de acceso'),
      previousAttempts: soft(this.iot.getAccessAttemptsBetween(previousFrom, from, ATTEMPT_LIMIT), [] as AccessAttempt[], 'intentos del periodo anterior'),
      alerts: soft(this.iot.getAllAlerts(), [] as TelemetryAlert[], 'alertas de telemetría'),
      userNames: this.iot.getUserNames().pipe(catchError(() => of({} as Record<number, string>)))
    }).subscribe(base => {
      const devices = buildZones(base.registry, base.telemetry).flatMap(zone => zone.devices);

      const hourlySeries = devices.flatMap(device => [
        ...(device.measuresClimate ? (['TEMPERATURE', 'HUMIDITY'] as TelemetryMagnitude[]) : []),
        ...(device.hasIrrigation ? (['SOIL_MOISTURE'] as TelemetryMagnitude[]) : [])
      ].map(magnitude => ({ device, magnitude })));
      const climate = hourlySeries.map(({ device, magnitude }) =>
        
this.iot.getReadingsBetween(device.deviceCode, magnitude, from, to, '1h').pipe(
          map(series => ({ code: device.deviceCode, magnitude, points: series?.points ?? [] })),
          catchError(() => of({ code: device.deviceCode, magnitude, points: [] as ReadingPoint[] }))
        )
      );
      const lights = devices.filter(device => device.hasLighting).map(device =>
        this.iot.getLightReadings(device.deviceCode, from, to).pipe(
          map(points => ({ code: device.deviceCode, points })),
          catchError(error => {
            console.error('SmartIOT: estados de iluminaria', error);
            if (!failures.includes('estados de iluminaria')) failures.push('estados de iluminaria');
            return of({ code: device.deviceCode, points: [] as ReadingPoint[] });
          })
        )
      );

      const sprinklers = devices.filter(device => device.hasIrrigation).map(device =>
        this.iot.getStateReadings(device.deviceCode, 'SPRINKLER', from, to).pipe(
          map(points => ({ code: device.deviceCode, points })),
          catchError(error => {
            console.error('SmartIOT: estados de los aspersores', error);
            if (!failures.includes('estados de los aspersores')) failures.push('estados de los aspersores');
            return of({ code: device.deviceCode, points: [] as ReadingPoint[] });
          })
        )
      );

      forkJoin({
        climate: climate.length ? forkJoin(climate) : of([]),
        lights: lights.length ? forkJoin(lights) : of([]),
        sprinklers: sprinklers.length ? forkJoin(sprinklers) : of([])
      }).subscribe(({ climate: series, lights: lightSeries, sprinklers: sprinklerSeries }) => {
        const readings: Record<string, DeviceReadings> = {};
        for (const item of series) {
          (readings[item.code] ??= {})[item.magnitude] = item.points;
        }
        const light: Record<string, ReadingPoint[]> = {};
        for (const item of lightSeries) light[item.code] = item.points;
        const sprinkler: Record<string, ReadingPoint[]> = {};
        for (const item of sprinklerSeries) sprinkler[item.code] = item.points;

        if (failures.length >= 5) {
          this.fatalError.set('No se pudo conectar con los servicios IoT. Verifica que el ApiGateway, IoT-Access e IoT-Telemetry estén en ejecución.');
        }
        this.data.set({
          ...base, period, readings, light, sprinkler, from, to, previousFrom, loadedAt: new Date(), failures: [...failures]
        });
        this.loading.set(false);
      });
    });
  }

  // ---------------- Zonas y alcance ----------------

  readonly zones = computed<Zone[]>(() => {
    const data = this.data();
    return data ? buildZones(data.registry, data.telemetry) : [];
  });

  readonly allDevices = computed<ZoneDevice[]>(() => this.zones().flatMap(zone => zone.devices));

  readonly selectedZone = computed(() => this.zones().find(zone => zone.key === this.selectedZoneKey()) ?? null);

  readonly scopeDevices = computed<ZoneDevice[]>(() => {
    const zone = this.selectedZone();
    return zone ? zone.devices : this.allDevices();
  });

  private readonly scopeCodes = computed(() => new Set(this.scopeDevices().map(device => device.deviceCode)));

  readonly deviceByCode = computed(() => new Map(this.allDevices().map(device => [device.deviceCode, device])));

  inScope<T extends { deviceCode: string }>(items: T[]): T[] {
    if (!this.selectedZone()) return items;
    const codes = this.scopeCodes();
    return items.filter(item => codes.has(item.deviceCode));
  }

  readonly attempts = computed(() => this.inScope(this.data()?.attempts ?? []));
  readonly previousAttempts = computed(() => this.inScope(this.data()?.previousAttempts ?? []));
  readonly alerts = computed(() => this.inScope(this.data()?.alerts ?? []));

  readonly attemptsTruncated = computed(() => (this.data()?.attempts.length ?? 0) >= ATTEMPT_LIMIT);
  readonly alertsTruncated = computed(() => (this.data()?.alerts.length ?? 0) >= ALERT_LIMIT);

  /** Codigos que aparecen en los intentos pero no estan en el registro: sin zona conocida. */
  readonly unknownAttemptDevices = computed(() => {
    const known = this.deviceByCode();
    return [...new Set((this.data()?.attempts ?? []).map(a => a.deviceCode))].filter(code => !known.has(code));
  });

  readonly allEpisodes = computed(() => alertEpisodes(this.data()?.alerts ?? []));
  readonly episodes = computed(() => alertEpisodes(this.alerts()));

  /** Sesiones encendido/apagado de todo el edificio (cada pagina filtra por zona si hace falta). */
  private sessionsOf(source: Record<string, ReadingPoint[]>, offMeansOnBefore: boolean): LightSession[] {
    const data = this.data();
    if (!data) return [];
    const devices = this.deviceByCode();
    return Object.entries(source)
      .flatMap(([code, points]) => {
        // Sin conexion: no se sabe si sigue encendido; la sesion abierta se corta en la ultima conexion
        const device = devices.get(code);
        const lastSeen = device?.lastSeenAt ? new Date(device.lastSeenAt) : null;
        const end = device && device.status !== 'ACTIVE' && lastSeen && lastSeen < data.to ? lastSeen : data.to;
        return lightSessions(code, points, data.from, end, offMeansOnBefore);
      })
      .sort((a, b) => b.on.localeCompare(a.on));
  }

  readonly allLightSessions = computed<LightSession[]>(() => this.sessionsOf(this.data()?.light ?? {}, true));

  readonly lightSessions = computed(() => this.inScope(this.allLightSessions()));

  readonly lightingDevices = computed(() => this.scopeDevices().filter(device => device.hasLighting));
  readonly anyLighting = computed(() => this.allDevices().some(device => device.hasLighting));

  /** Riegos: cada sesion va de que el aspersor se activa (1) a que se detiene (0). */
  readonly allSprinklerSessions = computed<LightSession[]>(() => this.sessionsOf(this.data()?.sprinkler ?? {}, false));
  readonly sprinklerSessions = computed(() => this.inScope(this.allSprinklerSessions()));
  readonly irrigationDevices = computed(() => this.scopeDevices().filter(device => device.hasIrrigation));
  readonly anyIrrigation = computed(() => this.allDevices().some(device => device.hasIrrigation));

  userName(userId: number | null): string | null {
    if (userId == null) return null;
    return this.data()?.userNames[userId] ?? `Usuario #${userId}`;
  }

  rangeLabel(): string {
    const data = this.data();
    if (!data) return '';
    const opts: Intl.DateTimeFormatOptions = data.period === '24h'
      ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
      : { day: '2-digit', month: 'short', year: 'numeric' };
    return `${data.from.toLocaleString('es-PE', opts)} – ${data.to.toLocaleString('es-PE', opts)}`;
  }
}
