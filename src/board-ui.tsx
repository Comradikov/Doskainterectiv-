import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Menu,
  ExternalLink,
  ImagePlus,
  PanelTopClose,
  BookOpen,
  BringToFront,
  Calculator,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  Circle,
  Cloud,
  CloudOff,
  Copy,
  Download,
  Eraser,
  FileText,
  Grid2X2,
  Group,
  Hand,
  History as HistoryIcon,
  Layers3,
  Link2,
  Maximize,
  Minus,
  MousePointer2,
  PanelRightClose,
  PenLine,
  Palette,
  Pencil,
  Plus,
  Redo2,
  Shapes,
  Square,
  StickyNote,
  Triangle,
  Type,
  Undo2,
  Ungroup,
  Highlighter,
  MoreHorizontal,
  Trash2,
  Maximize2,
  Box,
  AlertCircle,
  ListTodo,
} from 'lucide-react';
import { useBoard, type SyncStatus } from './sync';
import type { TrashTarget } from './trash';
import { CanvasPanel } from './canvas-panel';
import { ConstructionPanel } from './construction-panel';
import { PaperDialog } from './paper-dialog';
import { defaultPaper } from './paper';
import { pdfDocument } from './media';
import { linkAddress, linkItem } from './board-link';
import { compareItems } from './board-order';
import { BoardStage, fitObjects, type Tool } from './stage';
import { Dialog, Form, field } from './dialog';
import { newPlot } from './math';
import { triangle, vectorDiagram, type Geometry } from './geometry';
import { newSolid, solids, supportsSection, presetBodies, type SolidKind } from './solid';
import { Assignments, MaterialList, materialObject } from './material-ui';
import { ShareDialog } from './share-ui';
import { api, message, stored } from './api';
import { demoAssignments, demoBoard, demoMaterials, geometryDemoPage } from './demo';
import { subjects, subjectPath, type MathKind, type Subject } from './subjects';
import type { BoardItem, Course, History, Item, Lesson, Material, Paper, User, View } from './types';

