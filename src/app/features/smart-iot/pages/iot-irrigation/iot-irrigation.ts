import { Component, OnInit, computed, inject, signal } from '@angular/core';

import { IotDailyBars } from '../../components/iot-daily-bars';
import { IotPageShell } from '../../components/iot-page-shell';
import { SmartIotStore } from '../../services/smart-iot-store';
import { bucketStats, countSeries } from '../../utils/iot-analytics';
import { IOT_FORMAT } from '../../utils/iot-format';

const PAGE = 15;
const STORAGE_KEY = 'edifika.smartiot.irrigation-flow';

interface Estimate { flow: number | null; tariff: number | null }

/**
 * Riego automatico (Figma) con datos reales: cada nodo de riego (ESP32 fisico o simulado en Wokwi)
 * reporta la humedad del suelo (SOIL_MOISTURE, %) y el estado del aspersor (SPRINKLER: 1 regando,
 * 0 detenido) cada vez que cambia. Agua y costo solo se estiman si el usuario ingresa caudal y tarifa.
 */
@Component({
  selector: 'app-iot-irrigation',
  standalone: true,
  imports: [IotPageShell, IotDailyBars],
  templateUrl: './iot-irrigation.html',
  styleUrls: ['../../styles/smart-iot-page.css', './iot-irrigation.css']
})
export class IotIrrigation implements OnInit {
  readonly store = inject(SmartIotStore);
  readonly f = IOT_FORMAT;

  readonly logLimit = signal(PAGE);
  readonly estimate = signal<Estimate>(readEstimate());

  ngOnInit(): void {
    this.store.ensureLoaded();
  }

  readonly hourly = computed(() => this.store.period() === '24h');
  readonly unit = computed(() => (this.hourly() ? 'hora' : 'día'));

  readonly sessions = computed(() => this.store.sprinklerSessions());
  readonly activations = computed(() => this.sessions().filter(s => !s.startedBefore));

  readonly series = computed(() => {
    const data = this.store.data();
    return data ? countSeries(this.activations().map(s => s.on), data.from, data.to, this.hourly()) : [];
  });
  readonly stats = computed(() => bucketStats(this.series()));

  readonly totalMinutes = computed(() => this.sessions().reduce((sum, s) => sum + s.minutes, 0));
  readonly meanMinutes = computed(() => {
    const closed = this.activations().filter(s => s.off);
    return closed.length ? closed.reduce((sum, s) => sum + s.minutes, 0) / closed.length : null;
  });

  /** Humedad del suelo actual: promedio de la ultima lectura de cada nodo del alcance. */
  readonly soilNow = computed(() => {
    const values = this.store.irrigationDevices().map(d => d.soilMoisture).filter((v): v is number => v !== null);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  });

  readonly liters = computed(() => {
    const flow = this.estimate().flow;
    return flow ? this.totalMinutes() * flow : null;
  });
  readonly cost = computed(() => {
    const liters = this.liters();
    const tariff = this.estimate().tariff;
    return liters !== null && tariff ? (liters / 1000) * tariff : null;
  });

  readonly devices = computed(() => {
    const sessions = this.sessions();
    const readings = this.store.data()?.readings ?? {};
    return this.store.irrigationDevices().map(device => {
      const soil = (readings[device.deviceCode]?.SOIL_MOISTURE ?? []);
      const own = sessions.filter(s => s.deviceCode === device.deviceCode);
      return {
        device,
        activations: own.filter(s => !s.startedBefore).length,
        minutes: own.reduce((sum, s) => sum + s.minutes, 0),
        soilMin: soil.length ? Math.min(...soil.map(p => p.min)) : null,
        soilMax: soil.length ? Math.max(...soil.map(p => p.max)) : null
      };
    });
  });

  readonly rows = computed(() => {
    const devices = this.store.deviceByCode();
    const flow = this.estimate().flow;
    return this.sessions().map(session => ({
      session,
      device: devices.get(session.deviceCode)?.name ?? session.deviceCode,
      zone: devices.get(session.deviceCode)?.location || 'Sin ubicación',
      liters: flow ? session.minutes * flow : null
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
}

function readEstimate(): Estimate {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return { flow: Number(stored?.flow) || null, tariff: Number(stored?.tariff) || null };
  } catch {
    return { flow: null, tariff: null };
  }
}
