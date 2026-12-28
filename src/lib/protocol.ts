import type { EqBand } from '../types';
import { computeBiquad } from './biquad';

/**
 * NOTE: KTMicro 31b2:0313 exact opcode map must be verified against your device's
 * captured report_descriptor before writing to non-volatile flash.
 * These builders produce clearly labeled, editable inspection frames so users can
 * safely explore read queries and RAM-only staging frames in the HID Console.
 */

export function bytesToHex(bytes: Uint8Array | number[]): string {
  return Array.from(bytes)
    .map((b) => (b & 0xff).toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

export function parseHexString(input: string): Uint8Array {
  const cleaned = input.replace(/0x/gi, '').replace(/[^0-9a-fA-F]/g, '');
  if (cleaned.length === 0) return new Uint8Array();
  const padded = cleaned.length % 2 === 1 ? '0' + cleaned : cleaned;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function xorChecksum(bytes: number[]): number {
  return bytes.reduce((acc, b) => acc ^ (b & 0xff), 0) & 0xff;
}

function int16LE(v: number): [number, number] {
  const clamped = Math.max(-32768, Math.min(32767, Math.round(v)));
  return [clamped & 0xff, (clamped >> 8) & 0xff];
}

function uint16LE(v: number): [number, number] {
  const clamped = Math.max(0, Math.min(65535, Math.round(v)));
  return [clamped & 0xff, (clamped >> 8) & 0xff];
}

function int32LE(v: number): [number, number, number, number] {
  const n = v | 0;
  return [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
}

/**
 * Build a draft PEQ band staging frame (RAM preview packet, NOT confirmed flash opcode).
 * Layout: [reportId, cmd, bandIdx, flags, freqLE(2), gainDbX10LE(2), qX100LE(2), b0..a2 preview, xor]
 */
export function buildBandStageFrame(
  bandIndex: number,
  band: EqBand,
  sampleRate: number,
  reportId = 0x4b
): Uint8Array {
  const typeCode =
    band.type === 'peaking'
      ? 0x00
      : band.type === 'lowshelf'
        ? 0x01
        : band.type === 'highshelf'
          ? 0x02
          : band.type === 'lowpass'
            ? 0x03
            : 0x04;
  const flags = (band.enabled ? 0x80 : 0x00) | typeCode;
  const [fLo, fHi] = uint16LE(band.freq);
  const [gLo, gHi] = int16LE(band.gain * 10);
  const [qLo, qHi] = uint16LE(band.q * 100);

  const coeffs = computeBiquad(band.type, band.freq, band.gain, band.q, sampleRate);
  const scale = Math.pow(2, 23);
  const b0 = int32LE(Math.round(coeffs.b0 * scale));
  const b1 = int32LE(Math.round(coeffs.b1 * scale));
  const b2 = int32LE(Math.round(coeffs.b2 * scale));
  const a1 = int32LE(Math.round(coeffs.a1 * scale));
  const a2 = int32LE(Math.round(coeffs.a2 * scale));

  const payload = [
    reportId & 0xff,
    0x20, // RAM stage placeholder opcode
    bandIndex & 0xff,
    flags,
    fLo,
    fHi,
    gLo,
    gHi,
    qLo,
    qHi,
    ...b0,
    ...b1,
    ...b2,
    ...a1,
    ...a2,
  ];
  payload.push(xorChecksum(payload));
  return new Uint8Array(payload);
}

export interface PacketTemplate {
  id: string;
  label: string;
  reportId: number;
  hex: string;
  safe: boolean;
  note: string;
}

export const PACKET_TEMPLATES: PacketTemplate[] = [
  {
    id: 'query-id',
    label: 'Query Device Info (Read)',
    reportId: 0x4b,
    hex: '4B 01 00 00 00 00 00 4A',
    safe: true,
    note: 'Read-only probe template to check if the dongle replies on report ID 0x4B.',
  },
  {
    id: 'read-eq-slot0',
    label: 'Read PEQ Slot 0 (Read)',
    reportId: 0x4b,
    hex: '4B 10 00 00 00 00 00 5B',
    safe: true,
    note: 'Read-only template for inspecting current DSP band parameters.',
  },
  {
    id: 'read-gain',
    label: 'Read Volume / PGA Gain',
    reportId: 0x4b,
    hex: '4B 12 00 00 00 00 00 59',
    safe: true,
    note: 'Read-only template for checking active hardware digital/analog gain.',
  },
  {
    id: 'ram-preview',
    label: 'Stage Preamp RAM Frame',
    reportId: 0x4b,
    hex: '4B 21 00 00 00 00 00 6A',
    safe: false,
    note: 'RAM draft frame — verify your exact opcode via USB capture before live TX.',
  },
];

export function simulateReply(tx: Uint8Array): Uint8Array {
  if (tx.length === 0) return new Uint8Array();
  const cmd = tx[1] ?? 0x00;
  if (cmd === 0x01) {
    // Simulated ACK containing VID 31 B2, PID 03 13
    const body = [tx[0], 0x81, 0x31, 0xb2, 0x03, 0x13, 0x05, 0x00];
    return new Uint8Array([...body, xorChecksum(body)]);
  }
  if (cmd === 0x10) {
    const body = [tx[0], 0x90, tx[2] ?? 0x00, 0x80, 0x5f, 0x00, 0x00, 0x00];
    return new Uint8Array([...body, xorChecksum(body)]);
  }
  const body = [tx[0], (cmd | 0x80) & 0xff, tx[2] ?? 0x00, 0x00, 0x00];
  return new Uint8Array([...body, xorChecksum(body)]);
}
