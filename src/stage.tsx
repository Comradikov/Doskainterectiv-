import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { snapPoint } from './paper';
import {
  boardAnchor,
  dragFigure,
  figurePart,
  setBoardAnchor,
  type FigurePart,
} from './figure-interaction';
import { drawGrid, drawItem, getConnector } from './draw';
import type { Background, BoardItem, Item, Kind, Paper, View } from './types';
import type { Point } from './math';

export type Tool =
  | 'select'
  | 'pan'
  | 'eraser'
  | Exclude<Kind, 'page' | 'link' | 'image' | 'pdf' | 'formula' | 'plot' | 'geometry' | 'solid'>;
type P = { x: number; y: number };
type Gesture = {
  type: 'pan' | 'draw' | 'move' | 'resize' | 'marquee' | 'erase' | 'pinch' | 'figure' | 'section';
  live?: { item: Item; part: FigurePart; preview?: BoardItem };
  pointer: number;
  start: P;
  view: View;
  old?: [string, BoardItem][];
  draft?: BoardItem;
  origin?: P;
  points?: number[][];
  to?: P;
  erased?: Set<string>;
  radius?: number;
};
type Props = {
  items: Item[];
  selected: Set<string>;
  placingSection?: { id: string; index: number };
  onSectionPoint: (count: number) => void;
  notify: (s: string) => void;
  moveSolid: boolean;
  select: (v: Set<string>) => void;
  tool: Tool;
  view: View;
  setView: (v: View) => void;
  background: Background;
  paper?: Paper;
  dark: boolean;
  page: string;
  canEdit: boolean;
  color: string;
  weight: number;
  fingerPan: boolean;
  board?: string;
  ns?: string;
  add: (v: BoardItem) => void;
  mutate: (changes: [string, BoardItem | null][]) => void;
  open: (id: string | null, v: BoardItem) => void;
  menu: (p: { x: number; y: number; id?: string }) => void;
};
const hitLine = (x: number, y: number, a: Point, b: Point, d: number) => {
  const t = Math.max(
    0,
    Math.min(
      1,
      ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) /
        (Math.hypot(b[0] - a[0], b[1] - a[1]) ** 2 || 1),
    ),
  );
  return Math.hypot(x - a[0] - t * (b[0] - a[0]), y - a[1] - t * (b[1] - a[1])) <= d;
};
const touchPoints = (points: Map<number, P>) => [...points.values()].slice(0, 2);
const bounds = (a: P, b: P) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(b.x - a.x),
  h: Math.abs(b.y - a.y),
});
const contains = (v: BoardItem, p: P, d = 0) =>
  p.x >= v.x - d && p.x <= v.x + v.w + d && p.y >= v.y - d && p.y <= v.y + v.h + d;
