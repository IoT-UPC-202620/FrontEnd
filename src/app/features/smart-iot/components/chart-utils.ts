import { DestroyRef, ElementRef, inject, signal } from '@angular/core';

/** Ancho real del host en px, para dibujar el SVG sin deformar el texto. */
export function observeWidth(initial = 640) {
  const host = inject<ElementRef<HTMLElement>>(ElementRef);
  const width = signal(initial);
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(entries => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0);
      if (next > 0 && next !== width()) width.set(next);
    });
    observer.observe(host.nativeElement);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }
  return width;
}

/** Ticks "redondos" (1, 2, 5 x 10^n) que cubren [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(f => f * magnitude).find(s => s >= raw) ?? raw;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/** Barra con extremo de datos redondeado (4 px) y base cuadrada. */
export function roundedTopBar(x: number, y: number, w: number, h: number, r = 4): string {
  if (h <= 0 || w <= 0) return '';
  const radius = Math.min(r, w / 2, h);
  return [
    `M${x},${y + h}`,
    `V${y + radius}`,
    `Q${x},${y} ${x + radius},${y}`,
    `H${x + w - radius}`,
    `Q${x + w},${y} ${x + w},${y + radius}`,
    `V${y + h}`,
    'Z'
  ].join(' ');
}

const NUMBER = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 });
const INTEGER = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 });

export function formatNumber(value: number | null | undefined, decimals = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return decimals === 0 ? INTEGER.format(value) : new Intl.NumberFormat('es-PE', { maximumFractionDigits: decimals, minimumFractionDigits: decimals }).format(value);
}

export function formatTick(value: number): string {
  return NUMBER.format(value);
}

export function formatDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return date.toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
