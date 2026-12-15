import { h } from '../../core/dom';
import type { PowerPreference, Settings } from '../../core/settings';
import fragmentSource from './clarity.frag.glsl' with { type: 'text' };
import vertexSource from './fullscreen.vert.glsl' with { type: 'text' };

export type VideoOptions = Pick<Settings, 'sharpenFilter' | 'sharpness' | 'qualityMode' | 'saturation' | 'contrast' | 'brightness' | 'maxFps'>;

export interface Renderer {
    readonly kind: 'css' | 'webgl2';
    update(options: VideoOptions): void;
    snapshot(): Promise<Blob>;
    destroy(): void;
}

// draws the current video frame into a PNG, with optional CSS colour filters
export function frameToPng(video: HTMLVideoElement, filter = 'none'): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.filter = filter;
    ctx.drawImage(video, 0, 0);
    return toPng(canvas);
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('could not encode the screenshot')), 'image/png'));
}

// React owns class and style on the video, so we mark it with our own attribute instead.
export const VIDEO_ATTR = 'data-seraphim-video';
const SVG_NS = 'http://www.w3.org/2000/svg';

export class CssRenderer implements Renderer {
    readonly kind = 'css';
    #video: HTMLVideoElement;
    #style = h('style', { id: 'seraphim-video-css' });
    #svg: SVGSVGElement;
    #matrix: SVGFEConvolveMatrixElement;
    #colour = 'none';

    constructor(video: HTMLVideoElement) {
        this.#video = video;
        video.setAttribute(VIDEO_ATTR, 'css');

        this.#svg = document.createElementNS(SVG_NS, 'svg');
        this.#svg.setAttribute('style', 'position:absolute;width:0;height:0');
        const filter = document.createElementNS(SVG_NS, 'filter');
        filter.id = 'seraphim-usm';
        this.#matrix = document.createElementNS(SVG_NS, 'feConvolveMatrix');
        this.#matrix.setAttribute('order', '3');
        filter.append(this.#matrix);
        const defs = document.createElementNS(SVG_NS, 'defs');
        defs.append(filter);
        this.#svg.append(defs);

        document.documentElement.append(this.#style, this.#svg);
    }

    update(o: VideoOptions) {
        const filters: string[] = [];
        if (o.sharpness > 0) {
            // centre weight 5 is strongest, 7 weakest
            const centre = (7 - ((o.sharpness / 2) - 1) * 0.5).toFixed(2);
            this.#matrix.setAttribute('kernelMatrix', `0 -1 0 -1 ${centre} -1 0 -1 0`);
            filters.push('url(#seraphim-usm)');
        }
        o.saturation !== 100 && filters.push(`saturate(${o.saturation}%)`);
        o.contrast !== 100 && filters.push(`contrast(${o.contrast}%)`);
        o.brightness !== 100 && filters.push(`brightness(${o.brightness}%)`);

        this.#style.textContent = filters.length ? `video[${VIDEO_ATTR}] { filter: ${filters.join(' ')} !important; }` : '';
        this.#colour = filters.filter(f => !f.startsWith('url(')).join(' ') || 'none';
    }

    snapshot() {
        // canvas can't run the SVG sharpen filter, so screenshots get the colour changes only
        return frameToPng(this.#video, this.#colour);
    }

    destroy() {
        this.#style.remove();
        this.#svg.remove();
        this.#video.removeAttribute(VIDEO_ATTR);
    }
}

const UNIFORMS = ['frame', 'resolution', 'texel', 'filterId', 'qualityMode', 'sharpness', 'brightness', 'contrast', 'saturation'] as const;

export class WebGl2Renderer implements Renderer {
    readonly kind = 'webgl2';
    #video: HTMLVideoElement;
    #canvas: HTMLCanvasElement;
    #gl: WebGL2RenderingContext;
    #program: WebGLProgram;
    #texture: WebGLTexture;
    #u = {} as Record<typeof UNIFORMS[number], WebGLUniformLocation | null>;
    #options!: VideoOptions;
    #frameHandle = 0;
    #lastDraw = 0;
    #stopped = false;
    #onResize = () => this.#resize();

    constructor(video: HTMLVideoElement, powerPreference: PowerPreference) {
        this.#video = video;
        this.#canvas = h('canvas', { id: 'seraphim-canvas' });

        const gl = this.#canvas.getContext('webgl2', {
            alpha: false,
            antialias: false,
            depth: false,
            stencil: false,
            desynchronized: true,
            preserveDrawingBuffer: false,
            powerPreference,
        });
        if (!gl) {
            throw new Error('WebGL2 is not available');
        }
        this.#gl = gl;

        const compile = (type: number, source: string) => {
            const shader = gl.createShader(type)!;
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                throw new Error('shader compile failed: ' + gl.getShaderInfoLog(shader));
            }
            return shader;
        };

        const vs = compile(gl.VERTEX_SHADER, vertexSource);
        const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
        const program = gl.createProgram()!;
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            throw new Error('shader link failed: ' + gl.getProgramInfoLog(program));
        }
        gl.detachShader(program, vs);
        gl.detachShader(program, fs);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.useProgram(program);
        this.#program = program;

