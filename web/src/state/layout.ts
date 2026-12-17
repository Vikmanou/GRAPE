import { USABLE_LEVEL } from '../engine/core/backend';
import type { LayoutLines, LayoutOptions, LayoutResponse } from '../workers/protocol/layout';
import { shownGraph } from './load';
import type { Context } from './store';
import { exposeSettledLayout } from './testHooks';
import { errorMessage } from '../workers/shared/rpc';

const DEFAULT_OPTIONS: LayoutOptions = { seed: 1, quality: 'balanced' };

export type LayoutStatus =
  | { state: 'idle' }
  | {
      state: 'running';
      iteration: number;
      total: number;
      /** Only the GPU layout reports these. */
      level?: number;
      levels?: number;
      energy?: number;
    }
  | { state: 'done'; total: number; ms: number; usableMs?: number | undefined }
  | { state: 'failed'; message: string };

export interface LayoutSlice {
  layoutOptions: LayoutOptions;
  layoutStatus: LayoutStatus;
  layoutPaused: boolean;
  /** Segments pinned by dragging. */
  pinned: number;
  /** A refinement after a drag or of the selection is running. */
  refining: boolean;
  unpinAll: () => void;
  /** Lays out the selection again on the finest level, holding everything else. */
  relayoutSelection: () => void;
  setLayoutOptions: (options: LayoutOptions) => void;
  /** Pauses or resumes the layout. */
  setLayoutPaused: (paused: boolean) => void;
  /** Stops a running layout where it stands and marks it settled. */
  haltLayout: () => void;
  /**
   * Lays out the loaded graph from the start, when it and its renderer are
   * ready; with `lines` from a layout file, draws them instead.
   */
  restartLayout: (lines?: LayoutLines) => void;
  /** Applies a BandageNG layout file to the open graph, as its Load layout does. */
  openLayout: (file: File) => void;
  stopLayout: () => void;
}

const ignore = () => undefined;

/**
 * On the GPU through the engine, or in the layout worker with `?layout=cpu`.
 * The worker always builds the geometry and, for the GPU, the coarsened
 * levels and the component packing.
 */
export function createLayoutSlice(ctx: Context): LayoutSlice {
  const { set, get, services } = ctx;
  let stopRun: (() => void) | undefined;

  function run(saved: LayoutLines | undefined): () => void {
    const { gpuLayout: gpu, layoutOptions: options } = get();
    const graph = shownGraph(get());
    if (!graph) return ignore;
    const bridge = ctx.bridge;
    const { seed, quality } = options;
    const client = services.layoutClient();
    ctx.layout = client;
    const start = performance.now();
    let live = true;
    let total = 0;
    let usableMs: number | undefined;
    let measuredLevel = Infinity;
    let finished = false;
    const status = (layoutStatus: LayoutStatus) => {
      if (live) set({ layoutStatus });
    };

    const unsubscribe = bridge.on((event) => {
      if (event.type === 'positions' && finished) exposeSettledLayout({ seed, quality, positions: event.positions });
      if (event.type !== 'layout-measured') return;
      const p = event.progress;
      measuredLevel = p.level;
      finished = p.done;
      client.pack(event.boxes).then((offsets) => {
        if (!live) return;
        bridge.send({ type: 'set-offsets', offsets });
        if (usableMs === undefined && measuredLevel <= USABLE_LEVEL) usableMs = performance.now() - start;
        if (finished) {
          status({ state: 'done', total, ms: performance.now() - start, usableMs });
          if (import.meta.env.DEV) bridge.send({ type: 'read-positions' });
        }
      }, ignore);
      if (!p.done) {
        status({ state: 'running', iteration: p.iteration, total, level: p.level, levels: p.levels, energy: p.energy });
      }
    });

    const listen = (response: LayoutResponse) => {
      if (!live) return;
      switch (response.type) {
        // Segments the file leaves out are not drawn, as in BandageNG.
        case 'drawn':
          get().setFilters({ drawn: response.drawn.every((d) => d === 1) ? undefined : response.drawn });
          break;
        case 'geometry':
          total = response.totalIterations;
          set({ fps: undefined });
          bridge.send({
            type: 'set-graph',
            geometry: response.geometry,
            seed,
            segments: {
              ...graph.attributes,
              ...graph.topology,
              meanDepth: graph.stats.meanDepth,
              pathColors: get().pathColors,
              pathExtra: get().pathExtra,
            },
          });
          get().refreshLabels();
          status({ state: 'running', iteration: 0, total });
          break;
        case 'hierarchy':
          bridge.send({ type: 'start-layout', hierarchy: response.hierarchy, seed });
          break;
        case 'positions': {
          const p = response.progress;
          const { positions, grid } = response;
          bridge.send({ type: 'set-positions', positions, grid, progress: p });
          if (usableMs === undefined && p.level <= USABLE_LEVEL) usableMs = performance.now() - start;
          set({ pinned: p.pinned, refining: p.refining });
          if (p.done) exposeSettledLayout({ seed, quality, positions });
          // A refinement after the layout settled leaves it settled, as on the GPU.
          if (p.done && !finished) {
            finished = true;
            status({ state: 'done', total, ms: performance.now() - start, usableMs });
          } else if (!finished) {
            status({ state: 'running', iteration: p.iteration, total, level: p.level, levels: p.levels });
          }
          break;
        }
        case 'error':
          status({ state: 'failed', message: response.message });
          break;
        default:
          break;
      }
    };
    if (saved) client.restore(graph.topology, saved, listen);
    else client.start(gpu ? 'gpu' : 'cpu', graph.topology, options, listen);

    return () => {
      live = false;
      if (ctx.layout === client) ctx.layout = undefined;
      unsubscribe();
      client.cancel();
    };
  }

  return {
    layoutOptions: DEFAULT_OPTIONS,
    layoutStatus: { state: 'idle' },
    layoutPaused: false,
    pinned: 0,
    refining: false,

    unpinAll() {
      ctx.bridge.send({ type: 'unpin-all' });
    },

    relayoutSelection() {
      ctx.bridge.send({ type: 'relayout-selection' });
    },

    setLayoutOptions(layoutOptions) {
      set({ layoutOptions });
      get().restartLayout();
    },

    setLayoutPaused(paused) {
      if (get().layoutStatus.state !== 'running') return;
      ctx.bridge.send({ type: 'pause-layout', paused });
      set({ layoutPaused: paused });
    },

    haltLayout() {
      if (get().layoutStatus.state !== 'running') return;
      ctx.bridge.send({ type: 'halt-layout' });
      set({ layoutPaused: false });
    },

    restartLayout(lines) {
      get().stopLayout();
      if (get().renderer !== 'none' && !ctx.bridge.attached) return;
      stopRun = run(lines);
    },

    openLayout(file) {
      const { load } = get();
      if (load.state !== 'loaded') {
        get().toast('Open the graph first, then the layout');
        return;
      }
      services.graph.readLayout(file).then(
        (lines) => {
          if (get().load === load) get().restartLayout(lines);
        },
        (error: unknown) => {
          get().toast('This layout cannot be opened', errorMessage(error));
        },
      );
    },

    stopLayout() {
      stopRun?.();
      stopRun = undefined;
      set({ layoutStatus: { state: 'idle' }, layoutPaused: false, pinned: 0, refining: false });
    },
  };
}