const CalculatorDialog = lazy(() => import('./calculator').then((m) => ({ default: m.Calculator })));
const MathEditor = lazy(() => import('./math-editor').then((m) => ({ default: m.MathEditor })));
const tools: Record<Tool, { label: string; key?: string; icon: ReactNode }> = {
  select: { label: 'Выделение', key: 'V', icon: <MousePointer2 /> },
  pan: { label: 'Перемещение', key: 'H', icon: <Hand /> },
  pen: { label: 'Перо', key: 'P', icon: <PenLine /> },
  pencil: { label: 'Карандаш', icon: <Pencil /> },
  marker: { label: 'Маркер', icon: <Highlighter /> },
  eraser: { label: 'Ластик', key: 'E', icon: <Eraser /> },
  rectangle: { label: 'Прямоугольник', key: 'R', icon: <Square /> },
  ellipse: { label: 'Эллипс', key: 'O', icon: <Circle /> },
  triangle: { label: 'Треугольник', icon: <Triangle /> },
  line: { label: 'Линия', key: 'L', icon: <Minus /> },
  arrow: { label: 'Стрелка', key: 'A', icon: <ArrowRight /> },
  text: { label: 'Текст', key: 'T', icon: <Type /> },
  note: { label: 'Стикер', key: 'N', icon: <StickyNote /> },
};
const mathTools = [
  { kind: 'formula', title: 'Формула', icon: Calculator },
  { kind: 'plot', title: 'График функции', icon: ChartNoAxesCombined },
  { kind: 'geometry', title: 'Планиметрия', icon: Triangle },
  { kind: 'solid', title: 'Стереометрия', icon: Box },
] as const;
const statusLabels: Record<SyncStatus, string> = {
  loading: 'Загрузка',
  saved: 'Сохранено',
  syncing: 'Синхронизация…',
  offline: 'Офлайн',
  conflict: 'Есть конфликт',
  error: 'Ошибка синхронизации',
};
const mainId = '39ea740f-ee1f-477d-83be-e412a6ae7eba';
const pageColors = [
  ['Чёрный', '#31394e'],
  ['Синий', '#2c69c3'],
  ['Красный', '#d34655'],
  ['Зелёный', '#168773'],
  ['Фиолетовый', '#7354e5'],
  ['Оранжевый', '#de972d'],
] as const;
const inkTools = ['pen', 'pencil', 'marker'] as const;
type InkTool = (typeof inkTools)[number];
type InkPreferences = { active: InkTool; styles: Record<InkTool, { color: string; weight: number }> };
function loadInks(key: string): InkPreferences {
  const defaults: InkPreferences = {
    active: 'pen',
    styles: {
      pen: { color: pageColors[0][1], weight: 3 },
      pencil: { color: pageColors[0][1], weight: 2 },
      marker: { color: pageColors[5][1], weight: 6 },
    },
  };
  try {
    const record = JSON.parse(localStorage.getItem(key) ?? 'null') as InkPreferences | null;
    if (!record || !inkTools.includes(record.active)) return defaults;
    for (const t of inkTools) {
      const style = record.styles?.[t];
      if (
        style &&
        /^#[0-9a-f]{6}$/i.test(style.color) &&
        Number.isInteger(style.weight) &&
        style.weight >= 1 &&
        style.weight <= 18
      )
        defaults.styles[t] = style;
    }
    defaults.active = record.active;
  } catch {
    /* Use the built-in pens if browser preferences are unavailable. */
  }
  return defaults;
}
const insertionTools = ['text', 'note', 'rectangle', 'ellipse', 'triangle', 'line', 'arrow'] as const;
function ToolButton({
  label,
  active,
  children,
  onClick,
  disabled = false,
}: {
  label: string;
  active?: boolean;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      className={'tool-button ' + (active ? 'active' : '')}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
type Props = {
  folder?: Course;
  draft?: import('./types').Board;
  publishDraft?: () => void;
  id: string;
  exampleSubject?: Subject;
  toggleNavigation: () => void;
  navigationOpen: boolean;
  initialTool?: MathKind;
  ns?: string;
  user?: User;
  dark: boolean;
  notify: (s: string) => void;
  navigate: (p: string) => void;
  workspaceRefresh: () => void;
  askTrash: (t: TrashTarget) => void;
};
export function BoardWorkspace({
  id,
  exampleSubject = 'algebra',
  folder,
  draft,
  publishDraft,
  toggleNavigation,
  navigationOpen,
  initialTool,
  ns,
  user,
  dark,
  notify,
  navigate,
  workspaceRefresh,
  askTrash,
}: Props) {
  const demo = id === 'demo';
  const local = demo || !!draft;
  const { state, sync } = useBoard(
    id,
    draft ? 'device-draft' : demo ? 'public-example' : ns,
    draft ?? (demo ? demoBoard : undefined),
  );
  const b = state.board,
    canEdit = b?.permission !== undefined && b.permission !== 'view',
    canManage = b?.permission === 'manage';
  const inkKey = 'doska-inks:' + (ns ?? 'device');
  const [inks, setInks] = useState(() => loadInks(inkKey));
  const pen = inks.active,
    { color, weight } = inks.styles[pen];
  const updatePen = (patch: Partial<{ color: string; weight: number }>) =>
    setInks((v) => ({ ...v, styles: { ...v.styles, [v.active]: { ...v.styles[v.active], ...patch } } }));
  useEffect(() => {
    try {
      localStorage.setItem(inkKey, JSON.stringify(inks));
    } catch {
      /* Storage is optional. */
    }
  }, [inkKey, inks]);
  const [course, setCourse] = useState<Course | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(null),
    [panel, setPanel] = useState(false),
    [tab, setTab] = useState<'materials' | 'assignments'>('materials'),
    [tool, setTool] = useState<Tool>('select');
  const [fingerPan, setFingerPan] = useState(() => localStorage.getItem('doska-finger-pan') === 'true');
  const [menu, setMenu] = useState<string | null>(null),
    [page, setPage] = useState(demo && exampleSubject === 'geometry' ? geometryDemoPage : 'main'),
    [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 }),
    [selected, setSelected] = useState(new Set<string>());
  const [editor, setEditor] = useState<{ id: string | null; item: BoardItem } | null>(null),
    [modal, setModal] = useState<
      | 'share'
      | 'history'
      | 'conflict'
      | 'page'
      | 'paper'
      | 'template'
      | 'rename'
      | 'export'
      | 'shortcuts'
      | null
    >(null),
    [history, setHistory] = useState<History[]>([]),
    [modalError, setModalError] = useState(''),
    [exporting, setExporting] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  useEffect(() => {
    if (tool !== 'select' || selected.size !== 1 || !selected.has(sectionId ?? '')) setSectionId(null);
    if (tool !== 'select' || selected.size !== 1 || !selected.has(movingId ?? '')) setMovingId(null);
  }, [selected, tool, sectionId, movingId]);
  const filePicker = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [placement, setPlacement] = useState<BoardItem | null>(null);
  const [uploading, setUploading] = useState(0);
  const [editorSaving, setEditorSaving] = useState(false);
  const [context, setContext] = useState<{ x: number; y: number; id?: string } | null>(null);
  const region = useRef<HTMLDivElement>(null),
    clipboard = useRef<Item[]>([]),
    clipToken = useRef(''),
    firstFit = useRef(false),
    initialToolOpened = useRef(false);
  const pages = useMemo(() => {
    const list = state.items
      .filter((o) => o.value?.kind === 'page')
      .sort((a, b) => (a.value!.order ?? 0) - (b.value!.order ?? 0));
    return list.some((p) => p.value?.page === 'main')
      ? list
      : [
          {
            id: mainId,
            version: 0,
            value: {
              kind: 'page',
              page: 'main',
              x: 0,
              y: 0,
              w: 0,
              h: 0,
              text: 'Страница 1',
              data: { background: 'dots' },
            },
          } satisfies Item,
          ...list,
        ];
  }, [state.items]);
  const pageObject = pages.find((p) => p.value?.page === page) ?? pages[0];
  const items = useMemo(
    () =>
      state.items.filter((i) => i.value?.page === page && i.value.kind !== 'page').sort(compareItems),
    [state.items, page],
  );
  const paper = pageObject.value?.data?.paper;
  const bg = paper?.background ?? pageObject.value?.data?.background ?? 'dots';
  const sheet = paper ?? defaultPaper(bg, dark);
  const saveSheet = (next: Paper, all = false) =>
    sync.edit(
      (all ? pages : [pageObject]).map((p) => [
        p.id,
        { ...p.value!, data: { ...p.value!.data, background: next.background, paper: next } },
      ]),
    );
  const lessonID = b?.lesson_id,
    courseID = b?.course_id;
  const refresh = () => {
    if (local) return;
    if (lessonID)
      void stored<Lesson>('/lessons/' + lessonID, ns)
        .then(setLesson)
        .catch(() => setLesson(null));
    if (courseID)
      void stored<Course>('/courses/' + courseID, ns)
        .then(setCourse)
        .catch(() => setCourse(null));
  };
  useEffect(refresh, [lessonID, courseID, demo, ns]);
  useEffect(() => {
    if (!b || firstFit.current || !region.current) return;
    firstFit.current = true;
    const { clientWidth: w, clientHeight: h } = region.current;
    if (demo) setView(fitObjects(items, w, h, 1));
    else if (items.length) setView(fitObjects(items, w, h, 1));
    else if (canEdit) setTool(pen);
  }, [b, items, demo]);
  useEffect(() => {
    if (b && !pages.some((p) => p.value?.page === page)) setPage('main');
  }, [b, pages, page]);
  useEffect(() => {
    if (modal !== 'history' || local) return;
    setModalError('');
    void api<History[]>('/boards/' + id + '/history')
      .then(setHistory)
      .catch((e) => setModalError(message(e)));
  }, [modal, id, demo]);
  const current = () => items.filter((o) => selected.has(o.id));
  const add = (v: BoardItem) => {
    const key = crypto.randomUUID();
    sync.edit([[key, v]]);
    return key;
  };
  const setToolAndMenu = (t: Tool) => {
    setPlacement(null);
    setTool(t);
    setMenu(null);
    if (inkTools.includes(t as InkTool)) setInks((v) => ({ ...v, active: t as InkTool }));
  };
  const chooseInk = (ink: string) => {
    updatePen({ color: ink });
    if (!['pen', 'pencil', 'marker'].includes(tool)) setTool(pen);
    setSelected(new Set());
  };
  const center = () => {
    const r = region.current;
    return {
      x: ((r?.clientWidth ?? 800) / 2 - view.x) / view.zoom,
      y: ((r?.clientHeight ?? 600) / 2 - view.y) / view.zoom,
    };
  };
  const placeMaterial = (item: BoardItem, point: { x: number; y: number }) => {
    if (!canEdit || item.page !== page) return;
    setSelected(new Set([add({ ...item, x: point.x - item.w / 2, y: point.y - item.h / 2 })]));
    setToolAndMenu(pen);
    setPanel(false);
  };
  const fit = () => {
    const r = region.current;
    if (r) setView(fitObjects(items, r.clientWidth, r.clientHeight));
  };
  const scale = (factor: number) => {
    const p = center(),
      next = Math.max(0.05, Math.min(5, view.zoom * factor));
    setView({
      x: (region.current?.clientWidth ?? 800) / 2 - p.x * next,
      y: (region.current?.clientHeight ?? 600) / 2 - p.y * next,
      zoom: next,
    });
  };
  const insertCalculator = (mode: 'equation' | 'calc') => {
    if (!canEdit) return;
    const p = center();
    setMenu(null);
    setEditor({
      id: null,
      item: {
        kind: 'formula',
        page,
        x: p.x - 155,
        y: p.y - 32,
        w: 310,
        h: 65,
        order: Date.now(),
        data:
          mode === 'equation'
            ? { equation: { input: '', steps: [], answer: false } }
            : { calculator: { input: '', approximate: false } },
      },
    });
  };
  const insertMath = (kind: (typeof mathTools)[number]['kind'], diagram?: Geometry, example = false) => {
    if (!canEdit) return;
    const p = center(),
      w = kind === 'formula' ? 310 : 480,
      h = kind === 'formula' ? 65 : 325;
    const item: BoardItem = {
      kind,
      page,
      x: p.x - w / 2,
      y: p.y - h / 2,
      w,
      h,
      order: Date.now(),

      data:
        kind === 'plot'
          ? { plot: newPlot() }
          : kind === 'geometry'
            ? { geometry: diagram ?? triangle(false) }
            : kind === 'solid'
              ? { solid: newSolid() }
              : undefined,
    };
    setMenu(null);
    setTool('select');
    if (kind === 'geometry' || kind === 'solid') {
      const existing = example && items.findLast((o) => o.value?.kind === kind);
      const r = region.current;
      if (example && !existing && items.length)
        item.x = Math.max(...items.map((o) => o.value!.x + o.value!.w)) + 60;
      const key = existing ? existing.id : add(item);
      setSelected(new Set([key]));
      setSectionId(null);
      setMovingId(null);
      if (example && r)
        setView(
          fitObjects(
            [existing || { id: key, value: item, version: 0 }],
            r.clientWidth,
            r.clientHeight,
            1,
          ),
        );
    } else setEditor({ id: null, item });
  };
  useEffect(() => {
    if (!initialTool || !canEdit || initialToolOpened.current) return;
    initialToolOpened.current = true;
    if (initialTool === 'calculator') insertCalculator('calc');
    else insertMath(initialTool, undefined, demo);
  }, [initialTool, canEdit]);
  const canOpen = (value: BoardItem) =>
    ['plot', 'geometry', 'formula', 'solid', 'link'].includes(value.kind) ||
    (canEdit && ['text', 'note'].includes(value.kind));
  const open = (key: string | null, value: BoardItem) => {
    if (canOpen(value)) setEditor({ id: key, item: value });
  };
  const group = (enabled: boolean) => {
    const key = enabled ? crypto.randomUUID() : undefined;
    sync.edit(current().map((o) => [o.id, { ...o.value!, group: key }]));
    setContext(null);
  };
  const rememberCopy = () => {
    clipboard.current = current();
    const token = 'Доска · ' + crypto.randomUUID();
    clipToken.current = token;
    const plain = clipboard.current
      .map(({ value }) => (value?.kind === 'link' ? value.url : value?.text))
      .filter(Boolean)
      .join('\n');
    return { token, plain: plain || token };
  };
  const copy = () => {
    if (!selected.size) return;
    const { plain } = rememberCopy();
    void navigator.clipboard?.writeText(plain).catch(() => {});
    setContext(null);
    notify('Объекты скопированы');
  };
  const paste = () => {
    if (!clipboard.current.length || !canEdit) return;
    const ids = new Map(clipboard.current.map((o) => [o.id, crypto.randomUUID()]));
    const groups = new Map<string, string>();
    const entries: [string, BoardItem][] = clipboard.current.flatMap(({ id, value: o }, i) => {
      if (!o) return [];
      if (o.group && !groups.has(o.group)) groups.set(o.group, crypto.randomUUID());
      return [
        [
          ids.get(id)!,
          {
            ...o,
            page,
            x: o.x + 22,
            y: o.y + 22,
            group: o.group && groups.get(o.group),
            from: o.from && ids.get(o.from),
            to: o.to && ids.get(o.to),
            order: Date.now() + i,
          },
        ],
      ];
    });
    void sync.edit(entries);
    setSelected(new Set(entries.map(([id]) => id)));
    setTool('select');
    setContext(null);
  };
  const insertContent = (raw: string, at = center()) => {
    if (!canEdit || !raw.trim()) return;
    const url = linkAddress(raw);
    if (!url && (raw.length > 8000 || /^\s*(?:https?:|javascript:|data:|file:)/i.test(raw))) {
      notify('Введите адрес HTTP или HTTPS либо вставьте короткий текст');
      return;
    }
    const item: BoardItem = url
      ? linkItem(page, at, url.href)
      : {
          kind: 'text',
          page,
          x: at.x - 160,
          y: at.y - 24,
          w: 320,
          h: Math.min(
            4000,
            Math.max(
              48,
              raw
                .split('\n')
                .reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 32)), 0) * 26,
            ),
          ),
          text: raw,
          order: Date.now(),
        };
    setSelected(new Set([add(item)]));
    setToolAndMenu('select');
    setContext(null);
  };
  async function placeFiles(files: File[], at = center()) {
    if (!files.length) return;
    if (!canManage || local || !lessonID) {
      notify('Файлы может загружать владелец учебной доски');
      return;
    }
    if (!navigator.onLine) {
      notify('Для загрузки файла подключитесь к интернету');
      return;
    }
    setMenu(null);
    setUploading((n) => n + 1);
    try {
      for (const [i, file] of files.entries()) {
        if (!mounted.current) break;
        if (!file.size || file.size > 80 * 1024 * 1024) throw Error('Выберите файл размером до 80 МБ');
        const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
        if (
          !pdf &&
          !/\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name) &&
          !/^image\/(png|jpeg|gif|webp|bmp)$/.test(file.type)
        )
          throw Error('На холст можно поместить PDF или изображение');
        let w = 0,
          h = 0;
        if (!pdf) {
          const bitmap = await createImageBitmap(file);
          w = bitmap.width;
          h = bitmap.height;
          bitmap.close();
        }
        const data = new FormData();
        const ext = pdf ? 'pdf' : file.type.split('/')[1] || 'png';
        data.set(
          'file',
          file,
          /\.(pdf|png|jpe?g|gif|webp|bmp)$/i.test(file.name) ? file.name : 'Вставка.' + ext,
        );
        const material = await api<Material>('/lessons/' + lessonID + '/materials', 'POST', data);
        refresh();
        if (!mounted.current) break;
        if (pdf) {
          const doc = await pdfDocument(material.id, undefined, ns);
          const sheet = await doc.getPage(1);
          const view = sheet.getViewport({ scale: 1 });
          w = view.width;
          h = view.height;
        }
        if (!mounted.current) break;
        const item = materialObject(material, 1, w, h, 0, 0, page);
        item.x = at.x - item.w / 2 + i * 24;
        item.y = at.y - item.h / 2 + i * 24;
        setSelected(new Set([add(item)]));
        setToolAndMenu(pen);
      }
    } catch (e) {
      notify(message(e));
    } finally {
      if (mounted.current) setUploading((n) => n - 1);
    }
  }
  const newLink = () => {
    setMenu(null);
    setContext(null);
    setEditor({ id: null, item: linkItem(page, center()) });
  };
  const clipboardActive = (target: EventTarget | null) =>
    !editor &&
    !modal &&
    !document.querySelector('dialog[open]') &&
    !(
      target instanceof Element &&
      target.closest('input,textarea,select,[contenteditable=true],math-field')
    ) &&
    !window.getSelection()?.toString();
  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      if (!clipboardActive(e.target) || !selected.size || !e.clipboardData) return;
      const { token, plain } = rememberCopy();
      e.clipboardData.setData('text/plain', plain);
      e.clipboardData.setData('application/x-doska-selection', token);
      e.preventDefault();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!canEdit || !clipboardActive(e.target) || !e.clipboardData) return;
      if (e.clipboardData.files.length) {
        e.preventDefault();
        void placeFiles(Array.from(e.clipboardData.files));
        return;
      }
      const data = e.clipboardData,
        raw =
          data.getData('text/plain') ||
          data
            .getData('text/uri-list')
            .split('\n')
            .find((s) => s.trim() && !s.startsWith('#')) ||
          '';
      if (
        clipToken.current &&
        (data.getData('application/x-doska-selection') === clipToken.current ||
          raw === clipToken.current)
      ) {
        e.preventDefault();
        paste();
      } else if (raw.trim()) {
        e.preventDefault();
        insertContent(raw);
      }
    };
    addEventListener('copy', onCopy);
    addEventListener('paste', onPaste);
    return () => {
      removeEventListener('copy', onCopy);
      removeEventListener('paste', onPaste);
    };
  });
  const remove = () => {
    sync.edit(current().map((o) => [o.id, null]));
    setSelected(new Set());
    setContext(null);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        editor ||
        modal ||
        document.querySelector('dialog[open]') ||
        ['INPUT', 'TEXTAREA', 'SELECT', 'MATH-FIELD'].includes((e.target as HTMLElement)?.tagName) ||
        (e.target as HTMLElement)?.isContentEditable
      )
        return;
      const value = e.key.toLowerCase(),
        modifier = e.ctrlKey || e.metaKey;
      if (placement) {
        if (value === 'escape') {
          e.preventDefault();
          setPlacement(null);
        }
        return;
      }
      if (modifier && value === 'k' && canEdit) {
        e.preventDefault();
        const selection = current();
        if (selection.length === 1 && selection[0].value?.kind === 'link')
          open(selection[0].id, selection[0].value);
        else newLink();
        return;
      }
      if (modifier && value === 'z' && canEdit) {
        e.preventDefault();
        if (e.shiftKey) sync.redo();
        else sync.undo();
        return;
      }
      if (modifier && value === 'y' && canEdit) {
        e.preventDefault();
        sync.redo();
        return;
      }
      if (modifier && value === 'g' && canEdit) {
        e.preventDefault();
        group(!e.shiftKey);
        return;
      }
      if ((value === 'delete' || value === 'backspace') && canEdit && selected.size) {
        e.preventDefault();
        remove();
        return;
      }
      if (value === 'escape') {
        setFocusMode(false);
        setSelected(new Set());
        setMenu(null);
        setContext(null);
        return;
      }
      if (value === '0') {
        fit();
        return;
      }
      if (!modifier && !e.altKey) {
        const mapping: Record<string, Tool> = {
          v: 'select',
          h: 'pan',
          p: pen,
          e: 'eraser',
          r: 'rectangle',
          o: 'ellipse',
          l: 'line',
          a: 'arrow',
          t: 'text',
          n: 'note',
        };
        if (mapping[value] && (canEdit || ['select', 'pan'].includes(mapping[value])))
          setToolAndMenu(mapping[value]);
        if (value === '=' || value === '+') scale(1.2);
        if (value === '-') scale(1 / 1.2);
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  const changePage = (next: string) => {
    setPlacement(null);
    setPage(next);
    setSelected(new Set());
    setMenu(null);
    const r = region.current;
    if (r) {
      const values = state.items.filter((i) => i.value?.page === next && i.value.kind !== 'page');
      setView(fitObjects(values, r.clientWidth, r.clientHeight, 1));
    }
  };
  const saveEditor = async (v: BoardItem) => {
    if (editorSaving) return;
    const existing = editor?.id,
      key = existing ?? crypto.randomUUID();
    setEditorSaving(true);
    try {
      const durable = await sync.edit([[key, v]]);
      if (!durable && !navigator.onLine) {
        setEditor({ id: key, item: v });
        notify('Изменение не записано на устройстве');
        return;
      }
      if (!existing) setSelected(new Set([key]));
      setEditor(null);
      setTool('select');
    } finally {
      setEditorSaving(false);
    }
  };
  if (!b)
    return (
      <div className="workspace-loading">
        <div className="workspace-loading-icon">
          {state.error ? <AlertCircle size={24} /> : <Layers3 size={24} />}
        </div>
        <h2>{state.error ?? 'Открываем доску…'}</h2>
        {state.error && (
          <button className="button secondary" onClick={() => navigate('/')}>
            В рабочее пространство
          </button>
        )}
      </div>
    );
  const algebraExample = demo && exampleSubject === 'algebra';
  const assignmentItems = algebraExample ? demoAssignments : (lesson?.assignments ?? []),
    lessonMaterials = algebraExample
      ? demoMaterials
      : [...(lesson?.materials ?? []), ...(course?.materials ?? [])];
  const lessonTitle = demo
    ? initialTool === 'solid'
      ? 'Стереометрия'
      : subjects[exampleSubject].example
    : b.name;
  const singleSelection = selected.size === 1 ? items.find((item) => selected.has(item.id)) : undefined;
  const openSelection =
    singleSelection?.value && canOpen(singleSelection.value) ? singleSelection : undefined;
  const live = singleSelection?.value;
  const solid = live?.data?.solid;
  const figure = live?.kind === 'solid' || live?.kind === 'geometry';
  const placingSection =
    canEdit &&
    tool === 'select' &&
    singleSelection &&
    sectionId === singleSelection.id &&
    solid &&
    (solid.anchors?.length ?? 0) < 3
      ? { id: singleSelection.id, index: solid.anchors?.length ?? 0 }
      : undefined;
  const pageIndex = pages.indexOf(pageObject);
  const toggleMenu = (key: string) => {
    setContext(null);
    setMenu(menu === key ? null : key);
  };
  const handleExport = async (format: 'png' | 'pdf', all: boolean) => {
    setExporting(true);
    setModalError('');
    try {
      const { exportPages } = await import('./export');
      const result = await exportPages(
        format,
        (all ? pages : [pageObject]).map((p) => ({
          name: p.value!.text ?? '',
          items: state.items.filter((o) => o.value?.page === p.value?.page && o.value?.kind !== 'page'),
          background: p.value?.data?.paper?.background ?? p.value?.data?.background ?? 'dots',
          paper: p.value?.data?.paper,
        })),
        lessonTitle,
        demo ? undefined : id,
        demo ? 'public-example' : ns,
      );
      notify(result ? 'Экспорт завершён. Некоторые материалы были недоступны.' : 'Экспорт завершён');
      setModal(null);
    } catch (e) {
      setModalError(message(e));
    } finally {
      setExporting(false);
    }
  };
  return (
    <section className={'board-workspace' + (focusMode ? ' focus-writing' : '')}>
      <div className="board-head">
        <div className="board-heading">
          <button
            className="icon-button"
            aria-label={navigationOpen ? 'Свернуть навигацию' : 'Открыть меню'}
            title="Навигация"
            onClick={toggleNavigation}
          >
            <Menu size={19} />
          </button>
          <button
            className="back-to-boards"
            aria-label={
              folder ? 'В папку ' + folder.name : user?.role === 'student' ? 'Мой кабинет' : 'Доски'
            }
            onClick={() => navigate(folder ? '/folders/' + folder.id : '/')}
          >
            <Layers3 size={17} />
            <span>{folder?.name ?? (user?.role === 'student' ? 'Мой кабинет' : 'Доски')}</span>
          </button>
          <span className="board-path-separator" aria-hidden="true">
            /
          </span>
          <div className="board-title">
            <h1>
              {canManage && !demo ? (
                <button title="Переименовать доску" onClick={() => setModal('rename')}>
                  {lessonTitle}
                </button>
              ) : (
                lessonTitle
              )}
            </h1>
          </div>
        </div>
        <div className="board-head-actions">
          <button
            className={'sync-status ' + state.status}
            title={state.error ?? statusLabels[state.status]}
            aria-label={statusLabels[state.status]}
            onClick={() => {
              if (state.conflicts.length) setModal('conflict');
              else if (state.error) notify(state.error);
            }}
          >
            {state.status === 'offline' ? (
              <CloudOff size={18} />
            ) : state.status === 'saved' ? (
              <Cloud size={18} />
            ) : state.status === 'conflict' ? (
              <AlertCircle size={17} />
            ) : (
              <Cloud size={18} />
            )}
            <span>
              {draft && state.status === 'saved' ? 'На устройстве' : statusLabels[state.status]}
            </span>
          </button>
          {!draft && (
            <button
              className={'button secondary material-toggle ' + (panel ? 'active' : '')}
              aria-label={panel ? 'Скрыть панель материалов' : 'Открыть материалы'}
              aria-expanded={panel}
              onClick={() => {
                setMenu(null);
                setPanel(!panel);
              }}
            >
              <FileText size={17} />
              <span>Материалы</span>
            </button>
          )}
          <div className="board-overflow">
            <button
              className="icon-button outlined head-icon"
              aria-label="Действия с доской"
              aria-expanded={menu === 'board-actions'}
              onClick={() => toggleMenu('board-actions')}
            >
              <MoreHorizontal size={19} />
            </button>
            {menu === 'board-actions' && (
              <div className="popover board-action-menu">
                {canEdit && (
                  <div className="mobile-history">
                    <button
                      disabled={!sync.canUndo()}
                      onClick={() => {
                        sync.undo();
                        setMenu(null);
                      }}
                    >
                      <Undo2 size={16} /> Отменить
                    </button>
                    <button
                      disabled={!sync.canRedo()}
                      onClick={() => {
                        sync.redo();
                        setMenu(null);
                      }}
                    >
                      <Redo2 size={16} /> Повторить
                    </button>
                  </div>
                )}
                <button
                  onClick={() => {
                    if (navigationOpen) toggleNavigation();
                    setFocusMode(true);
                    setPanel(false);
                    setMenu(null);
                  }}
                >
                  <PanelTopClose size={16} /> Только холст
                </button>
                {canManage && !local && !b.is_template && (
                  <button
                    disabled={state.status !== 'saved'}
                    title={state.status !== 'saved' ? 'Дождитесь синхронизации доски' : undefined}
                    onClick={() => {
                      setMenu(null);
                      setModal('template');
                    }}
                  >
                    <Copy size={16} />
                    Сохранить как шаблон
                  </button>
                )}
                {canManage && !demo && (
                  <button
                    onClick={() => {
                      setMenu(null);
                      setModal('rename');
                    }}
                  >
                    <PenLine size={16} /> Переименовать доску
                  </button>
                )}
                {lesson && !b.personal && (
                  <button onClick={() => navigate('/lessons/' + lessonID)}>
                    <BookOpen size={16} /> Открыть урок
                  </button>
                )}
                {demo && (
                  <button onClick={() => navigate(subjectPath(exampleSubject))}>
                    <BookOpen size={16} /> {subjects[exampleSubject].title}
                  </button>
                )}
                <button
                  onClick={() => {
                    setModal('history');
                    setMenu(null);
                  }}
                >
                  <HistoryIcon size={17} /> История изменений
                </button>
                <button
                  onClick={() => {
                    setModalError('');
                    setModal('export');
                    setMenu(null);
                  }}
                >
                  <Download size={17} /> Экспорт доски
                </button>
                <button
                  onClick={() => {
                    setModal('shortcuts');
                    setMenu(null);
                  }}
                >
                  Горячие клавиши
                </button>
                {canManage && !demo && (
                  <button
                    className="danger"
                    disabled={state.status !== 'saved' && !(draft && state.status === 'offline')}
                    title={
                      !draft && state.status !== 'saved' ? 'Дождитесь синхронизации доски' : undefined
                    }
                    onClick={() => {
                      setMenu(null);
                      askTrash({
                        kind: draft ? 'drafts' : 'boards',
                        id,
                        name: b.name,
                        parent: draft
                          ? undefined
                          : [
                              folder?.name ?? b.course_name,
                              b.lesson_name !== b.name ? b.lesson_name : '',
                            ]
                              .filter(Boolean)
                              .join(' · '),
                      });
                    }}
                  >
                    <Trash2 size={16} />
                    Удалить доску
                  </button>
                )}
              </div>
            )}
          </div>
          {(canManage || demo) && (
            <button
              className="button primary share-button"
              aria-label={draft ? 'Сохранить в облако' : 'Поделиться'}
              disabled={!!draft && state.status === 'syncing'}
              onClick={() => (draft ? publishDraft?.() : setModal('share'))}
            >
              <Link2 size={17} />
              <span>{draft ? 'Сохранить в облако' : 'Поделиться'}</span>
            </button>
          )}
        </div>
      </div>
      <div className="board-content">
        <div className="board-main">
          <div className="writing-toolbar" aria-label="Инструменты доски">
            {canManage && !local && (
              <input
                type="file"
                ref={filePicker}
                accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.bmp"
                multiple
                hidden
                aria-label="Поместить файлы на доску"
                onChange={(e) => {
                  void placeFiles(Array.from(e.target.files ?? []));
                  e.target.value = '';
                }}
              />
            )}
            <div className="writing-tools">
              <ToolButton
                label="Выделение (V)"
                active={tool === 'select' || (!canEdit && tool !== 'pan')}
                onClick={() => setToolAndMenu('select')}
              >
                {tools.select.icon}
              </ToolButton>
              <ToolButton
                label="Перемещение (H)"
                active={tool === 'pan'}
                onClick={() => setToolAndMenu('pan')}
              >
                {tools.pan.icon}
              </ToolButton>
              {canEdit && (
                <>
                  <div className="writing-anchor pen-switch">
                    <ToolButton
                      label={tools[pen].label + ' (P)'}
                      active={tool === pen}
                      onClick={() => setToolAndMenu(pen)}
                    >
                      {tools[pen].icon}
                      <span className="pen-name">{tools[pen].label}</span>
                    </ToolButton>
                    <button
                      className="pen-chevron"
                      aria-label="Выбор пера"
                      aria-expanded={menu === 'pens'}
                      onClick={() => toggleMenu('pens')}
                    >
                      <ChevronDown size={15} />
                    </button>
                    {menu === 'pens' && (
                      <div className="popover writing-menu pen-options">
                        {inkTools.map((t) => (
                          <button key={t} onClick={() => setToolAndMenu(t)}>
                            {tools[t].icon}
                            {tools[t].label}
                            {t === pen && <Check size={15} />}
                          </button>
                        ))}
                        <label>
                          Толщина{' '}
                          <input
                            type="range"
                            aria-label="Толщина пера"
                            min="1"
                            max="18"
                            value={weight}
                            onChange={(e) => updatePen({ weight: Number(e.target.value) })}
                          />
                        </label>
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={fingerPan}
                            onChange={(e) => {
                              setFingerPan(e.target.checked);
                              localStorage.setItem('doska-finger-pan', String(e.target.checked));
                            }}
                          />{' '}
                          Пальцем только перемещать
                        </label>
                      </div>
                    )}
                  </div>
                  <ToolButton
                    label="Ластик (E)"
                    active={tool === 'eraser'}
                    onClick={() => setToolAndMenu('eraser')}
                  >
                    {tools.eraser.icon}
                  </ToolButton>
                </>
              )}
            </div>
            {canEdit && (
              <>
                <div className="writing-palette" aria-label="Цвет пера">
                  {pageColors.slice(0, 3).map(([name, hex]) => (
                    <button
                      type="button"
                      key={hex}
                      aria-label={name}
                      title={name}
                      aria-pressed={color === hex}
                      className={'ink-choice ' + (color === hex ? 'active' : '')}
                      onClick={() => chooseInk(hex)}
                    >
                      <span style={{ background: hex }} />
                    </button>
                  ))}
                  <div className="writing-anchor">
                    <ToolButton
                      label="Другой цвет"
                      active={menu === 'style'}
                      onClick={() => toggleMenu('style')}
                    >
                      <Palette
                        style={
                          pageColors.slice(0, 3).some(([, hex]) => hex === color) ? undefined : { color }
                        }
                      />
                    </ToolButton>
                    {menu === 'style' && (
                      <div className="popover writing-menu custom-ink">
                        {pageColors.slice(3).map(([name, hex]) => (
                          <button
                            key={hex}
                            onClick={() => {
                              chooseInk(hex);
                              setMenu(null);
                            }}
                          >
                            <span className="extra-swatch" style={{ background: hex }} />
                            {name}
                          </button>
                        ))}
                        <label>
                          Цвет пера{' '}
                          <input
                            aria-label="Свой цвет"
                            type="color"
                            value={color}
                            onChange={(e) => chooseInk(e.target.value)}
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>
                <div className="writing-actions">
                  <ToolButton label="Отменить (Ctrl+Z)" onClick={sync.undo} disabled={!sync.canUndo()}>
                    <Undo2 />
                  </ToolButton>
                  <ToolButton
                    label="Повторить (Ctrl+Shift+Z)"
                    onClick={sync.redo}
                    disabled={!sync.canRedo()}
                  >
                    <Redo2 />
                  </ToolButton>
                  <div className="writing-anchor">
                    <ToolButton
                      label="Добавить объект"
                      active={menu === 'shapes' || insertionTools.some((t) => t === tool)}
                      onClick={() => toggleMenu('shapes')}
                    >
                      <Plus />
                      <span className="insert-label">Добавить</span>
                    </ToolButton>
                    {menu === 'shapes' && (
                      <div className="popover writing-menu align-end">
                        <button onClick={() => insertMath('formula')}>
                          <span aria-hidden="true" className="sigma">
                            ƒ
                          </span>{' '}
                          Формула
                        </button>
                        <button onClick={() => insertCalculator('equation')}>
                          <Calculator />
                          Уравнение
                        </button>
                        <button onClick={newLink}>
                          <Link2 /> Ссылка <kbd>Ctrl K</kbd>
                        </button>
                        {canManage && !local && (
                          <button
                            onClick={() => {
                              setMenu(null);
                              filePicker.current?.click();
                            }}
                          >
                            <ImagePlus /> Изображение или PDF
                          </button>
                        )}
                        {insertionTools.map((t) => (
                          <button key={t} onClick={() => setToolAndMenu(t)}>
                            {tools[t].icon}
                            {tools[t].label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="writing-anchor pen-switch calculator-switch">
                    <ToolButton label="Калькулятор" onClick={() => insertCalculator('calc')}>
                      <Calculator />
                      <span className="pen-name">Калькулятор</span>
                    </ToolButton>
                    <button
                      className="pen-chevron"
                      aria-label="Математика"
                      title="Математические инструменты"
                      aria-expanded={menu === 'math'}
                      onClick={() => toggleMenu('math')}
                    >
                      <ChevronDown size={15} />
                    </button>
                    {menu === 'math' && (
                      <div className="popover writing-menu align-end">
                        {(Object.keys(subjects) as Subject[]).map((subject) => (
                          <div className="math-tool-group" key={subject}>
                            <span>{subjects[subject].title}</span>
                            {mathTools
                              .filter((t) =>
                                subjects[subject].tools.some((item) => item.kind === t.kind),
                              )
                              .map(({ kind, title, icon: Icon }) => (
                                <button key={kind} onClick={() => insertMath(kind)}>
                                  <Icon size={17} />
                                  {title}
                                </button>
                              ))}
                            {subject === 'geometry' && (
                              <button onClick={() => insertMath('geometry', vectorDiagram())}>
                                <ArrowRight size={17} />
                                Векторы
                              </button>
                            )}
                            {subject === 'algebra' && (
                              <button onClick={() => insertCalculator('equation')}>
                                <Calculator size={17} />
                                Уравнение
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
          <div
            ref={region}
            className="board-region"
            onDragOver={(e) => {
              if (
                canEdit &&
                e.dataTransfer.types.some(
                  (t) => t === 'text/uri-list' || t === 'text/plain' || t === 'Files',
                )
              )
                e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (!canEdit) return;
              const raw =
                e.dataTransfer
                  .getData('text/uri-list')
                  .split('\n')
                  .find((s) => s.trim() && !s.startsWith('#')) || e.dataTransfer.getData('text/plain');
              const rect = e.currentTarget.getBoundingClientRect();
              const at = {
                x: (e.clientX - rect.left - view.x) / view.zoom,
                y: (e.clientY - rect.top - view.y) / view.zoom,
              };
              if (e.dataTransfer.files.length) void placeFiles(Array.from(e.dataTransfer.files), at);
              else insertContent(raw, at);
            }}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).tagName === 'CANVAS' && e.button !== 2) {
                setContext(null);
                setMenu(null);
              }
            }}
          >
            {placement && canEdit && placement.page === page && (
              <>
                <button
                  className="material-placement"
                  aria-label="Разместить материал в этой точке"
                  autoFocus
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const at =
                      e.detail === 0
                        ? center()
                        : {
                            x: (e.clientX - rect.left - view.x) / view.zoom,
                            y: (e.clientY - rect.top - view.y) / view.zoom,
                          };
                    placeMaterial(placement, at);
                    notify('Материал добавлен на доску');
                  }}
                />
                <div className="placement-prompt" role="status">
                  Коснитесь места для центра материала
                  <button className="button secondary small" onClick={() => setPlacement(null)}>
                    Отмена
                  </button>
                </div>
              </>
            )}
            {uploading > 0 && (
              <div className="placing-file" role="status">
                Загружаем на доску…
              </div>
            )}
            <BoardStage
              items={items}
              selected={selected}
              select={setSelected}
              tool={tool}
              page={page}
              view={view}
              setView={setView}
              background={bg}
              paper={paper}
              dark={dark}
              canEdit={canEdit}
              color={color}
              weight={weight}
              fingerPan={fingerPan}
              board={demo ? undefined : id}
              ns={demo ? 'public-example' : ns}
              add={(v) => {
                add(v);
              }}
              placingSection={placingSection}
              moveSolid={!!singleSelection && movingId === singleSelection.id}
              onSectionPoint={(count) => {
                if (count === 3) setSectionId(null);
              }}
              notify={notify}
              mutate={sync.edit}
              open={open}
              menu={setContext}
            />
            {focusMode && (
              <button className="button secondary exit-focus" onClick={() => setFocusMode(false)}>
                <PanelTopClose size={16} /> Вернуть панели
              </button>
            )}
            {!items.length && !sheet.axes && (
              <div className="canvas-empty">
                <span>
                  <Shapes size={23} />
                </span>
                <strong>{canEdit ? 'Чистый холст' : 'На этой странице пока пусто'}</strong>
                {canEdit && <small>Пишите пером или вставьте ссылку</small>}
              </div>
            )}
            {selected.size > 0 && (canEdit || openSelection) && (
              <div className="selection-tools">
                {figure ? (
                  <span className="figure-name">
                    {solid
                      ? solids[solid.kind]
                      : live.data?.geometry?.mode === 'vectors'
                        ? 'Векторы'
                        : 'Планиметрия'}
                  </span>
                ) : (
                  <span>{selected.size} выбрано</span>
                )}
                {figure && tool === 'select' && canEdit && (
                  <div className="figure-hint" role="status">
                    {placingSection
                      ? 'Выберите точку ' + 'ABC'[placingSection.index] + ' на теле'
                      : solid
                        ? movingId === singleSelection!.id
                          ? 'Потяните фигуру для переноса'
                          : 'Потяните грань для поворота'
                        : 'Потяните вершину для изменения'}
                  </div>
                )}
                {singleSelection && canEdit && tool === 'select' && live?.data?.geometry && (
                  <div className="construction-anchor">
                    <button
                      className="figure-section"
                      aria-expanded={menu === 'constructions'}
                      onClick={() => toggleMenu('constructions')}
                    >
                      Построения <ChevronDown size={12} />
                    </button>
                    {menu === 'constructions' && (
                      <ConstructionPanel
                        model={live.data.geometry}
                        change={(geometry) =>
                          void sync.edit([
                            [singleSelection.id, { ...live, data: { ...live.data, geometry } }],
                          ])
                        }
                      />
                    )}
                  </div>
                )}
                {solid && singleSelection && canEdit && tool === 'select' && (
                  <>
                    <select
                      className="figure-preset"
                      aria-label="Фигура в пространстве"
                      value={solid.kind}
                      onChange={(e) => {
                        setSectionId(null);
                        void sync.edit([
                          [
                            singleSelection.id,
                            {
                              ...live!,
                              data: {
                                ...live!.data,
                                solid: { ...newSolid(e.target.value as SolidKind), axes: solid.axes },
                              },
                            },
                          ],
                        ]);
                      }}
                    >
                      {(!presetBodies.some((kind) => kind === solid.kind)
                        ? [solid.kind, ...presetBodies]
                        : presetBodies
                      ).map((kind) => (
                        <option key={kind} value={kind}>
                          {solids[kind]}
                        </option>
                      ))}
                    </select>
                    <ToolButton
                      label="Перенести фигуру"
                      active={movingId === singleSelection.id}
                      onClick={() => {
                        setSectionId(null);
                        setMovingId(movingId === singleSelection.id ? null : singleSelection.id);
                      }}
                    >
                      <Hand />
                    </ToolButton>
                    {supportsSection(solid.kind) && (
                      <button
                        className="figure-section"
                        aria-pressed={!!placingSection}
                        onClick={() => {
                          setMovingId(null);
                          if (placingSection) setSectionId(null);
                          else {
                            if ((solid.anchors?.length ?? 0) === 3 || (solid.section && !solid.anchors))
                              void sync.edit([
                                [
                                  singleSelection.id,
                                  {
                                    ...live!,
                                    data: {
                                      ...live!.data,
                                      solid: { ...solid, anchors: [], section: false },
                                    },
                                  },
                                ],
                              ]);
                            setSectionId(singleSelection.id);
                          }
                        }}
                      >
                        {placingSection
                          ? 'Завершить выбор'
                          : (solid.anchors?.length ?? 0) === 3
                            ? 'Новое сечение'
                            : 'Сечение по точкам'}
                      </button>
                    )}
                  </>
                )}
                {openSelection?.value?.kind === 'link' && linkAddress(openSelection.value.url ?? '') && (
                  <a
                    className="selection-link"
                    href={linkAddress(openSelection.value.url ?? '')!.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={15} /> Открыть ссылку
                  </a>
                )}
                {openSelection && (
                  <ToolButton
                    label="Открыть выбранный объект"
                    onClick={() => open(openSelection.id, openSelection.value!)}
                  >
                    <Maximize2 />
                  </ToolButton>
                )}
                {canEdit && (
                  <>
                    <ToolButton label="Копировать" onClick={copy}>
                      <Copy />
                    </ToolButton>
                    {selected.size > 1 && (
                      <ToolButton label="Сгруппировать" onClick={() => group(true)}>
                        <Group />
                      </ToolButton>
                    )}
                    {current().some((o) => o.value?.group) && (
                      <ToolButton label="Разгруппировать" onClick={() => group(false)}>
                        <Ungroup />
                      </ToolButton>
                    )}
                  </>
                )}
              </div>
            )}
            {context && (
              <div
                className="popover context-menu"
                style={{
                  left: Math.min(context.x, innerWidth - 215),
                  top: Math.min(context.y, innerHeight - 235),
                }}
              >
                {context.id && (
                  <>
                    <button
                      onClick={() => {
                        const o = items.find((i) => i.id === context.id);
                        if (o?.value) open(o.id, o.value);
                        setContext(null);
                      }}
                    >
                      Открыть объект
                    </button>
                    <button onClick={copy}>
                      <Copy size={16} /> Копировать
                    </button>
                  </>
                )}
                {canEdit && (
                  <>
                    <button onClick={newLink}>
                      <Link2 size={16} /> Вставить ссылку
                    </button>
                    <button disabled={!clipboard.current.length} onClick={paste}>
                      <Copy size={16} /> Вставить
                    </button>
                    {context.id && (
                      <>
                        <button
                          onClick={() => {
                            sync.edit(current().map((o) => [o.id, { ...o.value!, order: Date.now() }]));
                            setContext(null);
                          }}
                        >
                          <BringToFront size={16} /> На передний план
                        </button>
                        <button className="danger" onClick={remove}>
                          Удалить
                        </button>
                      </>
                    )}
                  </>
                )}
                <button
                  onClick={() => {
                    fit();
                    setContext(null);
                  }}
                >
                  <Maximize size={16} /> Показать всё
                </button>
              </div>
            )}
          </div>
          <div className="board-footer">
            <div className="pages">
              <div className="page-picker">
                <button
                  className="page-picker-trigger"
                  aria-label="Страницы доски"
                  aria-expanded={menu === 'pages'}
                  onClick={() => toggleMenu('pages')}
                >
                  <Layers3 size={16} />
                  <span>{pageObject.value?.text}</span>
                  {pages.length > 1 && (
                    <small>
                      {pageIndex + 1}/{pages.length}
                    </small>
                  )}
                  <ChevronDown size={14} />
                </button>
                {menu === 'pages' && (
                  <div className="popover page-picker-menu">
                    {pages.map((p) => (
                      <button key={p.id} onClick={() => changePage(p.value!.page)}>
                        {p.value!.text}
                        {pageObject.id === p.id && <Check size={14} />}
                      </button>
                    ))}
                    {canEdit && (
                      <button
                        onClick={() => {
                          setMenu(null);
                          setModal('page');
                        }}
                      >
                        <Plus size={16} />
                        Добавить страницу
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="board-view-actions">
              {canEdit && (
                <div className="canvas-panel-anchor">
                  <button
                    className="paper-trigger"
                    aria-label="Холст"
                    title="Настройки холста"
                    aria-expanded={menu === 'canvas'}
                    onClick={() => toggleMenu('canvas')}
                  >
                    <Grid2X2 size={16} />
                    <span>Холст</span>
                    <ChevronDown size={13} />
                  </button>
                  {menu === 'canvas' && (
                    <CanvasPanel
                      paper={sheet}
                      change={(patch) => void saveSheet({ ...sheet, ...patch })}
                      originVisible={
                        !!paper &&
                        (sheet.origin[0] !== 0 || sheet.origin[1] !== 0) &&
                        Math.abs(center().x - sheet.origin[0]) * view.zoom <
                          (region.current?.clientWidth ?? 0) / 2 - 36 &&
                        Math.abs(center().y - sheet.origin[1]) * view.zoom <
                          (region.current?.clientHeight ?? 0) / 2 - 36
                      }
                      centerOrigin={() => {
                        const p = center();
                        return [
                          sheet.origin[0] +
                            Math.round((p.x - sheet.origin[0]) / sheet.step) * sheet.step,
                          sheet.origin[1] +
                            Math.round((p.y - sheet.origin[1]) / sheet.step) * sheet.step,
                        ];
                      }}
                      more={() => {
                        setMenu(null);
                        setModal('paper');
                      }}
                    />
                  )}
                </div>
              )}
              <button
                className="icon-button zoom-step"
                title="Уменьшить масштаб"
                aria-label="Уменьшить масштаб"
                onClick={() => scale(1 / 1.2)}
              >
                <Minus size={17} />
              </button>
              <button className="zoom-number" title="Масштаб 100%" onClick={() => scale(1 / view.zoom)}>
                {Math.round(view.zoom * 100)}%
              </button>
              <button
                className="icon-button zoom-step"
                title="Увеличить масштаб"
                aria-label="Увеличить масштаб"
                onClick={() => scale(1.2)}
              >
                <Plus size={17} />
              </button>
              <button
                className="icon-button fit-button"
                title="Показать всё (0)"
                aria-label="Показать всё"
                onClick={fit}
              >
                <Maximize size={17} />
              </button>
            </div>
          </div>
        </div>
        {panel ? (
          <aside className="right-panel">
            <div className="right-title">
              <div className="right-title-icon">
                <FileText size={17} />
              </div>
              <strong>Материалы урока</strong>
              <button
                className="icon-button"
                title="Свернуть материалы"
                aria-label="Свернуть материалы"
                onClick={() => setPanel(false)}
              >
                <PanelRightClose size={17} />
              </button>
            </div>
            <div className="panel-tabs">
              <button
                className={tab === 'materials' ? 'active' : ''}
                onClick={() => setTab('materials')}
              >
                <FileText size={15} /> Материалы
              </button>
              <button
                className={tab === 'assignments' ? 'active' : ''}
                onClick={() => setTab('assignments')}
              >
                <ListTodo size={15} /> Задания
              </button>
            </div>
            <div className="panel-body">
              {tab === 'materials' ? (
                <MaterialList
                  materials={lessonMaterials}
                  searchable
                  scope={lessonID ? '/lessons/' + lessonID : undefined}
                  manage={!!canManage && !demo && !!lesson}
                  destinationLabel={'Занятие · ' + (lesson?.name ?? b.lesson_name)}
                  ns={ns}
                  refresh={refresh}
                  notify={notify}
                  insert={
                    canEdit && lessonMaterials.length
                      ? (m, n, w, h, pick) => {
                          const item = materialObject(m, n, w, h, 0, 0, page);
                          if (pick) {
                            setPlacement(item);
                            setSelected(new Set());
                            setContext(null);
                            setMenu(null);
                            setPanel(false);
                          } else placeMaterial(item, center());
                        }
                      : undefined
                  }
                />
              ) : (
                <Assignments
                  items={assignmentItems}
                  scope={lessonID ? '/lessons/' + lessonID : undefined}
                  manage={!!canManage && !demo && !!lesson}
                  user={user}
                  refresh={refresh}
                  notify={notify}
                />
              )}
              {!lesson && !course && !demo && (
                <p className="panel-hint">Материалы видны участникам с доступом к уроку.</p>
              )}
            </div>
          </aside>
        ) : null}
      </div>
      {editor &&
        (editor.item.kind === 'formula' ? (
          <Suspense
            fallback={
              <Dialog title="Математика" close={() => setEditor(null)}>
                <p>Открываем калькулятор…</p>
              </Dialog>
            }
          >
            <CalculatorDialog
              key={editor.id ?? 'new'}
              item={editor.item}
              creating={!editor.id}
              readOnly={!canEdit}
              save={saveEditor}
              close={() => setEditor(null)}
            />
          </Suspense>
        ) : editor.item.kind === 'link' ? (
          <Dialog title={editor.id ? 'Ссылка' : 'Вставить ссылку'} close={() => setEditor(null)}>
            {editor.id && linkAddress(editor.item.url ?? '') && (
              <a
                className="board-link-target"
                href={linkAddress(editor.item.url ?? '')!.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={16} />
                Открыть {linkAddress(editor.item.url ?? '')!.host}
              </a>
            )}
            {canEdit && (
              <Form
                label={editor.id ? 'Сохранить' : 'Вставить на доску'}
                cancel={() => setEditor(null)}
                action={async (d) => {
                  const url = linkAddress(field(d, 'url'));
                  if (!url) throw Error('Укажите адрес сайта HTTP или HTTPS');
                  await saveEditor({ ...editor.item, url: url.href, text: field(d, 'title').trim() });
                }}
              >
                <label>
                  Адрес сайта
                  <input
                    name="url"
                    type="text"
                    inputMode="url"
                    autoFocus
                    required
                    maxLength={4000}
                    defaultValue={editor.item.url}
                    placeholder="https://"
                  />
                </label>
                <label>
                  Название (необязательно)
                  <input name="title" maxLength={240} defaultValue={editor.item.text} />
                </label>
              </Form>
            )}
          </Dialog>
        ) : ['plot', 'geometry', 'solid'].includes(editor.item.kind) ? (
          <Suspense
            fallback={
              <Dialog title="Открываем редактор…" close={() => setEditor(null)}>
                <p className="muted">Загружаются инструменты</p>
              </Dialog>
            }
          >
            <MathEditor
              key={editor.id ?? editor.item.kind}
              value={editor.item}
              save={saveEditor}
              saving={editorSaving}
              readOnly={!canEdit}
              close={() => setEditor(null)}
            />
          </Suspense>
        ) : (
          <Dialog
            title={editor.item.kind === 'note' ? 'Стикер' : 'Текстовый блок'}
            close={() => setEditor(null)}
          >
            <Form
              cancel={() => setEditor(null)}
              action={(d) =>
                saveEditor({
                  ...editor.item,
                  text: field(d, 'text'),
                  data: { ...editor.item.data, fontSize: Number(field(d, 'font') || 16) },
                })
              }
            >
              <label>
                Текст
                <textarea
                  name="text"
                  defaultValue={editor.item.text}
                  required
                  rows={6}
                  maxLength={10000}
                />
              </label>
              <label>
                Размер текста
                <input
                  type="number"
                  min="9"
                  max="120"
                  name="font"
                  defaultValue={editor.item.data?.fontSize ?? (editor.item.kind === 'note' ? 15 : 18)}
                />
              </label>
            </Form>
          </Dialog>
        ))}
      {modal === 'share' &&
        (demo ? (
          <Dialog title="Поделиться примером" close={() => setModal(null)}>
            <p>
              Получатель откроет исходный пример урока. Ваши пометки в примере хранятся на этом
              устройстве.
            </p>
            <label className="copy-fallback">
              Адрес примера
              <input
                readOnly
                value={location.origin + '/demo/' + exampleSubject}
                onFocus={(e) => e.currentTarget.select()}
              />
            </label>
            <button
              className="button primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(location.origin + '/demo/' + exampleSubject);
                  notify('Ссылка скопирована');
                } catch {
                  notify('Выделите и скопируйте адрес примера');
                }
              }}
            >
              <Copy size={16} /> Скопировать адрес
            </button>
          </Dialog>
        ) : (
          <ShareDialog scope={'/boards/' + id} close={() => setModal(null)} notify={notify} />
        ))}
      {modal === 'history' && (
        <Dialog
          title="История изменений"
          subtitle="Последние 100 операций на доске"
          close={() => setModal(null)}
        >
          {modalError && <p className="inline-error">{modalError}</p>}
          {!history.length && (
            <p className="muted">
              {local ? 'Действия можно отменять в панели инструментов.' : 'Изменений пока нет'}
            </p>
          )}
          {history.map((h) => (
            <article className="history-row" key={h.revision}>
              <span>
                <strong>{h.actor}</strong> ·{' '}
                {h.value ? (h.previous ? 'Изменение' : 'Добавление') : 'Удаление'}
                <small>
                  {new Date(h.created_at).toLocaleString('ru-RU')} · #{h.revision}
                </small>
              </span>
              {canEdit && (
                <button
                  className="button secondary small"
                  onClick={() => {
                    sync.edit([[h.object_id, h.previous]]);
                    notify('Версия восстановлена');
                    setModal(null);
                  }}
                >
                  Восстановить
                </button>
              )}
            </article>
          ))}
        </Dialog>
      )}
      {modal === 'conflict' && (
        <Dialog title="Конфликты синхронизации" close={() => setModal(null)}>
          {state.conflicts.map((c, i) => (
            <article className="history-row" key={c.operation.id}>
              <span>
                <strong>{c.operation.value?.text || c.operation.value?.kind || 'Удаление'}</strong>
                <small>{c.reason}</small>
              </span>
              <button className="button secondary small" onClick={() => sync.resolve(i, false)}>
                Оставить серверное
              </button>
              <button
                className="button primary small"
                disabled={!canEdit}
                onClick={() => sync.resolve(i, true)}
              >
                Применить моё
              </button>
            </article>
          ))}
        </Dialog>
      )}
      {modal === 'page' && (
        <Dialog title="Новая страница" close={() => setModal(null)}>
          <Form
            label="Добавить"
            cancel={() => setModal(null)}
            action={(d) => {
              const key = crypto.randomUUID();
              sync.edit([
                [
                  key,
                  {
                    kind: 'page',
                    page: key,
                    x: 0,
                    y: 0,
                    w: 0,
                    h: 0,
                    order: Date.now(),
                    text: field(d, 'name'),
                    data: { background: bg, paper },
                  },
                ],
              ]);
              setPage(key);
              setView({ x: 0, y: 0, zoom: 1 });
              setSelected(new Set());
              setModal(null);
            }}
          >
            <label>
              Название
              <input required name="name" defaultValue={'Страница ' + (pages.length + 1)} />
            </label>
          </Form>
        </Dialog>
      )}
      {modal === 'paper' && (
        <PaperDialog
          value={paper ?? defaultPaper(bg, dark)}
          folder={canManage ? folder?.name : undefined}
          at={[center().x, center().y]}
          close={() => setModal(null)}
          save={async (next, all, defaults) => {
            if (defaults && folder) await api('/folders/' + folder.id + '/paper', 'PUT', next);
            await saveSheet(next, all);
            setModal(null);
          }}
        />
      )}
      {modal === 'template' && (
        <Dialog title="Сохранить как шаблон" close={() => setModal(null)}>
          <Form
            label="Создать шаблон"
            cancel={() => setModal(null)}
            action={async (d) => {
              await api('/boards/' + id + '/template', 'POST', { name: field(d, 'name') });
              workspaceRefresh();
              setModal(null);
              notify('Шаблон доступен при создании занятия в папке ученика');
            }}
          >
            <label>
              Название шаблона
              <input autoFocus required name="name" maxLength={96} defaultValue={b.name} />
            </label>
          </Form>
        </Dialog>
      )}
      {modal === 'rename' && (
        <Dialog title="Переименовать доску" close={() => setModal(null)}>
          <Form
            cancel={() => setModal(null)}
            action={async (d) => {
              if (draft) await sync.renameLocal(field(d, 'name'));
              else {
                await api('/boards/' + id, 'PATCH', { name: field(d, 'name') });
                await sync.refresh();
              }
              workspaceRefresh();
              setModal(null);
              notify('Название сохранено');
            }}
          >
            <label>
              Название
              <input
                name="name"
                maxLength={96}
                defaultValue={b.name}
                onFocus={(e) => e.currentTarget.select()}
                autoFocus
                required
              />
            </label>
          </Form>
        </Dialog>
      )}
      {modal === 'export' && (
        <Dialog
          title="Экспорт доски"
          subtitle={pageObject.value?.text}
          close={() => {
            if (!exporting) setModal(null);
          }}
        >
          <div className="export-options">
            <button
              className="button secondary"
              disabled={exporting}
              onClick={() => void handleExport('png', false)}
            >
              <Download size={17} /> Страница в PNG
            </button>
            <button
              className="button primary"
              disabled={exporting}
              onClick={() => void handleExport('pdf', true)}
            >
              <Download size={17} /> Все страницы в PDF
            </button>
          </div>
          {exporting && <p role="status">Подготавливаем файлы…</p>}
          {modalError && <p className="inline-error">{modalError}</p>}
        </Dialog>
      )}
      {modal === 'shortcuts' && (
        <Dialog title="Горячие клавиши" close={() => setModal(null)}>
          <div className="shortcut-list">
            {Object.values(tools)
              .filter((t) => t.key)
              .map((t) => (
                <div key={t.label}>
                  <span>{t.label}</span>
                  <kbd>{t.key}</kbd>
                </div>
              ))}
            <div>
              Добавить или изменить ссылку <kbd>Ctrl / ⌘ + K</kbd>
            </div>
            <div>
              Перемещение <kbd>Пробел</kbd>
            </div>
            <div>
              Отменить <kbd>Ctrl / ⌘ + Z</kbd>
            </div>
            <div>
              Группировать <kbd>Ctrl / ⌘ + G</kbd>
            </div>
            <div>
              Показать всё <kbd>0</kbd>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
