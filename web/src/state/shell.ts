import { type Camera, type Insets, NO_INSETS } from '../engine/core/camera';
import type { BackendKind } from '../engine/core/detect';
import type { Theme } from '../engine/style/palette';
import type { Context } from './store';
import { resolveTheme, type ThemeChoice } from './theme';
import { errorMessage } from '../workers/shared/rpc';

export type FindMode = 'name' | 'sequence';
export type SidebarTab = 'overview' | 'display' | 'find' | 'paths';

export interface ShellSlice {
  renderer: BackendKind | 'detecting';
  /** Set when the engine could not start or lost its device. */
  engineError: string | undefined;
  theme: Theme;
  themeChoice: ThemeChoice;
  /** The GPU runs the layout; `?layout=cpu` draws the CPU reference instead. */
  gpuLayout: boolean;
  /** Frames per second over the last second of continuous drawing. */
  fps: number | undefined;
  /** CSS pixels of the canvas covered by panels, kept clear when fitting. */
  insets: Insets;
  /** The engine's camera, mirrored at most ten times a second. */
  camera: Camera | undefined;
  sidebar: { open: boolean; tab: SidebarTab };
  showSidebar: (tab: SidebarTab) => void;
  toggleSidebar: () => void;
  /** Whether the info panel shows while something is selected. */
  infoOpen: boolean;
  toggleInfo: () => void;
  /** Whether Find looks for segment names or for a sequence. */
  findMode: FindMode;
  setFindMode: (mode: FindMode) => void;
  /** The Find panel should take focus when it next renders. */
  findFocus: boolean;
  focusFind: () => void;
  findFocused: () => void;
  /** The first-run card has been dismissed; saved with the settings. */
  welcomed: boolean;
  setWelcomed: (welcomed: boolean) => void;
  /** The list of what the parser skipped. */
  warningsOpen: boolean;
  setWarningsOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  fit: () => void;
  /** Pans by fractions of the view. */
  panView: (fx: number, fy: number) => void;
  zoomView: (factor: number) => void;
  detectRenderer: () => Promise<void>;
  attachEngine: (host: HTMLElement) => Promise<void>;
  detachEngine: () => void;
  engineFailed: (message: string) => void;
  setTheme: (theme: Theme) => void;
  setThemeChoice: (choice: ThemeChoice) => void;
  setInsets: (insets: Insets) => void;
}

export function createShellSlice(ctx: Context): ShellSlice {
  const { set, get, services } = ctx;
  return {
    renderer: 'detecting',
    engineError: undefined,
    theme: 'light',
    themeChoice: 'system',
    gpuLayout: false,
    fps: undefined,
    insets: NO_INSETS,
    camera: undefined,
    sidebar: { open: true, tab: 'overview' },

    showSidebar(tab) {
      set({ sidebar: { open: true, tab } });
    },

    toggleSidebar() {
      const { sidebar } = get();
      set({ sidebar: { ...sidebar, open: !sidebar.open } });
    },

    infoOpen: true,
    toggleInfo() {
      set({ infoOpen: !get().infoOpen });
    },

    findMode: 'name',
    setFindMode(findMode) {
      set({ findMode });
    },
    findFocus: false,
    focusFind() {
      set({ sidebar: { open: true, tab: 'find' }, findMode: 'name', findFocus: true });
    },
    findFocused() {
      set({ findFocus: false });
    },

    welcomed: false,
    setWelcomed(welcomed) {
      set({ welcomed });
    },
    warningsOpen: false,
    setWarningsOpen(warningsOpen) {
      set({ warningsOpen });
    },
    shortcutsOpen: false,
    setShortcutsOpen(shortcutsOpen) {
      set({ shortcutsOpen });
    },

    fit() {
      ctx.bridge.send({ type: 'fit' });
    },
    panView(fx, fy) {
      ctx.bridge.send({ type: 'pan-view', fx, fy });
    },
    zoomView(factor) {
      ctx.bridge.send({ type: 'zoom-view', factor });
    },

    async detectRenderer() {
      const detected = await services.detectBackend();
      const params = new URLSearchParams(services.search);
      const renderer = detected !== 'none' && params.get('renderer') === 'webgl2' ? 'webgl2' : detected;
      const cpu = params.get('layout') === 'cpu';
      set({ renderer, gpuLayout: renderer === 'webgpu' && !cpu });
      get().restartLayout();
    },

    async attachEngine(host) {
      try {
        if (await ctx.bridge.attach(host)) get().restartLayout();
      } catch (error) {
        set({ engineError: errorMessage(error) });
      }
    },

    detachEngine() {
      ctx.bridge.detach();
      get().stopLayout();
    },

    engineFailed(message) {
      set({ engineError: message });
      get().detachEngine();
    },

    setTheme(theme) {
      set({ theme });
      ctx.bridge.send({ type: 'set-theme', theme });
    },

    setThemeChoice(themeChoice) {
      set({ themeChoice });
      get().setTheme(resolveTheme(themeChoice));
    },

    setInsets(insets) {
      set({ insets });
      ctx.bridge.send({ type: 'set-insets', insets });
    },
  };
}
