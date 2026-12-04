/** Formatos compartidos por las paginas SmartIOT (es-PE, hora local). */
import { formatDateTime, formatNumber } from '../components/chart-utils';
import {
  ACCESS_REASON_LABELS,
  ALERT_KIND_LABELS,
  DEVICE_ORIGIN_LABELS,
  DEVICE_STATUS_LABELS,
  DeviceOrigin,
  deviceOrigin
} from '../model/telemetry.model';

export const fmt = formatNumber;
export const dateTime = formatDateTime;
export const originLabels: Record<DeviceOrigin, string> = DEVICE_ORIGIN_LABELS;

export function percent(value: number | null, decimals = 0): string {
  return value === null ? '—' : `${formatNumber(value * 100, decimals)} %`;
}

export function signedPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '';
  const rounded = Math.round(value * 100);
  return `${rounded > 0 ? '+' : ''}${rounded} %`;
}

export function signedPoints(value: number | null): string {
  if (value === null) return '';
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${formatNumber(rounded)} pp`;
}

/** Minutos a texto corto: "45 s", "12 min", "3,5 h", "2,1 d". */
export function duration(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) return `${Math.max(0, Math.round(minutes * 60))} s`;
  if (minutes < 90) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  return hours < 48 ? `${formatNumber(hours)} h` : `${formatNumber(hours / 24)} d`;
}

export function ago(value: string | null): string {
  if (!value) return '—';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} d`;
}

export function date(value: string): string {
  return new Date(value).toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function time(value: string): string {
  return new Date(value).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
}

export function reasonLabel(reason: string): string {
  return ACCESS_REASON_LABELS[reason] ?? reason;
}

export function alertLabel(kind: string): string {
  return ALERT_KIND_LABELS[kind] ?? kind;
}

export function statusLabel(status: string): string {
  return DEVICE_STATUS_LABELS[status] ?? (status || 'Desconocido');
}

export function originOf(device: { firmwareVersion: string | null }): DeviceOrigin | null {
  return deviceOrigin(device.firmwareVersion);
}

export function dayName(day: number): string {
  return ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'][day];
}

export function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

export function correlationLabel(value: number | null): string {
  if (value === null) return 'Sin datos suficientes';
  const abs = Math.abs(value);
  const strength = abs >= 0.7 ? 'fuerte' : abs >= 0.4 ? 'moderada' : abs >= 0.2 ? 'débil' : 'sin relación clara';
  if (strength === 'sin relación clara') return strength;
  return `${value < 0 ? 'Inversa' : 'Directa'} ${strength}`;
}

/** Helpers listos para exponer en una plantilla: `readonly f = IOT_FORMAT;` */
export const IOT_FORMAT = {
  fmt, dateTime, percent, signedPercent, signedPoints, duration, ago, date, time,
  reasonLabel, alertLabel, statusLabel, originOf, originLabels, dayName, pad, correlationLabel
};
