import * as twgl from 'twgl.js';
import type { GraphiteStripGeometry } from './brushes.js';

/** Static GLSL ES 3.00 Fountain Pen vertex shader with edge-distance attribute for capillary rim. */
export const FOUNTAIN_VERT = `#version 300 es
precision highp float;

in vec2 a_position;
in vec2 a_surfacePt;
in float a_edgeDist;

uniform vec2 u_resolution;
uniform vec2 u_cameraOrigin;
uniform float u_zoom;

out vec2 v_surfacePt;
out float v_edgeDist;

void main() {
  vec2 screenPx = (a_surfacePt - u_cameraOrigin) * u_zoom;
  vec2 clip = (screenPx / u_resolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_surfacePt = a_surfacePt;
  v_edgeDist = a_edgeDist;
}
`;

/** Static GLSL ES 3.00 Fountain Pen fragment shader with subtle liquid-ink capillary rim. */
export const FOUNTAIN_FRAG = `#version 300 es
precision highp float;

in vec2 v_surfacePt;
in float v_edgeDist;

uniform vec4 u_color;

out vec4 outColor;

void main() {
  float rim = smoothstep(0.65, 0.95, v_edgeDist) * 0.14;
  vec3 pooledRgb = u_color.rgb * (1.0 - rim);
  float alpha = clamp(u_color.a + rim * 0.25, 0.0, 1.0);
  outColor = vec4(pooledRgb, alpha);
}
`;

/**
 * Static GLSL ES 3.00 Graphite Pencil vertex shader.
 * Propagates SurfaceLocal coordinates (`v_surfacePt`) so paper-tooth heightmap sampling
 * stays anchored to the physical paper at every pan/zoom level.
 */
export const GRAPHITE_VERT = `#version 300 es
precision highp float;

in vec2 a_position;
in vec2 a_surfacePt;
in vec2 a_uv;
in float a_pressure;
in float a_tilt;

uniform vec2 u_resolution;
uniform vec2 u_cameraOrigin;
uniform float u_zoom;

out vec2 v_surfacePt;
out vec2 v_uv;
out float v_pressure;
out float v_tilt;

void main() {
  vec2 screenPx = (a_position - u_cameraOrigin) * u_zoom;
  vec2 clip = (screenPx / u_resolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_surfacePt = a_surfacePt;
  v_uv = a_uv;
  v_pressure = a_pressure;
  v_tilt = a_tilt;
}
`;

/**
 * Static GLSL ES 3.00 Graphite Pencil fragment shader.
 * Strictly indexes `u_paperGrain` via world-space `v_surfacePt / 64.0` to prevent screen-space drift.
 */
export const GRAPHITE_FRAG = `#version 300 es
precision highp float;

in vec2 v_surfacePt;
in vec2 v_uv;
in float v_pressure;
in float v_tilt;

uniform sampler2D u_paperGrain;
uniform vec4 u_color;

out vec4 outColor;

void main() {
  float h = texture(u_paperGrain, v_surfacePt / 64.0).r;
  float tau = clamp(v_tilt, 0.0, 1.0);
  float pEff = clamp(v_pressure, 0.0, 1.0);
  float maxAlpha = mix(0.88, 0.42, tau);
  float lo = 1.0 - pEff * 0.85 - 0.12;
  float hi = 1.0 - pEff * 0.35;
  float grainMask = smoothstep(lo, hi, h);
  float crossDist = abs(v_uv.y * 2.0 - 1.0);
  float falloffWidth = mix(0.28, 0.52, tau);
  float crossFalloff = 1.0 - smoothstep(1.0 - falloffWidth, 1.0, crossDist);
  float alpha = maxAlpha * grainMask * crossFalloff * u_color.a;
  outColor = vec4(u_color.rgb, alpha);
}
`;

export interface SharedWebGLRendererCallbacks {
  readonly onContextLost?: () => void;
  readonly onContextRestored?: () => void;
}

export interface DrawUniformState {
  readonly cameraOriginXPt: number;
  readonly cameraOriginYPt: number;
  readonly zoom: number;
  readonly colorRgba: readonly [number, number, number, number];
}

/**
 * Deterministic periodic dual-scale paper-tooth heightmap generator (`size x size` luminance).
 * Seamless across tile edges for `REPEAT` texture wrapping in WebGL2.
 */
export function generateProceduralPaperGrainData(size = 512): Uint8Array {
  const data = new Uint8Array(size * size);
  const invSize = (Math.PI * 2) / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Deterministic hash for fine high-frequency tooth.
      let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      h = h ^ (h >>> 16);
      const fine = (h >>> 0) / 0xffffffff;

      // Seamless periodic cold-press fiber wave components.
      const ax = x * invSize;
      const ay = y * invSize;
      const coarse =
        0.5 +
        0.22 * Math.sin(ax * 6 + Math.cos(ay * 4)) +
        0.18 * Math.cos(ay * 10 - Math.sin(ax * 3)) +
        0.1 * Math.sin((ax + ay) * 16);

      const combined = Math.max(0, Math.min(1, 0.52 * fine + 0.48 * coarse));
      data[y * size + x] = Math.round(combined * 255);
    }
  }
  return data;
}

/**
 * Manages exactly one shared viewport-sized WebGL2 context via `twgl.js` with safe
 * `webglcontextlost` / `webglcontextrestored` recovery hooks.
 */
