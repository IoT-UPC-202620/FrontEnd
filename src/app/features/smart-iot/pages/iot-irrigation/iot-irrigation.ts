import { Component, OnInit, computed, inject, signal } from '@angular/core';

import { IotDailyBars } from '../../components/iot-daily-bars';
import { IotPageShell } from '../../components/iot-page-shell';
import { SmartIotStore } from '../../services/smart-iot-store';
import { bucketStats, countSeries } from '../../utils/iot-analytics';
import { IOT_FORMAT } from '../../utils/iot-format';

const STORAGE_KEY = 'edifika.smartiot.irrigation-estimate';

interface Estimate { liters: number | null; tariff: number | null }

/**
 * Riego automatico (Figma). El backend todavia no modela regadores: los registros son
 * datos de demostracion y la pagina lo indica en todo momento.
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

  readonly zone = signal<string | null>(null);
  readonly estimate = signal<Estimate>(readEstimate());

  ngOnInit(): void {
    this.store.ensureLoaded();
  }

  private readonly all = computed(() => this.store.data()?.irrigation ?? []);
  readonly zones = computed(() => [...new Set(this.all().map(e => e.zone))].sort((a, b) => a.localeCompare(b, 'es')));
  readonly events = computed(() => {
    const zone = this.zone();
    return zone ? this.all().filter(e => e.zone === zone) : this.all();
  });

  /** Rango de los datos de demostracion (no del periodo seleccionado). */
  readonly range = computed(() => {
    const times = this.all().map(e => new Date(e.occurredAt).getTime());
    if (!times.length) return null;
    return { from: new Date(Math.min(...times)), to: new Date(Math.max(...times)) };
  });

  readonly series = computed(() => {
    const range = this.range();
    return range ? countSeries(this.events().map(e => e.occurredAt), range.from, range.to, false) : [];
  });
  readonly stats = computed(() => bucketStats(this.series()));

  readonly liters = computed(() => {
    const perActivation = this.estimate().liters;
    return perActivation ? this.events().length * perActivation : null;
  });
  readonly cost = computed(() => {
    const liters = this.liters();
    const tariff = this.estimate().tariff;
    return liters !== null && tariff ? (liters / 1000) * tariff : null;
  });

  rangeLabel(): string {
    const range = this.range();
    if (!range) return '';
    const opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' };
    return `${range.from.toLocaleDateString('es-PE', opts)} – ${range.to.toLocaleDateString('es-PE', opts)}`;
  }

  selectZone(zone: string | null): void {
    this.zone.set(this.zone() === zone ? null : zone);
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
    return { liters: Number(stored?.liters) || null, tariff: Number(stored?.tariff) || null };
  } catch {
    return { liters: null, tariff: null };
  }
}