export function fitObjects(items: Item[], w: number, h: number, maximum = 1.1): View {
  const values = items.flatMap((o) => (o.value && o.value.kind !== 'page' ? [o.value] : []));
  if (!values.length) return { x: 0, y: 0, zoom: 1 };
  const x = Math.min(...values.map((v) => v.x)),
    y = Math.min(...values.map((v) => v.y)),
    width = Math.max(...values.map((v) => v.x + v.w)) - x,
    height = Math.max(...values.map((v) => v.y + v.h)) - y;
  const zoom = Math.max(
    0.05,
    Math.min(maximum, (w - 88) / Math.max(80, width), (h - 128) / Math.max(80, height)),
  );
  return { x: (w - width * zoom) / 2 - x * zoom, y: (h - height * zoom) / 2 - y * zoom, zoom };
}
export function BoardStage(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null),
    latest = useRef(props),
    gesture = useRef<Gesture | undefined>(undefined),
    frame = useRef(0);
  const [cursor, setCursor] = useState(''),
    space = useRef(false),
    pointers = useRef(new Map<number, P>()),
    penPointer = useRef<number | undefined>(undefined),
    penUsed = useRef(false);
  latest.current = props;
  const repaint = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const c = canvas.current,
        ctx = c?.getContext('2d'),
        p = latest.current;
      if (!c || !ctx) return;
      const width = c.clientWidth,
        height = c.clientHeight,
        dpr = Math.min(devicePixelRatio || 1, 2.5),
        vw = Math.round(width * dpr),
        vh = Math.round(height * dpr);
      if (c.width !== vw) c.width = vw;
      if (c.height !== vh) c.height = vh;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawGrid(ctx, width, height, p.view, p.background, p.dark, p.paper);
      const g = gesture.current;
      const temp = new Map(
        g?.type === 'move' || g?.type === 'resize'
          ? (g.old ?? []).map(([id, val]) => [id, change(val, g)])
          : [],
      );
      if (g?.live?.preview) temp.set(g.live.item.id, g.live.preview);
      const all = new Map(
        p.items.flatMap(({ id, value }) =>
          value && !g?.erased?.has(id) ? [[id, temp.get(id) ?? value] as const] : [],
        ),
      );
      ctx.translate(p.view.x, p.view.y);
      ctx.scale(p.view.zoom, p.view.zoom);
      const visible = {
        x: -p.view.x / p.view.zoom,
        y: -p.view.y / p.view.zoom,
        w: width / p.view.zoom,
        h: height / p.view.zoom,
      };
      const drawingSettings = {
        ns: p.ns,
        board: p.board,
        dark: p.dark,
        underlays: p.dark
          ? [...all.values()].filter((v) => v.kind === 'pdf' || v.kind === 'image')
          : undefined,
        invalidate: repaint,
      };
      for (const [id, v] of all) {
        const connected = v.from && v.to;
        if (
          !connected &&
          (v.x + v.w + 10 < visible.x ||
            v.y + v.h + 10 < visible.y ||
            v.x - 10 > visible.x + visible.w ||
            v.y - 10 > visible.y + visible.h)
        )
          continue;
        drawItem(
          ctx,
          v,
          p.placingSection?.id === id ? { ...drawingSettings, showSolidTargets: true } : drawingSettings,
          all,
        );
        if (p.selected.has(id)) {
          const scale = 1 / p.view.zoom,
            margin = 4 * scale;
          ctx.strokeStyle = '#7055e0';
          ctx.lineWidth = 1 * scale;
          if (p.selected.size > 1 || (v.kind !== 'geometry' && v.kind !== 'solid')) {
            ctx.setLineDash([4 * scale, 3 * scale]);
            ctx.strokeRect(v.x - margin, v.y - margin, v.w + margin * 2, v.h + margin * 2);
            ctx.setLineDash([]);
          }
          if (p.canEdit && p.selected.size === 1) {
            ctx.fillStyle = '#fff';
            ctx.fillRect(v.x + v.w - 4 * scale, v.y + v.h - 4 * scale, 8 * scale, 8 * scale);
            ctx.strokeRect(v.x + v.w - 4 * scale, v.y + v.h - 4 * scale, 8 * scale, 8 * scale);
          }
        }
      }
      if (g?.draft) drawItem(ctx, g.draft, drawingSettings, all);
      if (g?.type === 'marquee' && g.to) {
        const b = bounds(g.start, g.to);
        ctx.fillStyle = '#7358dc22';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = '#7358dc';
        ctx.lineWidth = 1 / p.view.zoom;
        ctx.strokeRect(b.x, b.y, b.w, b.h);
      }
    });
  };
  useLayoutEffect(repaint);
  useEffect(() => {
    const ro = new ResizeObserver(repaint);
    if (canvas.current) ro.observe(canvas.current);
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (e.type === 'keydown') {
        if (
          document.querySelector('dialog[open]') ||
          ['INPUT', 'TEXTAREA', 'SELECT', 'MATH-FIELD'].includes((e.target as HTMLElement)?.tagName)
        )
          return;
        e.preventDefault();
        space.current = true;
        setCursor('grab');
      } else if (space.current) {
        space.current = false;
        setCursor('');
      }
    };
    addEventListener('keydown', key);
    addEventListener('keyup', key);
    const reset = () => {
      space.current = false;
      setCursor('');
    };
    addEventListener('blur', reset);
    let stopped = false;
    void document.fonts.ready.then(() => {
      if (!stopped) repaint();
    });
    return () => {
      stopped = true;
      ro.disconnect();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      removeEventListener('keydown', key);
      removeEventListener('keyup', key);
      removeEventListener('blur', reset);
    };
  }, []);
  useEffect(() => {
    const c = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = latest.current,
        { x, y, zoom } = p.view;
      if (e.ctrlKey || e.metaKey || e.altKey) {
        const r = c.getBoundingClientRect(),
          next = Math.max(0.05, Math.min(5, zoom * Math.exp(-e.deltaY * 0.003))),
          px = e.clientX - r.left,
          py = e.clientY - r.top;
        p.setView({ x: px - ((px - x) * next) / zoom, y: py - ((py - y) * next) / zoom, zoom: next });
      } else p.setView({ x: x - e.deltaX, y: y - e.deltaY, zoom });
    };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => c.removeEventListener('wheel', wheel);
  }, []);
  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const world = (p: P, v = props.view) => ({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom });
  const find = (p: P, except?: Set<string>, pickFilled = false, handleSize = 10) => {
    const distance = handleSize / props.view.zoom,
      objects = new Map(props.items.flatMap((i) => (i.value ? [[i.id, i.value] as const] : [])));
    return props.items.findLast(({ id, value: v }) => {
      if (!v || except?.has(id)) return false;
      if (v.kind === 'arrow' || v.kind === 'line') {
        const [a, b] = getConnector(v, objects);
        return hitLine(p.x, p.y, a, b, distance);
      }
      if (!contains(v, p, distance)) return false;
      if (v.kind === 'solid' || v.kind === 'geometry') return !!figurePart(v, p, distance);
      if (!pickFilled && v.points?.length) {
        const list = v.points;
        if (list.length === 1)
          return Math.hypot(p.x - v.x - list[0][0], p.y - v.y - list[0][1]) < distance + (v.weight ?? 2);
        return list.some(
          (n, i) =>
            i > 0 &&
            hitLine(
              p.x - v.x,
              p.y - v.y,
              list[i - 1].slice(0, 2) as Point,
              n.slice(0, 2) as Point,
              distance + (v.weight ?? 2) / 2,
            ),
        );
      }
      return true;
    });
  };
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2 || (e.pointerType === 'touch' && penPointer.current !== undefined)) return;
    if (e.pointerType === 'pen') {
      penPointer.current = e.pointerId;
      penUsed.current = true;
      pointers.current.clear();
    }
    const activeTool =
      e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0) ? 'eraser' : props.tool;
    const at = local(e),
      p = ['rectangle', 'triangle', 'ellipse', 'line', 'arrow'].includes(activeTool)
        ? snapPoint(world(at), props.paper)
        : world(at);
    pointers.current.set(e.pointerId, at);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pointers.current.size >= 2) {
      const [a, b] = touchPoints(pointers.current);
      gesture.current = {
        type: 'pinch',
        pointer: e.pointerId,
        start: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        radius: Math.hypot(a.x - b.x, a.y - b.y),
        view: props.view,
      };
      setCursor('grabbing');
      repaint();
      return;
    }
    const base = { pointer: e.pointerId, start: p, view: props.view };
    const handleSize = e.pointerType === 'touch' ? 16 : 10;
    if (
      activeTool === 'pan' ||
      space.current ||
      e.button === 1 ||
      (e.pointerType === 'touch' &&
        (activeTool === 'select'
          ? !props.placingSection && !find(p, undefined, false, handleSize) && !props.selected.size
          : props.fingerPan || penUsed.current))
    ) {
      gesture.current = { ...base, type: 'pan', start: at };
      setCursor('grabbing');
      return;
    }
    if (activeTool === 'select' || !props.canEdit) {
      const one =
        props.selected.size === 1 ? props.items.find((i) => props.selected.has(i.id)) : undefined;
      if (props.placingSection?.id === one?.id && props.placingSection && one?.value && props.canEdit) {
        gesture.current = { ...base, type: 'section', live: { item: one, part: { kind: 'body' } } };
        return;
      }
      if (
        props.canEdit &&
        one?.value &&
        Math.hypot(p.x - one.value.x - one.value.w, p.y - one.value.y - one.value.h) <=
          10 / props.view.zoom
      ) {
        gesture.current = { ...base, type: 'resize', old: [[one.id, one.value]] };
        setCursor('nwse-resize');
        return;
      }
      const hit = find(p, undefined, false, handleSize),
        next = e.shiftKey ? new Set(props.selected) : new Set<string>();
      if (hit?.value) {
        const ids = hit.value.group
          ? props.items.filter((o) => o.value?.group === hit.value!.group).map((o) => o.id)
          : [hit.id];
        if (!e.shiftKey && props.selected.has(hit.id)) props.selected.forEach((key) => next.add(key));
        if (e.shiftKey && next.has(hit.id)) ids.forEach((id) => next.delete(id));
        else ids.forEach((id) => next.add(id));
        props.select(next);
        if (
          props.canEdit &&
          next.size === 1 &&
          !e.shiftKey &&
          (hit.value.kind === 'geometry' || hit.value.kind === 'solid')
        ) {
          const part = figurePart(hit.value, p, handleSize / props.view.zoom);
          if (
            part &&
            part.kind !== 'body' &&
            !(props.moveSolid && one?.id === hit.id && hit.value.kind === 'solid')
          ) {
            gesture.current = { ...base, type: 'figure', live: { item: hit, part } };
            setCursor('grabbing');
            return;
          }
        }
        if (next.size && props.canEdit)
          gesture.current = {
            ...base,
            type: 'move',
            old: props.items.flatMap((o) =>
              next.has(o.id) && o.value ? [[o.id, o.value] as [string, BoardItem]] : [],
            ),
          };
      } else {
        props.select(next);
        gesture.current =
          e.pointerType === 'touch' ? { ...base, type: 'pan', start: at } : { ...base, type: 'marquee' };
      }
      return;
    }
    if (activeTool === 'eraser') {
      const erased = new Set<string>(),
        hit = find(p);
      if (hit) erased.add(hit.id);
      gesture.current = { ...base, type: 'erase', erased };
      repaint();
      return;
    }
    if (activeTool === 'text' || activeTool === 'note') {
      props.open(null, {
        kind: activeTool,
        page: props.page,
        x: p.x,
        y: p.y,
        w: activeTool === 'note' ? 224 : 320,
        h: activeTool === 'note' ? 140 : 92,
        text: '',
        color: props.color,
        order: Date.now(),
      });
      return;
    }
    const kind = activeTool,
      weight =
        kind === 'marker'
          ? Math.max(14, props.weight * 5)
          : kind === 'pencil'
            ? Math.max(1, props.weight * 0.55)
            : props.weight;
    const draft: BoardItem = {
      kind,
      page: props.page,
      x: p.x,
      y: p.y,
      w: 0,
      h: 0,
      color: props.color,
      weight,
      order: Date.now(),
    };
    if (kind === 'pen' || kind === 'pencil' || kind === 'marker')
      draft.points = [[0, 0, e.pointerType === 'pen' ? e.pressure : 0.5]];
    gesture.current = {
      ...base,
      type: 'draw',
      draft,
      points: draft.points ? [[p.x, p.y, e.pointerType === 'pen' ? e.pressure : 0.5]] : undefined,
    };
    repaint();
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    const at = local(e),
      g = gesture.current;
    if (!g) return;
    pointers.current.set(e.pointerId, at);
    if (g.type === 'pinch') {
      if (pointers.current.size < 2) return;
      const [a, b] = touchPoints(pointers.current),
        ratio = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, g.radius!),
        zoom = Math.max(0.05, Math.min(5, g.view.zoom * ratio)),
        x = (a.x + b.x) / 2,
        y = (a.y + b.y) / 2;
      props.setView({
        x: x - ((g.start.x - g.view.x) * zoom) / g.view.zoom,
        y: y - ((g.start.y - g.view.y) * zoom) / g.view.zoom,
        zoom,
      });
      return;
    }
    if (g.pointer !== e.pointerId) return;
    const p =
      g.type === 'draw' && !g.points ? snapPoint(world(at, g.view), props.paper) : world(at, g.view);
    g.to = p;
    if (g.type === 'pan') {
      props.setView({ ...g.view, x: g.view.x + at.x - g.start.x, y: g.view.y + at.y - g.start.y });
      return;
    }
    if (g.type === 'figure' && g.live?.item.value && props.canEdit) {
      const value = dragFigure(g.live.item.value, g.live.part, g.start, p, g.view.zoom, props.paper);
      if (value) g.live.preview = value;
    }
    if (g.type === 'erase') {
      const hit = find(p, g.erased);
      if (hit) g.erased!.add(hit.id);
    }
    if (g.type === 'draw' && g.draft) {
      if (g.points) {
        const native = e.nativeEvent,
          events = native.getCoalescedEvents?.() ?? [];
        for (const event of events.length ? events : [native]) {
          const next = world(local(event), g.view),
            last = g.points.at(-1)!;
          if (
            g.points.length < 8000 &&
            Math.hypot(next.x - last[0], next.y - last[1]) > 0.28 / g.view.zoom
          )
            g.points.push([next.x, next.y, e.pointerType === 'pen' ? event.pressure : 0.5]);
        }
        let x = Infinity,
          y = Infinity,
          x2 = -Infinity,
          y2 = -Infinity;
        for (const pt of g.points) {
          x = Math.min(x, pt[0]);
          y = Math.min(y, pt[1]);
          x2 = Math.max(x2, pt[0]);
          y2 = Math.max(y2, pt[1]);
        }
        g.draft = {
          ...g.draft,
          x,
          y,
          w: x2 - x,
          h: y2 - y,
          points: g.points.map(([a, b, c]) => [a - x, b - y, c]),
        };
      } else
        g.draft = {
          ...g.draft,
          ...bounds(g.start, p),
          data: { reverse: (p.x - g.start.x) * (p.y - g.start.y) < 0 },
        };
    }
    repaint();
  };
  const end = (e: ReactPointerEvent<HTMLCanvasElement>, cancel = false) => {
    if (!pointers.current.delete(e.pointerId)) return;
    if (penPointer.current === e.pointerId) penPointer.current = undefined;
    const g = gesture.current;
    if (!g) return;
    if (g.type === 'pinch') {
      if (pointers.current.size === 0) gesture.current = undefined;
      setCursor('');
      return;
    }
    if (e.pointerId !== g.pointer) return;
    gesture.current = undefined;
    setCursor('');
    if (!cancel && props.canEdit && g.live && g.live.item.value) {
      const { item, part } = g.live,
        original = item.value!;
      const at = world(local(e), g.view);
      const moved = Math.hypot(at.x - g.start.x, at.y - g.start.y) * g.view.zoom;
      if (props.items.find((o) => o.id === item.id)?.version !== item.version)
        props.notify('Фигура изменилась во время жеста. Повторите действие.');
      else if (g.type === 'figure' && moved > 2) {
        const value =
          dragFigure(original, part, g.start, at, g.view.zoom, props.paper) ?? g.live.preview;
        if (value) props.mutate([[item.id, value]]);
      } else if (g.type === 'section' && props.placingSection?.id === item.id && moved < 6) {
        const anchor = boardAnchor(original, at, (e.pointerType === 'touch' ? 15 : 10) / g.view.zoom);
        const next = anchor && setBoardAnchor(original, props.placingSection.index, anchor);
        if (next) {
          props.mutate([[item.id, next]]);
          props.onSectionPoint(next.data!.solid!.anchors!.length);
        } else
          props.notify(
            anchor
              ? 'Выберите три разные точки, не лежащие на одной прямой.'
              : 'Коснитесь вершины, ребра или грани тела.',
          );
      }
    }
    if (!cancel) {
      if (g.type === 'draw' && g.draft) {
        let item = g.draft;
        if (g.points || item.w + item.h > 3) {
          if (item.kind === 'arrow' && g.to) {
            const a = find(g.start, undefined, true),
              b = find(g.to, undefined, true);
            if (a && b && a.id !== b.id) item = { ...item, from: a.id, to: b.id };
          }
          props.add(item);
        }
      }
      if (
        (g.type === 'move' || g.type === 'resize') &&
        g.to &&
        Math.hypot(g.to.x - g.start.x, g.to.y - g.start.y) > 1
      )
        props.mutate((g.old ?? []).map(([id, v]) => [id, change(v, g)]));
      if (g.type === 'erase' && g.erased?.size) props.mutate([...g.erased].map((id) => [id, null]));
      if (g.type === 'marquee' && g.to) {
        const b = bounds(g.start, g.to),
          next = new Set(props.selected);
        for (const { id, value: v } of props.items)
          if (v && v.x + v.w >= b.x && v.y + v.h >= b.y && v.x <= b.x + b.w && v.y <= b.y + b.h)
            next.add(id);
        props.select(next);
      }
    }
    repaint();
  };
  return (
    <canvas
      ref={canvas}
      className={'board-canvas tool-' + props.tool}
      style={{ cursor: cursor || (props.placingSection ? 'crosshair' : undefined) }}
      role="img"
      aria-label="Интерактивная доска"
      aria-description={'Объектов на странице: ' + props.items.length}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(e) => end(e)}
      onPointerCancel={(e) => end(e, true)}
      onLostPointerCapture={(e) => end(e, true)}
      onDoubleClick={(e) => {
        const o = find(world(local(e)));
        if (o?.value && !props.placingSection) props.open(o.id, o.value);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const o = find(world(local(e)));
        if (o && !props.selected.has(o.id)) props.select(new Set([o.id]));
        props.menu({ x: e.clientX, y: e.clientY, id: o?.id });
      }}
    />
  );
}
function change(value: BoardItem, g: Gesture): BoardItem {
  const end = g.to ?? g.start;
  if (g.type === 'move')
    return { ...value, x: value.x + end.x - g.start.x, y: value.y + end.y - g.start.y };
  const w = Math.max(7, value.w + end.x - g.start.x),
    h = Math.max(7, value.h + end.y - g.start.y);
  return {
    ...value,
    w,
    h,
    points: value.points?.map(([x, y, p]) => [
      (x * w) / Math.max(value.w, 1),
      (y * h) / Math.max(value.h, 1),
      p,
    ]),
  };
}
