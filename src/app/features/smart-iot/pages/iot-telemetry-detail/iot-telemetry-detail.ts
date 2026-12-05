import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { IotPageShell } from '../../components/iot-page-shell';
import { IotRangeLineChart } from '../../components/iot-range-line-chart';
import { DEVICE_STATUS_LABELS, ALERT_KIND_LABELS, deviceOrigin } from '../../model/telemetry.model';
import { ALERT_LIMIT, SmartIotStore } from '../../services/smart-iot-store';
import { ZoneDevice, correlation, countBy, meanResolutionMinutes, seriesStats } from '../../utils/iot-analytics';
import { IOT_FORMAT } from '../../utils/iot-format';

/** Telemetria y alertas: clima por hora, estadisticas, alertas y estado de cada dispositivo. */
@Component({
  selector: 'app-iot-telemetry-detail',
  standalone: true,
  imports: [IotPageShell, IotRangeLineChart],
  templateUrl: './iot-telemetry-detail.html',
  styleUrls: ['../../styles/smart-iot-page.css', './iot-telemetry-detail.css']
})
export class IotTelemetryDetail implements OnInit {
  readonly store = inject(SmartIotStore);
  private readonly route = inject(ActivatedRoute);
  readonly f = IOT_FORMAT;
  readonly alertLimit = ALERT_LIMIT;

  readonly selectedCode = signal<string | null>(null);

  ngOnInit(): void {
    this.store.ensureLoaded();
    this.route.queryParamMap.subscribe(params => this.selectedCode.set(params.get('device')));
  }

  readonly devices = computed(() => this.store.scopeDevices());

  readonly health = computed(() => {
    const devices = this.devices();
    return {
      total: devices.length,
      online: devices.filter(d => d.status === 'ACTIVE').length,
      breakdown: countBy(devices, d => d.status || 'DESCONOCIDO').map(c => ({ ...c, label: DEVICE_STATUS_LABELS[c.key] ?? c.key }))
    };
  });

  readonly openEpisodes = computed(() =>
    this.store.episodes().filter(e => !e.clearedAt).sort((a, b) => b.raisedAt.localeCompare(a.raisedAt))
  );
  readonly periodEpisodes = computed(() => {
    const from = this.store.data()?.from.toISOString() ?? '';
    return this.store.episodes().filter(e => e.raisedAt >= from);
  });
  readonly alertKinds = computed(() =>
    countBy(this.periodEpisodes(), e => e.kind).map(c => ({ ...c, label: ALERT_KIND_LABELS[c.key] ?? c.key }))
  );
  readonly mttr = computed(() => meanResolutionMinutes(this.periodEpisodes()));

  readonly scopeClimate = computed(() => {
    const readings = this.store.data()?.readings ?? {};
    const codes = this.devices().map(d => d.deviceCode);
    return {
      temperature: seriesStats(codes.flatMap(code => readings[code]?.TEMPERATURE ?? [])),
      humidity: seriesStats(codes.flatMap(code => readings[code]?.HUMIDITY ?? []))
    };
  });

  readonly climateDevices = computed(() => this.devices().filter(d => d.measuresClimate));

  readonly climateDevice = computed<ZoneDevice | null>(() => {
    const devices = this.climateDevices();
    return devices.find(d => d.deviceCode === this.selectedCode()) ?? devices[0] ?? null;
  });

  readonly climateSeries = computed(() => {
    const device = this.climateDevice();
    const readings = device ? this.store.data()?.readings[device.deviceCode] : undefined;
    const temperature = readings?.TEMPERATURE ?? [];
    const humidity = readings?.HUMIDITY ?? [];
    return {
      temperature,
      humidity,
      temperatureStats: seriesStats(temperature),
      humidityStats: seriesStats(humidity),
      correlation: correlation(temperature, humidity)
    };
  });

  /** Columna Origen (Seed / Simulado / Real, T-27): visible si algun dispositivo reporta firmware. */
  readonly showOrigin = computed(() => this.devices().some(device => deviceOrigin(device.firmwareVersion) !== null));

  selectDevice(code: string): void {
    this.selectedCode.set(code);
  }
}
