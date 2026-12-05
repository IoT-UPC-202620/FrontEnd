import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { SmartIotStore } from '../services/smart-iot-store';
import { PeriodKey } from '../utils/iot-analytics';

export type IotTab = 'summary' | 'lighting' | 'irrigation' | 'access' | 'cards' | 'telemetry';

const TABS: Array<{ key: IotTab; label: string; route: string }> = [
  { key: 'summary', label: 'Resumen', route: '/app/smart-iot' },
  { key: 'lighting', label: 'Iluminaria', route: '/app/smart-iot/lighting' },
  { key: 'irrigation', label: 'Riego automático', route: '/app/smart-iot/irrigation' },
  { key: 'access', label: 'Control de accesos', route: '/app/smart-iot/access-control' },
  { key: 'cards', label: 'Tarjetas RFID', route: '/app/smart-iot/cards' }
];

/**
 * Encabezado comun de SmartIOT (como en el Figma): volver, titulo, pestañas y,
 * opcionalmente, la barra de filtros (zonas, periodo, rango, datos de demostracion).
 */
@Component({
  selector: 'app-iot-page-shell',
  standalone: true,
  imports: [RouterLink],
  template: `
    @if (back()) {
      <a class="back-link" routerLink="/app/smart-iot">
        <span class="material-icons-outlined" aria-hidden="true">arrow_back</span>Volver a SmartIOT
      </a>
    } @else {
      <span class="eyebrow">SISTEMA IoT</span>
    }
    <div class="title-row">
      <div>
        <h1>{{ heading() }}</h1>
        <p class="subtitle">{{ subtitle() }}</p>
      </div>
      <ng-content select="[actions]" />
    </div>

    <nav class="tabs" aria-label="Secciones SmartIOT">
      @for (tab of tabs; track tab.key) {
        <a class="tab" [routerLink]="tab.route" [class.active]="tab.key === active()"
           [attr.aria-current]="tab.key === active() ? 'page' : null">{{ tab.label }}</a>
      }
    </nav>

    @if (filters()) {
      <div class="filters">
        @if (zoneFilter() && store.zones().length) {
          <div class="chips" role="group" aria-label="Zona">
            <button type="button" class="chip" [class.active]="!store.selectedZoneKey()" (click)="store.selectZone(null)">Todo el edificio</button>
            @for (zone of store.zones(); track zone.key) {
              <button type="button" class="chip" [class.active]="store.selectedZoneKey() === zone.key"
                      [attr.aria-pressed]="store.selectedZoneKey() === zone.key" (click)="store.selectZone(zone.key)">{{ zone.label }}</button>
            }
          </div>
        }
        <ng-content select="[filters]" />
        <span class="spacer"></span>
        @if (periodFilter()) {
          <div class="segmented" role="group" aria-label="Periodo">
            @for (option of periods; track option.key) {
              <button type="button" [class.active]="store.period() === option.key" [attr.aria-pressed]="store.period() === option.key"
                      (click)="store.setPeriod(option.key)">{{ option.label }}</button>
            }
          </div>
          @if (store.data()) { <span class="range-chip">{{ store.rangeLabel() }}</span> }
        }
        @if (demo()) { <span class="demo-chip">Datos de demostración</span> }
        @if (periodFilter()) {
          <button type="button" class="icon-button" (click)="store.load()" [disabled]="store.loading()" aria-label="Actualizar">
            <span class="material-icons-outlined" [class.spin]="store.loading()">refresh</span>
          </button>
        }
      </div>
    }

    @if (store.fatalError()) {
      <div class="banner error"><span class="material-icons-outlined">cloud_off</span>{{ store.fatalError() }}</div>
    } @else if (store.data()?.failures?.length) {
      <div class="banner warn">
        <span class="material-icons-outlined">warning_amber</span>
        <span>No se pudo cargar: {{ store.data()!.failures.join(', ') }}. El resto usa los datos disponibles.</span>
      </div>
    }
  `,
  styles: [`
    :host { display: block; margin-bottom: 18px;
      --iot-brand: #8a0b80; --iot-brand-soft: #fcf1fb; --iot-brand-line: #f0d5ec; --iot-text-1: #1f1f1f; --iot-text-2: #6b6270;
      --iot-border: #ece4ea; --iot-warn: #a15c00; --iot-warn-soft: #fff4d6; --iot-bad: #b91c1c; --iot-bad-soft: #fee2e2; }
    .back-link { display: inline-flex; align-items: center; gap: 6px; color: var(--iot-brand); font-weight: 700; font-size: 13px; text-decoration: none; }
    .back-link .material-icons-outlined { font-size: 18px; }
    .back-link:hover { text-decoration: underline; }
    .eyebrow { color: var(--iot-brand); font-size: 12px; font-weight: 800; letter-spacing: 1.2px; }
    .title-row { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; margin-top: 6px; }
    h1 { margin: 0; font-size: 30px; font-weight: 800; letter-spacing: -0.4px; }
    .subtitle { margin: 6px 0 0; color: var(--iot-text-2); line-height: 1.5; }
    .tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
    .tab { padding: 7px 14px; border: 1px solid var(--iot-border); border-radius: 8px; background: #fff; font-size: 13px; font-weight: 600;
      color: var(--iot-text-1); text-decoration: none; }
    .tab:hover { border-color: #dcb6d7; color: var(--iot-brand); }
    .tab.active { background: var(--iot-brand-soft); border-color: var(--iot-brand-line); color: var(--iot-brand); }
    .filters { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
    .spacer { flex: 1; }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; }
    .chip { border: 1px solid var(--iot-border); background: #fff; padding: 6px 12px; border-radius: 8px; font: inherit; font-size: 12.5px;
      font-weight: 600; color: var(--iot-text-1); cursor: pointer; }
    .chip:hover { border-color: #dcb6d7; }
    .chip.active { border-color: var(--iot-brand-line); color: var(--iot-brand); background: var(--iot-brand-soft); }
    .range-chip { padding: 6px 12px; border: 1px solid var(--iot-border); border-radius: 8px; font-size: 12.5px; font-weight: 600; background: #fff; }
    .demo-chip { padding: 6px 12px; border-radius: 8px; font-size: 12.5px; font-weight: 700; background: var(--iot-brand-soft);
      color: var(--iot-brand); border: 1px solid var(--iot-brand-line); }
    .segmented { display: inline-flex; padding: 3px; border-radius: 10px; background: #f4eff3; gap: 2px; }
    .segmented button { border: 0; background: transparent; padding: 5px 12px; border-radius: 8px; font: inherit; font-size: 12.5px; font-weight: 600;
      color: var(--iot-text-2); cursor: pointer; }
    .segmented button.active { background: #fff; color: var(--iot-brand); box-shadow: 0 1px 3px rgba(31, 31, 31, 0.12); }
    .icon-button { width: 34px; height: 34px; display: inline-grid; place-items: center; border: 1px solid var(--iot-border); background: #fff;
      border-radius: 10px; color: var(--iot-brand); cursor: pointer; }
    .icon-button:disabled { opacity: 0.6; cursor: progress; }
    .spin { animation: spin 0.9s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .banner { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-radius: 10px; margin-top: 14px; font-size: 13px; line-height: 1.45; border: 1px solid; }
    .banner.error { background: var(--iot-bad-soft); border-color: #fecaca; color: var(--iot-bad); }
    .banner.warn { background: var(--iot-warn-soft); border-color: #f5d98b; color: var(--iot-warn); }
    .material-icons-outlined { font-size: 18px; line-height: 1; }
  `]
})
export class IotPageShell {
  readonly store = inject(SmartIotStore);

  readonly heading = input.required<string>();
  readonly subtitle = input('');
  readonly active = input<IotTab | null>(null);
  readonly back = input(true);
  readonly filters = input(true);
  readonly zoneFilter = input(true);
  readonly periodFilter = input(true);
  readonly demo = input(false);

  readonly tabs = TABS;
  readonly periods: Array<{ key: PeriodKey; label: string }> = [
    { key: '24h', label: '24 h' },
    { key: '7d', label: '7 días' },
    { key: '30d', label: '30 días' }
  ];
}
