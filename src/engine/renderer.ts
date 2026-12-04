// Creates one of three renderers behind a common shape, so Phase 0 can compare them:
//   webgpu  – Three.js WebGPU renderer on the WebGPU backend
//   webgl2  – the same renderer forced onto its WebGL2 fallback backend
//   webgl   – the classic WebGLRenderer
export type RendererKind = 'webgpu' | 'webgl2' | 'webgl';
export type Three = typeof import('three');

export interface RendererLike {
  domElement: HTMLCanvasElement;
  shadowMap: { enabled: boolean };
  setSize(w: number, h: number, updateStyle?: boolean): void;
  setPixelRatio(r: number): void;
  render(scene: unknown, camera: unknown): void;
}

export interface Engine {
  THREE: Three;
  renderer: RendererLike;
  kind: RendererKind;
  /** What is actually running, e.g. "WebGPU" or "WebGL2 (fallback)". */
  label: string;
  /** Triangles and draw calls of the last frame. */
  frameInfo(): { triangles: number; calls: number };
}

export function rendererKindFromUrl(): RendererKind {
  const v = new URLSearchParams(location.search).get('renderer');
  return v === 'webgl' || v === 'webgl2' || v === 'webgpu' ? v : 'webgpu';
}

export async function createEngine(kind: RendererKind, canvas: HTMLCanvasElement): Promise<Engine> {
  if (kind === 'webgl') {
    const THREE = await import('three');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    return {
      THREE, renderer: renderer as unknown as RendererLike, kind, label: 'WebGL (classic renderer)',
      frameInfo: () => ({ triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }),
    };
  }
  const GPU = await import('three/webgpu');
  const renderer = new GPU.WebGPURenderer({ canvas, antialias: true, forceWebGL: kind === 'webgl2', powerPreference: 'high-performance' });
  await renderer.init();
  const onWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  const label = onWebGPU ? 'WebGPU' : kind === 'webgl2' ? 'WebGL2 (new renderer, forced)' : 'WebGL2 (fallback: WebGPU unavailable)';
  return {
    THREE: GPU as unknown as Three, renderer: renderer as unknown as RendererLike, kind, label,
    frameInfo: () => {
      const r = renderer.info.render as unknown as { triangles: number; drawCalls?: number; calls?: number };
      return { triangles: r.triangles, calls: r.drawCalls ?? r.calls ?? 0 };
    },
  };
}
