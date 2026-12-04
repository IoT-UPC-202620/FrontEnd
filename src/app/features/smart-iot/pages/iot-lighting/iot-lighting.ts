import { Component, OnInit, computed, inject, signal } from '@angular/core';

import { IotDailyBars } from '../../components/iot-daily-bars';
import { IotPageShell } from '../../components/iot-page-shell';
import { SmartIotStore } from '../../services/smart-iot-store';
import { bucketStats, countSeries } from '../../utils/iot-analytics';
import { IOT_FORMAT } from '../../utils/iot-format';

const PAGE = 15;
const STORAGE_KEY = 'edifika.smartiot.lighting-estimate';

interface Estimate { watts: number | null; tariff: number | null }

/**
 * Iluminaria (Figma) con datos reales: el ESP32 reporta la magnitud LIGHT (1 encendidas, 0 apagadas)
 * cada vez que el sensor de presencia cambia el estado de las luces.
 * Consumo y costo solo se estiman si el usuario ingresa la potencia y la tarifa: no se inventan.
 */
@Component({
  selector: 'app-iot-lighting',
  standalone: true,
  imports: [IotPageShell, IotDailyBars],
  templateUrl: './iot-lighting.html',
  styleUrls: ['../../styles/smart-iot-page.css', './iot-lighting.css']
})
export class IotLighting implements OnInit {
  readonly store = inject(SmartIotStore);
  readonly f = IOT_FORMAT;

  readonly logLimit = signal(PAGE);
  readonly estimate = signal<Estimate>(readEstimate());

  ngOnInit(): void {
    this.store.ensureLoaded();
  }

  readonly hourly = computed(() => this.store.period() === '24h');
  readonly unit = computed(() => (this.hourly() ? 'hora' : 'día'));

  readonly sessions = computed(() => this.store.lightSessions());
  readonly switchOns = computed(() => this.sessions().filter(s => !s.startedBefore));

  readonly series = computed(() => {
    const data = this.store.data();
    return data ? countSeries(this.switchOns().map(s => s.on), data.from, data.to, this.hourly()) : [];
  });
  readonly stats = computed(() => bucketStats(this.series()));

  readonly totalMinutes = computed(() => this.sessions().reduce((sum, s) => sum + s.minutes, 0));
  /** Duracion media de los encendidos ya cerrados (con apagado registrado y empezados en el periodo). */
  readonly meanMinutes = computed(() => {
    const closed = this.switchOns().filter(s => s.off);
    return closed.length ? closed.reduce((sum, s) => sum + s.minutes, 0) / closed.length : null;
  });

  readonly kwh = computed(() => {
    const watts = this.estimate().watts;
    return watts ? (this.totalMinutes() / 60) * watts / 1000 : null;
  });
  readonly cost = computed(() => {
    const kwh = this.kwh();
    const tariff = this.estimate().tariff;
    return kwh !== null && tariff ? kwh * tariff : null;
  });

  readonly devices = computed(() => {
    const sessions = this.sessions();
    return this.store.lightingDevices().map(device => ({
      device,
      switchOns: sessions.filter(s => s.deviceCode === device.deviceCode && !s.startedBefore).length,
      minutes: sessions.filter(s => s.deviceCode === device.deviceCode).reduce((sum, s) => sum + s.minutes, 0)
    }));
  });

  readonly rows = computed(() => {
    const devices = this.store.deviceByCode();
    const watts = this.estimate().watts;
    return this.sessions().map(session => ({
      session,
      device: devices.get(session.deviceCode)?.name ?? session.deviceCode,
      zone: devices.get(session.deviceCode)?.location || 'Sin ubicación',
      kwh: watts ? (session.minutes / 60) * watts / 1000 : null
    }));
  });
  readonly visibleRows = computed(() => this.rows().slice(0, this.logLimit()));

  showMore(): void {
    this.logLimit.update(limit => limit + PAGE * 2);
  }

  setEstimate(field: keyof Estimate, event: Event): void {
    const raw = (event.target as HTMLInputElement).value.replace(',', '.');
    const value = raw.trim() === '' ? null : Number(raw);
    const next = { ...this.estimate(), [field]: value !== null && Number.isFinite(value) && value > 0 ? value : null };
    this.estimate.set(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* sin almacenamiento */ }
  }

  money(value: number | null): string {
    return value === null ? '—' : `S/ ${this.f.fmt(value, 2)}`;
  }

  bucketLabel(start: Date): string {
    return this.hourly()
      ? start.toLocaleString('es-PE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
      : start.toLocaleDateString('es-PE', { weekday: 'long', day: '2-digit', month: 'short' });
  }
}

function readEstimate(): Estimate {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return { watts: Number(stored?.watts) || null, tariff: Number(stored?.tariff) || null };
  } catch {
    return { watts: null, tariff: null };
  }
}
