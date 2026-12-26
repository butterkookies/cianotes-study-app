import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';

export interface StrokeSamplePoint {
  x: number;
  y: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  dt: number;
}

/**
 * Exact quantized binary record size per sample using the master plan field layout:
 * `[dx_i16_centipt (2B), dy_i16_centipt (2B), pressure_u8 (1B), tiltX_i8 (1B), tiltY_i8 (1B), dt_u8 (1B)]`.
 *
 * Note: The master plan prose refers loosely to "7 bytes/sample", while its exact
 * typed struct sums to 8 bytes/sample (2+2+1+1+1+1 = 8B). This codec implements the
 * exact 6-field struct faithfully (still ~13.75x smaller than ~110B/sample JSON).
 */
export const STROKE_BYTES_PER_SAMPLE = 8;

const CENTIPT_SCALE = 100;
const I16_MIN = -32768;
const I16_MAX = 32767;
const I8_TILT_MIN = -90;
const I8_TILT_MAX = 90;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function writeInt16(encoder: encoding.Encoder, value: number): void {
  const clamped = Math.round(clamp(value, I16_MIN, I16_MAX));
  encoding.writeUint16(encoder, clamped & 0xffff);
}

function readInt16(decoder: decoding.Decoder): number {
  const raw = decoding.readUint16(decoder);
  return (raw << 16) >> 16;
}

function writeInt8(encoder: encoding.Encoder, value: number): void {
  const clamped = Math.round(clamp(value, -128, 127));
  encoding.writeUint8(encoder, clamped & 0xff);
}

function readInt8(decoder: decoding.Decoder): number {
  const raw = decoding.readUint8(decoder);
  return (raw << 24) >> 24;
}

/**
 * Encodes finalized stroke trajectory samples into a compact `lib0` binary buffer:
 * - Header: `originX_f32` (4B), `originY_f32` (4B), `sampleCount_varuint` (1-2B)
 * - Body (8B/sample): `[dx_i16_centipt, dy_i16_centipt, pressure_u8, tiltX_i8, tiltY_i8, dt_u8]`
 *
 * Tracks quantized reconstruction position during encoding to prevent cumulative rounding drift.
 */
export function encodeStrokePoints(points: readonly StrokeSamplePoint[]): Uint8Array {
  if (points.length === 0) {
    throw new Error('Cannot encode an empty stroke sample array');
  }
  const first = points[0];
  if (!first) {
    throw new Error('Cannot encode an empty stroke sample array');
  }

  const encoder = encoding.createEncoder();
  const originX = Number.isFinite(first.x) ? Math.fround(first.x) : 0;
  const originY = Number.isFinite(first.y) ? Math.fround(first.y) : 0;

  encoding.writeFloat32(encoder, originX);
  encoding.writeFloat32(encoder, originY);
  encoding.writeVarUint(encoder, points.length);

  let prevX = originX;
  let prevY = originY;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!pt) continue;

    const targetX = Number.isFinite(pt.x) ? pt.x : prevX;
    const targetY = Number.isFinite(pt.y) ? pt.y : prevY;
    const dx = Math.round(clamp((targetX - prevX) * CENTIPT_SCALE, I16_MIN, I16_MAX));
    const dy = Math.round(clamp((targetY - prevY) * CENTIPT_SCALE, I16_MIN, I16_MAX));

    writeInt16(encoder, dx);
    writeInt16(encoder, dy);
    prevX += dx / CENTIPT_SCALE;
    prevY += dy / CENTIPT_SCALE;

    const pressureU8 = Math.round(clamp(pt.pressure, 0, 1) * 255);
    const tiltXI8 = Math.round(clamp(pt.tiltX, I8_TILT_MIN, I8_TILT_MAX));
    const tiltYI8 = Math.round(clamp(pt.tiltY, I8_TILT_MIN, I8_TILT_MAX));
    const dtU8 = Math.round(clamp(pt.dt, 0, 255));

    encoding.writeUint8(encoder, pressureU8);
    writeInt8(encoder, tiltXI8);
    writeInt8(encoder, tiltYI8);
    encoding.writeUint8(encoder, dtU8);
  }

  return encoding.toUint8Array(encoder);
}

/**
 * Decodes a `lib0` binary stroke buffer produced by `encodeStrokePoints()`.
 */
export function decodeStrokePoints(buffer: Uint8Array): StrokeSamplePoint[] {
  if (buffer.byteLength < 9) {
    throw new Error('Truncated stroke binary header');
  }

  const decoder = decoding.createDecoder(buffer);
  const originX = decoding.readFloat32(decoder);
  const originY = decoding.readFloat32(decoder);
  const count = decoding.readVarUint(decoder);

  if (count === 0) {
    throw new Error('Invalid stroke sample count: 0');
  }

  const remainingBytes = buffer.byteLength - decoder.pos;
  const expectedBytes = count * STROKE_BYTES_PER_SAMPLE;
  if (remainingBytes < expectedBytes) {
    throw new Error(
      `Truncated stroke payload: expected ${expectedBytes} bytes for ${count} samples, got ${remainingBytes}`,
    );
  }

  const points: StrokeSamplePoint[] = new Array(count);
  let x = originX;
  let y = originY;

  for (let i = 0; i < count; i++) {
    const dx = readInt16(decoder);
    const dy = readInt16(decoder);
    x += dx / CENTIPT_SCALE;
    y += dy / CENTIPT_SCALE;

    const pressureU8 = decoding.readUint8(decoder);
    const tiltX = readInt8(decoder);
    const tiltY = readInt8(decoder);
    const dt = decoding.readUint8(decoder);

    points[i] = {
      x,
      y,
      pressure: pressureU8 / 255,
      tiltX,
      tiltY,
      dt,
    };
  }

  return points;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function encodeStrokePointsToB64(points: readonly StrokeSamplePoint[]): string {
  return uint8ToBase64(encodeStrokePoints(points));
}

export function decodeStrokePointsFromB64(b64: string): StrokeSamplePoint[] {
  return decodeStrokePoints(base64ToUint8(b64));
}