        for (const name of UNIFORMS) {
            this.#u[name] = gl.getUniformLocation(program, name);
        }

        gl.activeTexture(gl.TEXTURE0);
        this.#texture = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, this.#texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.uniform1i(this.#u.frame, 0);

        video.insertAdjacentElement('afterend', this.#canvas);
        video.setAttribute(VIDEO_ATTR, 'hidden');
        video.addEventListener('resize', this.#onResize);
        this.#resize();
        this.#scheduleFrame();
    }

    update(options: VideoOptions) {
        this.#options = options;
        this.#applyUniforms();
    }

    snapshot() {
        // without preserveDrawingBuffer the canvas is only readable in the task that drew it
        this.#draw();
        return toPng(this.#canvas);
    }

    destroy() {
        this.#stopped = true;
        this.#cancelFrame();
        this.#video.removeEventListener('resize', this.#onResize);
        this.#video.removeAttribute(VIDEO_ATTR);
        this.#canvas.remove();

        const gl = this.#gl;
        gl.deleteTexture(this.#texture);
        gl.deleteProgram(this.#program);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
    }

    #resize() {
        const { videoWidth, videoHeight } = this.#video;
        if (videoWidth && videoHeight && (this.#canvas.width !== videoWidth || this.#canvas.height !== videoHeight)) {
            this.#canvas.width = videoWidth;
            this.#canvas.height = videoHeight;
        }
        this.#applyUniforms();
    }

    #applyUniforms() {
        const o = this.#options;
        if (!o) {
            return;
        }

        const gl = this.#gl;
        const { width, height } = this.#canvas;
        gl.viewport(0, 0, width, height);
        gl.uniform2f(this.#u.resolution, width, height);
        gl.uniform2f(this.#u.texel, 1 / width, 1 / height);
        gl.uniform1i(this.#u.filterId, o.sharpenFilter === 'cas' ? 2 : 1);
        gl.uniform1i(this.#u.qualityMode, o.qualityMode ? 1 : 0);
        // the fast path sharpens a bit harder per step
        gl.uniform1f(this.#u.sharpness, o.qualityMode ? o.sharpness : o.sharpness / 1.2);
        gl.uniform1f(this.#u.brightness, o.brightness / 100);
        gl.uniform1f(this.#u.contrast, o.contrast / 100);
        gl.uniform1f(this.#u.saturation, o.saturation / 100);
    }

    #scheduleFrame() {
        if (this.#stopped) {
            return;
        }
        const video = this.#video;
        this.#frameHandle = 'requestVideoFrameCallback' in video
            ? video.requestVideoFrameCallback(() => this.#frame())
            : requestAnimationFrame(() => this.#frame());
    }

    #cancelFrame() {
        const video = this.#video;
        'cancelVideoFrameCallback' in video ? video.cancelVideoFrameCallback(this.#frameHandle) : cancelAnimationFrame(this.#frameHandle);
    }

    #frame() {
        this.#scheduleFrame();

        const maxFps = this.#options?.maxFps ?? 60;
        if (maxFps < 60) {
            const now = performance.now();
            // 2ms of slack so a 30fps cap on a 60Hz source keeps every other frame
            if (now - this.#lastDraw < 1000 / maxFps - 2) {
                return;
            }
            this.#lastDraw = now;
        }

        this.#draw();
    }

    #draw() {
        const gl = this.#gl;
        if (this.#video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
            return;
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, this.#video);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
}

export const RENDERER_CSS = `
video[${VIDEO_ATTR}=hidden] { display: none !important; }
#seraphim-canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    margin: auto;
    pointer-events: none;
}
`;