export class SharedWebGLInkRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: SharedWebGLRendererCallbacks;
  private gl: WebGL2RenderingContext | null = null;
  private graphiteProgram: twgl.ProgramInfo | null = null;
  private fountainProgram: twgl.ProgramInfo | null = null;
  private grainTexture: WebGLTexture | null = null;
  private lost = false;
  private disposed = false;

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.lost = true;
    this.graphiteProgram = null;
    this.fountainProgram = null;
    this.grainTexture = null;
    this.callbacks.onContextLost?.();
  };

  private readonly handleContextRestored = (): void => {
    if (this.disposed) return;
    this.lost = false;
    this.setupResources();
    this.callbacks.onContextRestored?.();
  };

  constructor(canvas: HTMLCanvasElement, callbacks: SharedWebGLRendererCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
  }

  init(): boolean {
    if (this.disposed) return false;
    if (!this.gl) {
      this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
      this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
      this.gl = this.canvas.getContext('webgl2', {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
      });
    }
    if (!this.gl) return false;
    return this.setupResources();
  }

  private setupResources(): boolean {
    const gl = this.gl;
    if (!gl || this.lost) return false;

    this.graphiteProgram = twgl.createProgramInfo(gl, [GRAPHITE_VERT, GRAPHITE_FRAG]);
    this.fountainProgram = twgl.createProgramInfo(gl, [FOUNTAIN_VERT, FOUNTAIN_FRAG]);

    const grainSize = 512;
    const grainPixels = generateProceduralPaperGrainData(grainSize);
    this.grainTexture = twgl.createTexture(gl, {
      src: grainPixels,
      width: grainSize,
      height: grainSize,
      internalFormat: gl.R8,
      format: gl.RED,
      type: gl.UNSIGNED_BYTE,
      wrapS: gl.REPEAT,
      wrapT: gl.REPEAT,
      min: gl.LINEAR_MIPMAP_LINEAR,
      mag: gl.LINEAR,
      auto: true,
    });

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  get isLost(): boolean {
    return this.lost;
  }

  get isReady(): boolean {
    return (
      !this.disposed &&
      !this.lost &&
      this.gl !== null &&
      this.graphiteProgram !== null &&
      this.fountainProgram !== null &&
      this.grainTexture !== null
    );
  }

  getContext(): WebGL2RenderingContext | null {
    return this.gl;
  }

  resize(dpr = 1): boolean {
    if (!this.gl || this.lost) return false;
    const resized = twgl.resizeCanvasToDisplaySize(this.canvas, dpr);
    this.gl.viewport(0, 0, this.gl.canvas.width, this.gl.canvas.height);
    return resized;
  }

  clear(): void {
    const gl = this.gl;
    if (!gl || this.lost) return;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  drawGraphiteStrip(geometry: GraphiteStripGeometry, state: DrawUniformState): void {
    const gl = this.gl;
    if (!gl || !this.isReady || !this.graphiteProgram || !this.grainTexture) return;
    if (geometry.vertexCount < 3) return;

    const bufferInfo = twgl.createBufferInfoFromArrays(gl, {
      a_position: { numComponents: 2, data: geometry.positions },
      a_surfacePt: { numComponents: 2, data: geometry.surfacePts },
      a_uv: { numComponents: 2, data: geometry.uvs },
      a_pressure: { numComponents: 1, data: geometry.pressures },
      a_tilt: { numComponents: 1, data: geometry.tilts },
    });

    gl.useProgram(this.graphiteProgram.program);
    twgl.setBuffersAndAttributes(gl, this.graphiteProgram, bufferInfo);
    twgl.setUniforms(this.graphiteProgram, {
      u_resolution: [gl.canvas.width, gl.canvas.height],
      u_cameraOrigin: [state.cameraOriginXPt, state.cameraOriginYPt],
      u_zoom: state.zoom,
      u_paperGrain: this.grainTexture,
      u_color: state.colorRgba,
    });
    twgl.drawBufferInfo(gl, bufferInfo, gl.TRIANGLE_STRIP);
  }

  drawFountainStrip(
    positions: Float32Array,
    surfacePts: Float32Array,
    edgeDists: Float32Array,
    vertexCount: number,
    state: DrawUniformState,
  ): void {
    const gl = this.gl;
    if (!gl || !this.isReady || !this.fountainProgram) return;
    if (vertexCount < 3) return;

    const bufferInfo = twgl.createBufferInfoFromArrays(gl, {
      a_position: { numComponents: 2, data: positions },
      a_surfacePt: { numComponents: 2, data: surfacePts },
      a_edgeDist: { numComponents: 1, data: edgeDists },
    });

    gl.useProgram(this.fountainProgram.program);
    twgl.setBuffersAndAttributes(gl, this.fountainProgram, bufferInfo);
    twgl.setUniforms(this.fountainProgram, {
      u_resolution: [gl.canvas.width, gl.canvas.height],
      u_cameraOrigin: [state.cameraOriginXPt, state.cameraOriginYPt],
      u_zoom: state.zoom,
      u_color: state.colorRgba,
    });
    twgl.drawBufferInfo(gl, bufferInfo, gl.TRIANGLE_STRIP);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
    const gl = this.gl;
    if (gl && !this.lost) {
      if (this.graphiteProgram) gl.deleteProgram(this.graphiteProgram.program);
      if (this.fountainProgram) gl.deleteProgram(this.fountainProgram.program);
      if (this.grainTexture) gl.deleteTexture(this.grainTexture);
    }
    this.graphiteProgram = null;
    this.fountainProgram = null;
    this.grainTexture = null;
    this.gl = null;
  }
}
