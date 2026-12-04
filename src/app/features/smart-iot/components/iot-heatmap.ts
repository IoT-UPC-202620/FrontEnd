import { Component, computed, input, signal } from '@angular/core';

const DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DAYS_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

// Rampa secuencial de un solo tono (marca Edifika), de claro a oscuro
const RAMP = ['#f7eaf5', '#ecc6e7', '#d98fcf', '#b94daa', '#8a0b80', '#5c0755'];

/** Intentos por dia de la semana y hora (hora local del navegador). */
@Component({
  selector: 'app-iot-heatmap',
  standalone: true,
  template: `
    <div class="grid" role="table" [attr.aria-label]="label()">
      <div class="corner" role="presentation"></div>
      @for (hour of hours; track hour) {
        <div class="hour" role="columnheader">{{ hour % 3 === 0 ? hour : '' }}</div>
      }
      @for (row of cells(); track $index; let day = $index) {
        <div class="day" role="rowheader">{{ days[day] }}</div>
        @for (cell of row; track cell.hour) {
          <div class="cell" role="cell" [style.background]="cell.color" [class.zero]="!cell.value"
               [attr.aria-label]="daysLong[day] + ' ' + cell.hour + ':00, ' + cell.value"
               (mouseenter)="hover.set({ day, hour: cell.hour, value: cell.value })" (mouseleave)="hover.set(null)"></div>
        }
      }
    </div>
    <div class="foot">
      <span class="hint">
        @if (hover(); as h) {
          <strong>{{ daysLong[h.day] }} {{ pad(h.hour) }}:00–{{ pad(h.hour) }}:59</strong> · {{ h.value }} {{ unit() }}
        } @else {
          Pasa el cursor por una celda para ver el detalle
        }
      </span>
      <span class="scale" aria-hidden="true">
        0 @for (color of ramp; track color) { <i [style.background]="color"></i> } {{ max() }}
      </span>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .grid { display: grid; grid-template-columns: 34px repeat(24, minmax(0, 1fr)); gap: 2px; }
    .hour, .day { font-size: 10px; color: var(--iot-text-2); font-variant-numeric: tabular-nums; }
    .hour { text-align: left; height: 14px; }
    .day { display: flex; align-items: center; font-size: 11px; }
    .cell { aspect-ratio: 1.25; min-height: 14px; border-radius: 3px; }
    .cell.zero { background: #f6f3f6 !important; }
    .cell:hover { outline: 2px solid var(--iot-text-1); outline-offset: -1px; }
    .foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 10px; font-size: 12px; color: var(--iot-text-2); flex-wrap: wrap; }
    .hint strong { color: var(--iot-text-1); text-transform: capitalize; }
    .scale { display: inline-flex; align-items: center; gap: 2px; font-variant-numeric: tabular-nums; }
    .scale i { width: 14px; height: 10px; border-radius: 2px; display: inline-block; }
  `]
})
export class IotHeatmap {
  readonly matrix = input.required<number[][]>();
  readonly unit = input('intentos');
  readonly label = input('Mapa de calor');

  readonly days = DAYS;
  readonly daysLong = DAYS_LONG;
  readonly ramp = RAMP;
  readonly hours = Array.from({ length: 24 }, (_, i) => i);
  readonly hover = signal<{ day: number; hour: number; value: number } | null>(null);

  readonly max = computed(() => Math.max(0, ...this.matrix().flat()));

  readonly cells = computed(() => {
    const max = this.max() || 1;
    return this.matrix().map(row =>
      row.map((value, hour) => ({
        hour,
        value,
        color: value ? RAMP[Math.min(RAMP.length - 1, Math.floor((value / max) * (RAMP.length - 1e-9)))] : ''
      }))
    );
  });

  pad(value: number): string {
    return value.toString().padStart(2, '0');
  }
}
