import { Component, computed, input, signal } from '@angular/core';

import { CountBucket } from '../utils/iot-analytics';
import { formatTick, niceTicks, observeWidth, roundedTopBar } from './chart-utils';

const HEIGHT = 210;
const PAD = { top: 12, right: 8, bottom: 26, left: 34 };

/** Barras por dia (u hora) con los maximos resaltados, como "Encendidos por día" del Figma. */
@Component({
  selector: 'app-iot-daily-bars',
  standalone: true,
  template: `
    <div class="plot">
      <svg [attr.width]="width()" [attr.height]="height" role="img" [attr.aria-label]="label()">
        @for (tick of geometry().ticks; track tick.value) {
          <line class="grid" [attr.x1]="pad.left" [attr.x2]="width() - pad.right" [attr.y1]="tick.y" [attr.y2]="tick.y" />
          <text class="axis" [attr.x]="pad.left - 6" [attr.y]="tick.y + 4" text-anchor="end">{{ tick.label }}</text>
        }
        @for (bar of geometry().bars; track bar.index) {
          @if (bar.path) { <path [class.peak]="bar.peak" class="bar" [attr.d]="bar.path" /> }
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
          <span>{{ unit() }} <b>{{ tip.count }}</b></span>
        </div>
      }
    </div>
    <div class="legend">
      <span><i class="swatch"></i>{{ unit() }}</span>
      @if (geometry().hasPeak) { <span><i class="swatch peak"></i>{{ hourly() ? 'Hora' : 'Día' }} con más {{ unit().toLowerCase() }}</span> }
    </div>
  `,
  styles: [`
    :host { display: block; position: relative; }
    .plot { position: relative; }
    svg { display: block; overflow: visible; }
    .grid { stroke: var(--iot-grid); stroke-width: 1; }
    .baseline { stroke: var(--iot-axis); stroke-width: 1; }
    .axis { font-size: 11px; fill: var(--iot-text-2); font-variant-numeric: tabular-nums; }
    .bar { fill: #dca6d6; }
    .bar.peak { fill: var(--iot-brand); }
    .hit { fill: transparent; }
    .hit:hover { fill: rgba(138, 11, 128, 0.05); }
    .legend { display: flex; gap: 16px; font-size: 12px; color: var(--iot-text-2); margin-top: 6px; }
    .legend span { display: inline-flex; align-items: center; gap: 6px; }
    .swatch { width: 10px; height: 10px; border-radius: 2px; display: inline-block; background: #dca6d6; }
    .swatch.peak { background: var(--iot-brand); }
    .tooltip { position: absolute; transform: translate(-50%, calc(-100% - 8px)); pointer-events: none; background: #fff;
      border: 1px solid var(--iot-border); border-radius: 8px; padding: 8px 10px; font-size: 12px; display: grid; gap: 4px;
      box-shadow: 0 6px 20px rgba(31, 31, 31, 0.12); white-space: nowrap; z-index: 2; color: var(--iot-text-1); }
    .tooltip b { padding-left: 12px; font-variant-numeric: tabular-nums; }
  `]
})
export class IotDailyBars {
  readonly buckets = input.required<CountBucket[]>();
  readonly unit = input('Eventos');
  readonly label = input('Eventos por día');
  readonly hourly = input(false);

  readonly width = observeWidth();
  readonly height = HEIGHT;
  readonly pad = PAD;
  readonly plotHeight = HEIGHT - PAD.top - PAD.bottom;
  readonly hover = signal<number | null>(null);

  readonly geometry = computed(() => {
    const buckets = this.buckets();
    const plotW = Math.max(0, this.width() - PAD.left - PAD.right);
    const maxValue = Math.max(0, ...buckets.map(b => b.count));
    const ticks = niceTicks(0, Math.max(1, maxValue), 4).filter(v => v >= 0 && Number.isInteger(v));
    const top = ticks[ticks.length - 1] || 1;
    const band = buckets.length ? plotW / buckets.length : plotW;
    const barW = Math.max(2, Math.min(68, band * 0.72));
    const labelEvery = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(plotW / 52))));
    const baseY = PAD.top + this.plotHeight;

    const bars = buckets.map((bucket, index) => {
      const bandX = PAD.left + index * band;
      const h = (bucket.count / top) * this.plotHeight;
      return {
        index, bandX, bandW: band, cx: bandX + band / 2, label: bucket.label,
        showLabel: index % labelEvery === 0,
        peak: maxValue > 0 && bucket.count === maxValue,
        path: bucket.count ? roundedTopBar(bandX + (band - barW) / 2, baseY - h, barW, h) : '',
        topY: baseY - h
      };
    });
    return {
      bars,
      hasPeak: maxValue > 0,
      ticks: ticks.map(value => ({ value, y: baseY - (value / top) * this.plotHeight, label: formatTick(value) }))
    };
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
    return { title, count: bucket.count, x, y: Math.max(bar.topY, PAD.top + 24) };
  });
}
