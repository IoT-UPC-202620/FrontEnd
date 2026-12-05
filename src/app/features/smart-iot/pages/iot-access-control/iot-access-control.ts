import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { IotAccessTimelineChart } from '../../components/iot-access-timeline-chart';
import { IotDailyBars } from '../../components/iot-daily-bars';
import { IotHeatmap } from '../../components/iot-heatmap';
import { IotPageShell } from '../../components/iot-page-shell';
import { ACCESS_REASON_LABELS, AccessAttempt } from '../../model/telemetry.model';
import { ATTEMPT_LIMIT, SmartIotStore } from '../../services/smart-iot-store';
import {
  accessTimeline,
  bucketStats,
  countBy,
  countSeries,
  relativeChange,
  summarizeAccess,
  topDeniedCards,
  weekdayHourMatrix
} from '../../utils/iot-analytics';
import { IOT_FORMAT } from '../../utils/iot-format';

const PAGE = 15;

/** Control de accesos (Figma): KPIs de denegados, por dia, motivos, horario, tarjetas, puertas y registro. */
@Component({
  selector: 'app-iot-access-control',
  standalone: true,
  imports: [RouterLink, IotPageShell, IotDailyBars, IotAccessTimelineChart, IotHeatmap],
  templateUrl: './iot-access-control.html',
  styleUrls: ['../../styles/smart-iot-page.css', './iot-access-control.css']
})
export class IotAccessControl implements OnInit {
  readonly store = inject(SmartIotStore);
  readonly f = IOT_FORMAT;
  readonly attemptLimit = ATTEMPT_LIMIT;

  readonly heatmapMode = signal<'all' | 'denied'>('denied');
  readonly logMode = signal<'denied' | 'all'>('denied');
  readonly logLimit = signal(PAGE);

  ngOnInit(): void {
    this.store.ensureLoaded();
  }

  readonly hourly = computed(() => this.store.period() === '24h');
  readonly unit = computed(() => (this.hourly() ? 'hora' : 'día'));

  readonly access = computed(() => summarizeAccess(this.store.attempts()));
  readonly previous = computed(() => summarizeAccess(this.store.previousAttempts()));
  readonly deniedChange = computed(() => relativeChange(this.access().denied, this.previous().denied));
  readonly denialRateChange = computed(() => {
    const now = this.access().denialRate;
    const before = this.previous().denialRate;
    return now === null || before === null ? null : (now - before) * 100;
  });

  private readonly denied = computed(() => this.store.attempts().filter(a => a.result === 'DENIED'));

  readonly deniedSeries = computed(() => {
    const data = this.store.data();
    return data ? countSeries(this.denied().map(a => a.occurredAt), data.from, data.to, this.hourly()) : [];
  });
  readonly deniedStats = computed(() => bucketStats(this.deniedSeries()));
  readonly peakBuckets = computed(() => (this.deniedStats()?.maxIndexes ?? []).map(i => this.deniedSeries()[i]));

  readonly timeline = computed(() => {
    const data = this.store.data();
    return data ? accessTimeline(this.store.attempts(), data.from, data.to, this.store.period()) : [];
  });

  readonly deniedReasons = computed(() =>
    countBy(this.denied(), a => a.reason).map(c => ({ ...c, label: ACCESS_REASON_LABELS[c.key] ?? c.key }))
  );
  readonly maxReason = computed(() => Math.max(1, ...this.deniedReasons().map(r => r.count)));

  readonly heatmap = computed(() => weekdayHourMatrix(this.heatmapMode() === 'denied' ? this.denied() : this.store.attempts()));
  readonly peak = computed(() => {
    let best = { day: 0, hour: 0, value: 0 };
    this.heatmap().forEach((row, day) => row.forEach((value, hour) => {
      if (value > best.value) best = { day, hour, value };
    }));
    return best.value ? best : null;
  });

  readonly topCards = computed(() => topDeniedCards(this.store.attempts(), 6));

  readonly doorStats = computed(() => {
    const devices = this.store.deviceByCode();
    const groups = new Map<string, AccessAttempt[]>();
    for (const attempt of this.store.attempts()) {
      groups.set(attempt.deviceCode, [...(groups.get(attempt.deviceCode) ?? []), attempt]);
    }
    return [...groups.entries()]
      .map(([code, list]) => {
        const device = devices.get(code);
        return { code, name: device?.name ?? code, location: device?.location ?? '', ...summarizeAccess(list) };
      })
      .sort((a, b) => b.denied - a.denied || b.total - a.total);
  });

  // ---------------- Registro ----------------

  readonly logRows = computed(() => {
    const devices = this.store.deviceByCode();
    const source = this.logMode() === 'denied' ? this.denied() : this.store.attempts();
    return source.map(attempt => ({
      attempt,
      user: this.store.userName(attempt.userId),
      door: devices.get(attempt.deviceCode)?.name ?? attempt.deviceCode,
      zone: devices.get(attempt.deviceCode)?.location ?? ''
    }));
  });
  readonly visibleLog = computed(() => this.logRows().slice(0, this.logLimit()));

  setLogMode(mode: 'denied' | 'all'): void {
    this.logMode.set(mode);
    this.logLimit.set(PAGE);
  }

  showMore(): void {
    this.logLimit.update(limit => limit + PAGE * 2);
  }

  bucketLabel(start: Date): string {
    return this.hourly()
      ? start.toLocaleString('es-PE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
      : start.toLocaleDateString('es-PE', { weekday: 'long', day: '2-digit', month: 'short' });
  }
}
