import type { View } from './backend';

/** Segment ids are drawn at this fraction of the canvas resolution. */
const SCALE = 0.5;

/** The view the id texture shows at half resolution. */
export function idView<T extends View>(view: T): T {
  return {
    ...view,
    zoom: view.zoom * SCALE,
    width: Math.max(1, Math.ceil(view.width * SCALE)),
    height: Math.max(1, Math.ceil(view.height * SCALE)),
  };
}

/** The texel of `ids` under canvas pixel `x, y`, if it lies inside. */
export function idTexel(ids: View, x: number, y: number): [number, number] | undefined {
  const [tx, ty] = [Math.floor(x * SCALE), Math.floor(y * SCALE)];
  return tx < 0 || ty < 0 || tx >= ids.width || ty >= ids.height ? undefined : [tx, ty];
}

/** Ids are segment + 1, with 0 for the background. */
export function segmentOfId(id: number): number | undefined {
  return id === 0 ? undefined : id - 1;
}

export function sameView(a: View | undefined, b: View): boolean {
  return (
    a !== undefined &&
    a.centerX === b.centerX &&
    a.centerY === b.centerY &&
    a.zoom === b.zoom &&
    a.width === b.width &&
    a.height === b.height
  );
}
