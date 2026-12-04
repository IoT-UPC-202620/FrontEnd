import { Component, computed, input, signal } from '@angular/core';

import { TimeBucket } from '../utils/iot-analytics';
import { formatTick, niceTicks, observeWidth, roundedTopBar } from './chart-utils';

const HEIGHT = 220;
const PAD = { top: 12, right: 8, bottom: 26, left: 34 };
const GAP = 2;

/** Intentos concedidos / denegados por hora o por dia (barras apiladas). */
@Component({
  selector: 'app-iot-access-timeline-chart',
  standalone: true,
  template: `
    <div class="legend" aria-hidden="true">
      <span><i class="swatch denied"></i>Denegados</span>
      <span><i class="swatch granted"></i>Concedidos</span>
    </div>
    <div class="plot">
      <svg [attr.width]="width()" [attr.height]="height" role="img"
           [attr.aria-label]="'Intentos de acceso por ' + (hourly() ? 'hora' : 'día')">
        @for (tick of geometry().ticks; track tick.value) {
          <line class="grid" [attr.x1]="pad.left" [attr.x2]="width() - pad.right" [attr.y1]="tick.y" [attr.y2]="tick.y" />
          <text class="axis" [attr.x]="pad.left - 6" [attr.y]="tick.y + 4" text-anchor="end">{{ tick.label }}</text>
        }
        @for (bar of geometry().bars; track bar.index) {
          @if (bar.grantedPath) { <path class="granted" [attr.d]="bar.grantedPath" /> }
          @if (bar.deniedPath) { <path class="denied" [attr.d]="bar.deniedPath" /> }
          @if (bar.showLabel) {
            <text class="axis" [attr.x]="bar.cx" [attr.y]="height - 8" text-anchor="middle">{{ bar.label }}</text>
          }
          <rect class="hit" [attr.x]="bar.bandX" [attr.y]="pad.top" [attr.width]="bar.bandW" [attr.height]="plotHeight"
                (mouseenter)="hover.set(bar.index)" (mouseleave)="hover.set(null)" />
        }
        <line class="baseline" [attr.x1]="pad.left" [attr.x2]="width() - pad.right" [attr.y1]="pad.top + plotHeight" [attr.y2]="pad.top + plotHeight" />
      </svg>
      @if (tooltip(); as tip) {
        <div class="tooltip" [style.left.px]="tip.x" [style.top.px]="tip.y">
          <strong>{{ tip.title }}</strong>
          <span><i class="swatch denied"></i>Denegados <b>{{ tip.denied }}</b></span>
          <span><i class="swatch granted"></i>Concedidos <b>{{ tip.granted }}</b></span>
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; position: relative; }
    .legend { display: flex; gap: 16px; font-size: 12px; color: var(--iot-text-2); margin-bottom: 8px; }
    .legend span, .tooltip span { display: inline-flex; align-items: center; gap: 6px; }
    .swatch { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
    .swatch.denied, .denied { background: var(--iot-series-1); fill: var(--iot-series-1); }
    .swatch.granted, .granted { background: var(--iot-series-2); fill: var(--iot-series-2); }
    .plot { position: relative; }
    svg { display: block; overflow: visible; }
    .grid { stroke: var(--iot-grid); stroke-width: 1; }
    .baseline { stroke: var(--iot-axis); stroke-width: 1; }
    .axis { font-size: 11px; fill: var(--iot-text-2); font-variant-numeric: tabular-nums; }
    .hit { fill: transparent; cursor: default; }
    .hit:hover { fill: rgba(138, 11, 128, 0.05); }
    .tooltip { position: absolute; transform: translate(-50%, calc(-100% - 8px)); pointer-events: none; background: #fff;
      border: 1px solid var(--iot-border); border-radius: 8px; padding: 8px 10px; font-size: 12px; display: grid; gap: 4px;
      box-shadow: 0 6px 20px rgba(31, 31, 31, 0.12); white-space: nowrap; z-index: 2; color: var(--iot-text-1); }
    .tooltip b { margin-left: auto; padding-left: 12px; font-variant-numeric: tabular-nums; }
  `]
})
export class IotAccessTimelineChart {
  readonly buckets = input.required<TimeBucket[]>();
  readonly hourly = input(false);

  readonly width = observeWidth();
  readonly height = HEIGHT;
  readonly pad = PAD;
  readonly plotHeight = HEIGHT - PAD.top - PAD.bottom;
  readonly hover = signal<number | null>(null);

  readonly geometry = computed(() => {
    const buckets = this.buckets();
    const plotW = Math.max(0, this.width() - PAD.left - PAD.right);
    const maxValue = Math.max(1, ...buckets.map(b => b.granted + b.denied));
    const ticks = niceTicks(0, maxValue, 4).filter(v => v >= 0 && Number.isInteger(v));
    const top = ticks[ticks.length - 1] || 1;
    const y = (v: number) => PAD.top + this.plotHeight - (v / top) * this.plotHeight;

    const band = buckets.length ? plotW / buckets.length : plotW;
    const barW = Math.max(2, Math.min(24, band * 0.62));
    const labelEvery = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(plotW / 48))));

    const bars = buckets.map((bucket, index) => {
      const bandX = PAD.left + index * band;
      const x = bandX + (band - barW) / 2;
      const grantedH = (bucket.granted / top) * this.plotHeight;
      const deniedH = (bucket.denied / top) * this.plotHeight;
      const baseY = PAD.top + this.plotHeight;
      // Concedidos abajo; denegados encima, separados por un hueco de 2 px
      const grantedPath = bucket.granted
        ? (bucket.denied ? rect(x, baseY - grantedH, barW, grantedH) : roundedTopBar(x, baseY - grantedH, barW, grantedH))
        : '';
      const deniedBase = bucket.granted ? baseY - grantedH - GAP : baseY;
      const deniedPath = bucket.denied ? roundedTopBar(x, deniedBase - deniedH, barW, Math.max(1, deniedH)) : '';
      return {
        index, bandX, bandW: band, cx: bandX + band / 2, label: bucket.label,
        showLabel: index % labelEvery === 0, grantedPath, deniedPath,
        topY: Math.min(deniedBase - deniedH, baseY - grantedH)
      };
    });

    return { bars, ticks: ticks.map(value => ({ value, y: y(value), label: formatTick(value) })) };
  });

  readonly tooltip = computed(() => {
    const index = this.hover();
    if (index === null) return null;
    const bucket = this.buckets()[index];
    const bar = this.geometry().bars[index];
    if (!bucket || !bar) return null;
    const title = this.hourly()
      ? bucket.start.toLocaleString('es-PE', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
      : bucket.start.toLocaleDateString('es-PE', { weekday: 'long', day: '2-digit', month: 'short' });
    const x = Math.min(Math.max(bar.cx, 80), this.width() - 80);
    return { title, granted: bucket.granted, denied: bucket.denied, x, y: Math.max(bar.topY, PAD.top + 24) };
  });
}

function rect(x: number, y: number, w: number, h: number): string {
  return `M${x},${y} H${x + w} V${y + h} H${x} Z`;
}
