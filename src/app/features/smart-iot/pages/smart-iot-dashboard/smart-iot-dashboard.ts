import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { IotPageShell } from '../../components/iot-page-shell';
import { SmartIotStore } from '../../services/smart-iot-store';
import { Zone, summarizeAccess } from '../../utils/iot-analytics';
import { IOT_FORMAT } from '../../utils/iot-format';

type SortKey = 'label' | 'online' | 'lightsOn' | 'attempts' | 'denied' | 'denialRate' | 'openAlerts' | 'temperature';

interface ZoneCard {
  zone: Zone;
  online: number;
  total: number;
  lightsOn: number;
  lightMinutes: number;
  attempts: number;
  denied: number;
  denialRate: number | null;
  openAlerts: number;
  temperature: number | null;
  doors: number;
  climate: number;
  lighting: number;
  irrigation: number;
  activations: number;
}

/**
 * Resumen SmartIOT (Figma "Resumen"): solo datos generales. El detalle de cada sistema
 * vive en su propia pagina (Iluminaria, Riego, Control de accesos, Telemetria).
 */
@Component({
  selector: 'app-smart-iot-dashboard',
  standalone: true,
  imports: [RouterLink, IotPageShell],
  templateUrl: './smart-iot-dashboard.html',
  styleUrls: ['../../styles/smart-iot-page.css', './smart-iot-dashboard.css']
})
export class SmartIotDashboard implements OnInit {
  readonly store = inject(SmartIotStore);
  readonly f = IOT_FORMAT;

  readonly sort = signal<{ key: SortKey; dir: 1 | -1 }>({ key: 'attempts', dir: -1 });

  ngOnInit(): void {
    this.store.ensureLoaded();
  }

  readonly scopeLabel = computed(() => this.store.selectedZone()?.label ?? 'Todo el edificio');

  // ---------------- KPIs de los tres sistemas ----------------

  readonly lighting = computed(() => {
    const sessions = this.store.lightSessions();
    const devices = this.store.lightingDevices();
    return {
      devices: devices.length,
      switchOns: sessions.filter(s => !s.startedBefore).length,
      minutes: sessions.reduce((sum, s) => sum + s.minutes, 0),
      onNow: devices.filter(d => d.lightOn === true && d.status === 'ACTIVE').length,
      online: devices.filter(d => d.status === 'ACTIVE').length
    };
  });

  readonly irrigation = computed(() => {
    const sessions = this.store.sprinklerSessions();
    const devices = this.store.irrigationDevices();
    return {
      devices: devices.length,
      activations: sessions.filter(s => !s.startedBefore).length,
      minutes: sessions.reduce((sum, s) => sum + s.minutes, 0),
      wateringNow: devices.filter(d => d.sprinklerOn === true && d.status === 'ACTIVE').length,
      online: devices.filter(d => d.status === 'ACTIVE').length
    };
  });

  readonly access = computed(() => summarizeAccess(this.store.attempts()));

  readonly deniedZones = computed(() => {
    const byCode = this.store.deviceByCode();
    const zones = new Set(
      this.store.attempts().filter(a => a.result === 'DENIED').map(a => byCode.get(a.deviceCode)?.location.trim() || 'Sin ubicación')
    );
    return zones.size;
  });

  readonly openEpisodes = computed(() => this.store.episodes().filter(e => !e.clearedAt));

  // ---------------- Croquis y actividad por zona ----------------

  readonly zoneCards = computed<ZoneCard[]>(() => {
    const data = this.store.data();
    if (!data) return [];
    const episodes = this.store.allEpisodes();
    const sessions = this.store.allLightSessions();
    const watering = this.store.allSprinklerSessions();
    return this.store.zones().map(zone => {
      const codes = new Set(zone.devices.map(d => d.deviceCode));
      const summary = summarizeAccess(data.attempts.filter(a => codes.has(a.deviceCode)));
      const zoneSessions = sessions.filter(s => codes.has(s.deviceCode));
      const zoneWatering = watering.filter(s => codes.has(s.deviceCode));
      const temps = zone.devices.map(d => d.temperature).filter((v): v is number => v !== null);
      return {
        zone,
        online: zone.devices.filter(d => d.status === 'ACTIVE').length,
        total: zone.devices.length,
        lightsOn: zoneSessions.filter(s => !s.startedBefore).length,
        lightMinutes: zoneSessions.reduce((sum, s) => sum + s.minutes, 0),
        attempts: summary.total,
        denied: summary.denied,
        denialRate: summary.denialRate,
        openAlerts: episodes.filter(e => !e.clearedAt && codes.has(e.deviceCode)).length,
        temperature: temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null,
        doors: zone.devices.filter(d => d.deviceType.toUpperCase() === 'DOOR').length,
        climate: zone.devices.filter(d => d.measuresClimate).length,
        lighting: zone.devices.filter(d => d.hasLighting).length,
        irrigation: zone.devices.filter(d => d.hasIrrigation).length,
        activations: zoneWatering.filter(s => !s.startedBefore).length
      };
    });
  });

  readonly sortedZoneCards = computed(() => {
    const { key, dir } = this.sort();
    const value = (card: ZoneCard): number | string => {
      switch (key) {
        case 'label': return card.zone.label;
        case 'online': return card.total ? card.online / card.total : -1;
        case 'lightsOn': return card.lightsOn;
        case 'attempts': return card.attempts;
        case 'denied': return card.denied;
        case 'denialRate': return card.denialRate ?? -1;
        case 'openAlerts': return card.openAlerts;
        case 'temperature': return card.temperature ?? -Infinity;
      }
    };
    return [...this.zoneCards()].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      const cmp = typeof va === 'string' ? va.localeCompare(vb as string, 'es') : (va as number) - (vb as number);
      return cmp * dir;
    });
  });

  sortBy(key: SortKey): void {
    const current = this.sort();
    this.sort.set({ key, dir: current.key === key ? (current.dir === 1 ? -1 : 1) : key === 'label' ? 1 : -1 });
  }

  sortIcon(key: SortKey): string {
    const current = this.sort();
    return current.key !== key ? 'unfold_more' : current.dir === 1 ? 'arrow_upward' : 'arrow_downward';
  }

  // ---------------- Telemetria y alertas ----------------

  /** Tarjetas de telemetria: dispositivos con clima o luces del alcance, primero los que tienen alertas abiertas. */
  readonly telemetryCards = computed(() => {
    const open = this.store.allEpisodes().filter(e => !e.clearedAt);
    return this.store.scopeDevices()
      .filter(d => d.measuresClimate || d.hasLighting)
      .map(device => ({ device, openAlerts: open.filter(e => e.deviceCode === device.deviceCode).length }))
      .sort((a, b) => b.openAlerts - a.openAlerts || a.device.name.localeCompare(b.device.name, 'es'));
  });
}
