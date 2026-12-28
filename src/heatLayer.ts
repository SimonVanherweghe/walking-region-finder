import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';
import { cellToBoundary, cellToLatLng } from 'h3-js';
import { rampTexture } from './ramp';

const mx = (lng: number) => (lng + 180) / 360;
const my = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;

const VS = `#version 300 es
uniform mat4 u_matrix;
in vec2 a_pos; in vec2 a_val;
out vec2 v_val;
void main() { v_val = a_val; gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D u_ramp; uniform float u_opacity;
in vec2 v_val; out vec4 color;
void main() {
  float a = clamp(v_val.y, 0.0, 1.0) * u_opacity;
  float s = v_val.x / max(v_val.y, 0.001);
  color = vec4(texture(u_ramp, vec2((clamp(s, 0.0, 1.0) * 255.0 + 0.5) / 256.0, 0.5)).rgb * a, a);
}`;

/**
 * Draws every hexagon in a single WebGL call. Geometry is uploaded once; a new
 * score only replaces one small attribute buffer, so sliders repaint instantly.
 */
export class HeatLayer implements CustomLayerInterface {
  id = 'heat';
  type = 'custom' as const;
  renderingMode = '2d' as const;
  opacity = (_zoom: number) => 0.8;

  private map?: MlMap;
  private gl?: WebGL2RenderingContext;
  private prog?: WebGLProgram;
  private vao?: WebGLVertexArrayObject;
  private valBuf?: WebGLBuffer;
  private tex?: WebGLTexture;
  private dirty = true;
  private pos: Float32Array;
  private index: Uint32Array;
  /** First vertex (the centre) of each cell; its corners follow. */
  private first: Uint32Array;
  /** Shared corner id of each vertex, -1 for centres. */
  private corner: Int32Array;
  private corners = 0;
  private values: Float32Array;

  constructor(ids: string[]) {
    const pos: number[] = [], index: number[] = [], corner: number[] = [];
    const seen = new Map<string, number>();
    this.first = new Uint32Array(ids.length + 1);
    ids.forEach((id, i) => {
      const base = pos.length / 2;
      this.first[i] = base;
      const [la, lo] = cellToLatLng(id);
      pos.push(mx(lo), my(la));
      corner.push(-1);
      const ring = cellToBoundary(id);
      ring.forEach(([y, x], k) => {
        pos.push(mx(x), my(y));
        const key = `${y.toFixed(4)},${x.toFixed(4)}`;
        let c = seen.get(key);
        if (c === undefined) seen.set(key, (c = seen.size));
        corner.push(c);
        index.push(base, base + 1 + k, base + 1 + ((k + 1) % ring.length));
      });
    });
    this.first[ids.length] = pos.length / 2;
    this.pos = new Float32Array(pos);
    this.index = new Uint32Array(index);
    this.corner = new Int32Array(corner);
    this.corners = seen.size;
    this.values = new Float32Array(pos.length);
  }

  /** Scores 0..1; negative cells are left uncoloured. `smooth` blends between neighbours. */
  setScores(score: Float32Array, smooth: boolean) {
    const { first, corner, values } = this;
    if (smooth) {
      const sum = new Float32Array(this.corners), n = new Float32Array(this.corners), ok = new Float32Array(this.corners);
      for (let i = 0; i < score.length; i++)
        for (let v = first[i] + 1; v < first[i + 1]; v++) {
          n[corner[v]]++;
          if (score[i] >= 0) { sum[corner[v]] += score[i]; ok[corner[v]]++; }
        }
      for (let i = 0; i < score.length; i++) {
        // values are premultiplied by coverage so that edges fade without shifting hue
        const on = score[i] >= 0;
        values[first[i] * 2] = on ? score[i] : 0;
        values[first[i] * 2 + 1] = on ? 1 : 0;
        for (let v = first[i] + 1; v < first[i + 1]; v++) {
          const c = corner[v];
          values[v * 2] = sum[c] / n[c];
          values[v * 2 + 1] = ok[c] / n[c];
        }
      }
    } else {
      for (let i = 0; i < score.length; i++)
        for (let v = first[i]; v < first[i + 1]; v++) {
          values[v * 2] = Math.max(0, score[i]);
          values[v * 2 + 1] = score[i] >= 0 ? 1 : 0;
        }
    }
    this.dirty = true;
    this.map?.triggerRepaint();
  }

  onAdd(map: MlMap, gl0: WebGLRenderingContext | WebGL2RenderingContext) {
    const gl = gl0 as WebGL2RenderingContext;
    this.map = map;
    this.gl = gl;
    const prog = (this.prog = gl.createProgram()!);
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'shader error');
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const attr = (name: string, buf: WebGLBuffer, data: Float32Array, usage: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data as Float32Array<ArrayBuffer>, usage);
      const loc = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    };
    attr('a_pos', gl.createBuffer()!, this.pos, gl.STATIC_DRAW);
    attr('a_val', (this.valBuf = gl.createBuffer()!), this.values, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()!);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.index as Uint32Array<ArrayBuffer>, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    // MapLibre may leave these pixel-store flags on
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rampTexture());
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  }

  render(_gl: unknown, args: CustomRenderMethodInput) {
    const gl = this.gl!, prog = this.prog!;
    gl.useProgram(prog);
    gl.bindVertexArray(this.vao!);
    if (this.dirty) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.valBuf!);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.values as Float32Array<ArrayBuffer>);
      this.dirty = false;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex!);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_ramp'), 0);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_opacity'), this.opacity(this.map!.getZoom()));
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'u_matrix'), false, args.defaultProjectionData.mainMatrix as Float32List);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawElements(gl.TRIANGLES, this.index.length, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
  }
}
