import { Component, computed, input, signal } from '@angular/core';

import { ReadingPoint } from '../model/telemetry.model';
import { formatDateTime, formatNumber, formatTick, niceTicks, observeWidth } from './chart-utils';

const HEIGHT = 190;
const PAD = { top: 12, right: 12, bottom: 26, left: 38 };

/** Promedio por intervalo (linea) con la banda min-max de las lecturas de ese intervalo. */
@Component({
  selector: 'app-iot-range-line-chart',
  standalone: true,
  template: `
    @if (points().length < 2) {
      <div class="empty">{{ points().length ? 'Solo hay una lectura en el periodo.' : 'Sin lecturas en el periodo.' }}</div>
    } @else {
      <div class="plot" (mousemove)="onMove($event)" (mouseleave)="hover.set(null)">
        <svg [attr.width]="width()" [attr.height]="height" role="img" [attr.aria-label]="label()">
          @for (tick of geo().ticks; track tick.value) {
            <line class="grid" [attr.x1]="pad.left" [attr.x2]="width() - pad.right" [attr.y1]="tick.y" [attr.y2]="tick.y" />
            <text class="axis" [attr.x]="pad.left - 6" [attr.y]="tick.y + 4" text-anchor="end">{{ tick.label }}</text>
          }
          @for (tick of geo().xTicks; track tick.x) {
            <text class="axis" [attr.x]="tick.x" [attr.y]="height - 8" text-anchor="middle">{{ tick.label }}</text>
          }
          <path class="band" [attr.d]="geo().band" [style.fill]="color()" />
          <path class="line" [attr.d]="geo().line" [style.stroke]="color()" />
          @if (active(); as a) {
            <line class="crosshair" [attr.x1]="a.x" [attr.x2]="a.x" [attr.y1]="pad.top" [attr.y2]="height - pad.bottom" />
            <circle [attr.cx]="a.x" [attr.cy]="a.y" r="4.5" class="dot" [style.fill]="color()" />
          }
        </svg>
        @if (active(); as a) {
          <div class="tooltip" [style.left.px]="a.tipX" [style.top.px]="pad.top">
            <strong>{{ a.when }}</strong>
            <span>Promedio <b>{{ a.value }} {{ unit() }}</b></span>
            <span>Mín – máx <b>{{ a.min }} – {{ a.max }} {{ unit() }}</b></span>
            <span>Lecturas <b>{{ a.count }}</b></span>
          </div>
        }
      </div>
    }
  `,
  styles: [`
    :host { display: block; position: relative; }
    .plot { position: relative; }
    svg { display: block; overflow: visible; }
    .grid { stroke: var(--iot-grid); stroke-width: 1; }
    .axis { font-size: 11px; fill: var(--iot-text-2); font-variant-numeric: tabular-nums; }
    .band { opacity: 0.14; }
    .line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
    .crosshair { stroke: var(--iot-axis); stroke-width: 1; stroke-dasharray: 3 3; }
    .dot { stroke: #fff; stroke-width: 2; }
    .empty { padding: 28px 0; text-align: center; font-size: 13px; color: var(--iot-text-2); }
    .tooltip { position: absolute; transform: translateX(-50%); pointer-events: none; background: #fff; border: 1px solid var(--iot-border);
      border-radius: 8px; padding: 8px 10px; font-size: 12px; display: grid; gap: 3px; box-shadow: 0 6px 20px rgba(31,31,31,.12);
      white-space: nowrap; z-index: 2; color: var(--iot-text-1); }
    .tooltip span { display: flex; gap: 12px; color: var(--iot-text-2); }
    .tooltip b { margin-left: auto; color: var(--iot-text-1); font-variant-numeric: tabular-nums; }
  `]
})
export class IotRangeLineChart {
  readonly points = input.required<ReadingPoint[]>();
  readonly unit = input('');
  readonly color = input('#8A0B80');
  readonly label = input('Serie de lecturas');

  readonly width = observeWidth();
  readonly height = HEIGHT;
  readonly pad = PAD;
  readonly hover = signal<number | null>(null);

  private readonly times = computed(() => this.points().map(p => new Date(p.t).getTime()));

  readonly geo = computed(() => {
    const points = this.points();
    const times = this.times();
    const plotW = Math.max(1, this.width() - PAD.left - PAD.right);
    const plotH = HEIGHT - PAD.top - PAD.bottom;
    const ticks = niceTicks(Math.min(...points.map(p => p.min)), Math.max(...points.map(p => p.max)), 4);
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const t0 = times[0];
    const t1 = times[times.length - 1] || t0 + 1;
    const x = (t: number) => PAD.left + ((t - t0) / (t1 - t0 || 1)) * plotW;
    const y = (v: number) => PAD.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;

    // Un hueco de mas de 2 intervalos corta la linea: no se interpolan horas sin datos
    const step = medianStep(times);
    const segments: number[][] = [];
    times.forEach((t, i) => {
      if (i === 0 || t - times[i - 1] > step * 2.5) segments.push([]);
      segments[segments.length - 1].push(i);
    });

    const line = segments
      .map(seg => seg.map((i, k) => `${k ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(points[i].value).toFixed(1)}`).join(' '))
      .join(' ');
    const band = segments
      .filter(seg => seg.length > 1)
      .map(seg => {
        const upper = seg.map((i, k) => `${k ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(points[i].max).toFixed(1)}`).join(' ');
        const lower = [...seg].reverse().map(i => `L${x(times[i]).toFixed(1)},${y(points[i].min).toFixed(1)}`).join(' ');
        return `${upper} ${lower} Z`;
      })
      .join(' ');

    const spanHours = (t1 - t0) / 3600_000;
    const xCount = Math.max(2, Math.min(6, Math.floor(plotW / 110)));
    const xTicks = Array.from({ length: xCount }, (_, i) => {
      const t = t0 + ((t1 - t0) * i) / (xCount - 1);
      const date = new Date(t);
      const label = spanHours <= 30
        ? date.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
      return { x: x(t), label };
    });

    return { line, band, x, y, ticks: ticks.map(value => ({ value, y: y(value), label: formatTick(value) })), xTicks };
  });

  readonly active = computed(() => {
    const index = this.hover();
    if (index === null) return null;
    const point = this.points()[index];
    if (!point) return null;
    const { x, y } = this.geo();
    const px = x(this.times()[index]);
    return {
      x: px,
      y: y(point.value),
      tipX: Math.min(Math.max(px, 90), this.width() - 90),
      when: formatDateTime(point.t),
      value: formatNumber(point.value),
      min: formatNumber(point.min),
      max: formatNumber(point.max),
      count: point.count
    };
  });

  onMove(event: MouseEvent): void {
    const times = this.times();
    if (!times.length) return;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const plotW = Math.max(1, this.width() - PAD.left - PAD.right);
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left - PAD.left) / plotW));
    const target = times[0] + ratio * (times[times.length - 1] - times[0]);
    let best = 0;
    for (let i = 1; i < times.length; i++) {
      if (Math.abs(times[i] - target) < Math.abs(times[best] - target)) best = i;
    }
    this.hover.set(best);
  }
}

function medianStep(times: number[]): number {
  const diffs = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  return diffs.length ? diffs[Math.floor(diffs.length / 2)] : 3600_000;
}
