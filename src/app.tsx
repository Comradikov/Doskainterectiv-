import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Archive,
  ArrowDownToLine,
  Bell,
  BookOpen,
  Box,
  Calculator,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Folder,
  Layers3,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Sun,
  Triangle,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api, message, stored } from './api';
import { AdminPage, roles } from './admin';
import { FolderPage, FolderDirectory, FolderForm } from './student-folders';
import { TrashConfirm, TrashPage, type TrashTarget } from './trash';
import { StudentCabinet } from './student-cabinet';
import { BoardLibrary } from './board-library';
import { DraftBoard } from './draft-board';
import { BoardWorkspace } from './board-ui';
import { Dialog, Form, field } from './dialog';
import { Assignments, MaterialList } from './material-ui';
import { ShareDialog } from './share-ui';
import {
  clearPrivate,
  readIdentity,
  writeIdentity,
  draftKey,
  readBoardState,
  newDraft,
  finishDraft,
  setDraftTrash,
  invalidateTrashedCache,
} from './storage';
import { clearMedia } from './media';
import { clearDrawMedia } from './draw';
import type { BoardInfo, Course, Lesson, User, Workspace } from './types';
import {
  examplePath,
  isSubject,
  subjectPath,
  subjects,
  type Discipline,
  type MathKind,
  type Subject,
} from './subjects';

const subjectIcons = { algebra: ChartNoAxesCombined, geometry: Triangle };
const mathIcons = {
  calculator: Calculator,
  formula: Calculator,
  plot: ChartNoAxesCombined,
  geometry: Triangle,
  solid: Box,
};
const EMPTY: Workspace = { courses: [], lessons: [], boards: [] };
type AuthMode = 'login' | 'register' | 'forgot' | 'reset';
type Identity = User | { guest?: boolean };
type Notice = { id: string; title: string; body: string; read_at: string | null; created_at: string };
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const mark = (
  <div className="brand-icon">
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="4.5" width="16" height="13" rx="2.4" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="m8 13 2.9-2.9 2.1 2.1L16 9M9 20h6"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);
const scopeName = { boards: 'доску', courses: 'курс', lessons: 'урок', folders: 'папку ученика' };
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join('');
function Avatar({ user, size = '' }: { user: User; size?: string }) {
  return (
    <span className={'avatar ' + size}>
      {user.avatar ? <img src={user.avatar} alt="" /> : initials(user.name)}
    </span>
  );
}
export function App() {
  const [path, setPath] = useState(location.pathname),
    [profile, setProfile] = useState<User | undefined>(),
    [guest, setGuest] = useState(false),
    [identityReady, setIdentityReady] = useState(false),
    [workspace, setWorkspace] = useState<Workspace>(EMPTY),
    [workspaceError, setWorkspaceError] = useState('');
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [auth, setAuth] = useState<AuthMode | null>(null),
    [modal, setModal] = useState<'search' | 'settings' | 'notifications' | 'install' | 'help' | null>(
      null,
    ),
    [create, setCreate] = useState<'course' | 'lesson' | null>(null),
    [createCourse, setCreateCourse] = useState(''),
    [discipline, setDiscipline] = useState<Discipline>('other');
  const [dark, setDark] = useState(() => localStorage.getItem('doska-theme') === 'dark'),
    [side, setSide] = useState(
      () => innerWidth > 960 && !/^\/(boards|demo|drafts)(\/|$)/.test(location.pathname),
    ),
    [toast, setToast] = useState(''),
    [profileMenu, setProfileMenu] = useState(false),
    [search, setSearch] = useState(''),
    [install, setInstall] = useState<InstallEvent | null>(null),
    [update, setUpdate] = useState(false);
  const [folderForm, setFolderForm] = useState(false);
  const [trashTarget, askTrash] = useState<TrashTarget | null>(null),
    [trashVersion, bumpTrash] = useState(0);
  const pendingFolder = useRef(false);
  const startFolder = () => {
    if (profile) setFolderForm(true);
    else {
      pendingFolder.current = true;
      setAuth('login');
    }
  };
  const pendingDraft = useRef('');
  const [creatingBoard, setCreatingBoard] = useState(false);
  const ns = profile?.id;
  const studentPath = ['/student', '/student/materials', '/student/assignments'].includes(path);
  const studentHome = profile?.role === 'student' && (studentPath || path === '/');
  const reloadAfterUpdate = useRef(false);
  const finishLogout = async () => {
    await api('/auth/logout', 'POST', {});
    localStorage.removeItem('doska-pending-logout');
  };
  const navigate = (next: string) => {
    if (next === path) return;
    history.pushState({}, '', next);
    setPath(next);
    askTrash(null);
    setProfileMenu(false);
    setModal(null);
    setSide(innerWidth > 960 && !/^\/(boards|demo|drafts)(\/|$)/.test(next));
  };
  const notify = (s: string) => setToast(s);
  useEffect(() => {
    const pop = () => {
      setPath(location.pathname);
      askTrash(null);
      setSide(innerWidth > 960 && !/^\/(boards|demo|drafts)(\/|$)/.test(location.pathname));
      setModal(null);
      setAuth(null);
    };
    const installEvent = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallEvent);
    };
    const updateEvent = () => setUpdate(true);
    addEventListener('popstate', pop);
    addEventListener('beforeinstallprompt', installEvent);
    addEventListener('doska-update', updateEvent);
    let controlled = !!navigator.serviceWorker?.controller;
    const change = () => {
      if (controlled) {
        if (reloadAfterUpdate.current) location.reload();
        else setUpdate(true);
      } else controlled = true;
    };
    navigator.serviceWorker?.addEventListener('controllerchange', change);
    const signedOut = (e: StorageEvent) => {
      if (e.key === 'doska-signed-out') location.reload();
    };
    addEventListener('storage', signedOut);
    return () => {
      removeEventListener('popstate', pop);
      removeEventListener('beforeinstallprompt', installEvent);
      removeEventListener('doska-update', updateEvent);
      removeEventListener('storage', signedOut);
      navigator.serviceWorker?.removeEventListener('controllerchange', change);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('doska-theme', dark ? 'dark' : 'light');
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute('content', dark ? '#202537' : '#f7f8fc');
  }, [dark]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3900);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    let stop = false;
    void (async () => {
      try {
        if (localStorage.getItem('doska-pending-logout')) {
          await finishLogout().catch(() => {});
          return;
        }
        const me = await api<Identity>('/auth/me');
        if (stop) return;
        const existing = await readIdentity().catch(() => undefined);
        if ('id' in me) {
          if (existing && existing.id !== me.id) {
            await clearPrivate();
            clearMedia();
            clearDrawMedia();
          }
          setProfile(me);
          await writeIdentity(me).catch(() => {});
        } else {
          if (existing) {
            await clearPrivate();
            clearMedia();
            clearDrawMedia();
          }
          setGuest(!!me.guest);
        }
      } catch (e) {
        const existing = await readIdentity().catch(() => undefined);
        if (existing && !stop) setProfile(existing);
      } finally {
        if (!stop) setIdentityReady(true);
      }
    })();
    return () => {
      stop = true;
    };
  }, []);
  useEffect(() => {
    const revalidate = () => {
      if (localStorage.getItem('doska-pending-logout')) {
        void finishLogout().catch(() => {});
        return;
      }
      void api<Identity>('/auth/me')
        .then(async (me) => {
          if (profile && (!('id' in me) || me.id !== profile.id)) {
            await clearPrivate();
            clearMedia();
            clearDrawMedia();
            location.reload();
          }
        })
        .catch(() => {});
    };
    addEventListener('online', revalidate);
    return () => removeEventListener('online', revalidate);
  }, [profile]);
  const workspaceRequest = useRef<AbortController | null>(null);
  const refresh = () => {
    workspaceRequest.current?.abort();
    if (!profile && !guest) {
      setWorkspace(EMPTY);
      setWorkspaceError('');
      setWorkspaceLoading(false);
      return;
    }
    setWorkspaceLoading(true);
    const request = new AbortController();
    workspaceRequest.current = request;
    void stored<Workspace>('/workspace', ns, request.signal)
      .then((v) => {
        if (request.signal.aborted) return;
        setWorkspace(v);
        setWorkspaceError('');
      })
      .catch((e) => {
        if (!request.signal.aborted) {
          setWorkspace(EMPTY);
          setWorkspaceError(message(e));
        }
      })
      .finally(() => {
        if (!request.signal.aborted) setWorkspaceLoading(false);
      });
  };
  useEffect(() => {
    refresh();
    return () => workspaceRequest.current?.abort();
  }, [ns, guest, path === '/', path.startsWith('/student')]);
  useEffect(() => {
    const f = () => refresh();
    addEventListener('online', f);
    addEventListener('focus', f);
    const timer = studentHome
      ? window.setInterval(() => {
          if (document.visibilityState === 'visible' && navigator.onLine) refresh();
        }, 30000)
      : undefined;
    return () => {
      clearInterval(timer);
      removeEventListener('online', f);
      removeEventListener('focus', f);
    };
  }, [ns, guest, studentHome]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        !/^\/(boards|demo|drafts)(\/|$)/.test(location.pathname) &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault();
        setSearch('');
        setModal('search');
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const makeBoard = async () => {
    setCreatingBoard(true);
    try {
      const board = await api<BoardInfo>('/boards', 'POST', {});
      navigate('/boards/' + board.id);
      if (profile) refresh();
    } catch (e) {
      notify(message(e));
    } finally {
      setCreatingBoard(false);
    }
  };
  const startBoard = () => {
    if (!profile) {
      void newDraft()
        .then((id) => navigate('/drafts/' + id))
        .catch((e) => notify(message(e)));
    } else if (!creatingBoard) void makeBoard();
  };
  const publishDeviceBoard = async (id: string) => {
    const local = (await readBoardState(draftKey(id))).board;
    if (!local) throw Error('Черновик недоступен на устройстве');
    const objects = local.objects.filter((o) => o.value).sort((a, b) => a.id.localeCompare(b.id));
    const cloud = await api<BoardInfo>('/drafts/' + id + '/import', 'POST', {
      name: local.name,
      objects,
    });
    await finishDraft(id, local.revision);
    refresh();
    navigate('/boards/' + cloud.id);
    notify('Доска сохранена в облаке');
  };
  const authSuccess = async (u: User) => {
    localStorage.removeItem('doska-pending-logout');
    if (profile && profile.id !== u.id) {
      await clearPrivate();
      clearMedia();
      clearDrawMedia();
    }
    workspaceRequest.current?.abort();
    setWorkspace(EMPTY);
    setWorkspaceError('');
    setWorkspaceLoading(true);
    await writeIdentity(u).catch(() => {});
    setProfile(u);
    setGuest(false);
    setAuth(null);
    setIdentityReady(true);
    notify('Вы вошли в аккаунт');
    if (pendingFolder.current) {
      pendingFolder.current = false;
      if (u.role !== 'student') {
        setFolderForm(true);
        return;
      }
    }
    if (pendingDraft.current) {
      const id = pendingDraft.current;
      pendingDraft.current = '';
      if (u.role !== 'student') await publishDeviceBoard(id).catch((e) => notify(message(e)));
      else notify('Для облачной доски нужен аккаунт преподавателя');
      return;
    }
    if (path.startsWith('/demo') || path.startsWith('/reset/')) navigate('/');
  };
  const logout = async () => {
    localStorage.setItem('doska-pending-logout', '1');
    setProfile(undefined);
    setGuest(false);
    workspaceRequest.current?.abort();
    setWorkspace(EMPTY);
    setModal(null);
    setProfileMenu(false);
    navigate('/');
    clearMedia();
    clearDrawMedia();
    try {
      await clearPrivate();
      localStorage.setItem('doska-signed-out', String(Date.now()));
      const local = navigator.serviceWorker
        ?.getRegistration()
        .then((r) => r?.pushManager.getSubscription())
        .catch(() => null);
      void local?.then((sub) => sub?.unsubscribe().catch(() => false));
      await finishLogout().catch(() => {});
      notify('Вы вышли из аккаунта');
    } catch (e) {
      notify(message(e));
    }
  };
  const applyUpdate = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg?.waiting) {
      reloadAfterUpdate.current = true;
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    } else location.reload();
  };
  const selectCreate = (kind: 'course' | 'lesson', course?: string, subject?: Subject) => {
    if (!profile) {
      setAuth('login');
      return;
    }
    const owned = workspace.courses.filter((c) => c.managed && (!subject || c.discipline === subject));
    setDiscipline(subject ?? 'other');
    setCreateCourse(course ?? owned[0]?.id ?? '');
    setCreate(kind === 'lesson' && !course && !owned.length ? 'course' : kind);
    setProfileMenu(false);
  };
  const subjectPart = path.match(/^\/subjects\/([^/]+)$/)?.[1];
  const subject = isSubject(subjectPart) ? subjectPart : undefined;
  const example = path.match(
    /^\/demo(?:\/(algebra|geometry)(?:\/(plot|formula|geometry|solid|calculator))?)?$/,
  );
  const exampleSubject = isSubject(example?.[1]) ? example[1] : 'algebra';
  const boardPath = path.match(
    /^\/boards\/([a-f0-9-]{36})(?:\/(plot|formula|geometry|solid|calculator))?$/,
  );
  const draftID = path.match(/^\/drafts\/([a-f0-9-]{36})$/)?.[1];
  const BoardComponent = draftID ? DraftBoard : BoardWorkspace;
  const boardRoute = draftID ?? (example ? 'demo' : boardPath?.[1]);
  const initialTool = (example?.[2] ?? boardPath?.[2]) as MathKind | undefined;
  const folderID = path.match(/^\/folders\/([a-f0-9-]{36})$/)?.[1];
  const resource = path.match(/^\/(lessons|courses)\/([^/]+)$/);
  const visibility =
    path === '/archive'
      ? 'archive'
      : path === '/courses'
        ? 'courses'
        : path === '/lessons'
          ? 'lessons'
          : 'home';
  const verifyToken = path.match(/^\/verify\/([^/]+)$/)?.[1];
  const resetToken = path.match(/^\/reset\/([^/]+)$/)?.[1];
  const shareToken = path.match(/^\/share\/([^/]+)$/)?.[1];
  const route = studentHome ? '/student' : boardRoute === 'demo' ? examplePath(exampleSubject) : path;
  const navButton = (label: string, url: string, icon: ReactNode) => (
    <button
      className={'side-link ' + (route === url ? 'active' : '')}
      aria-current={route === url ? 'page' : undefined}
      key={url}
      onClick={() => navigate(url)}
    >
      {icon}
      <span>{label}</span>
      {route === url && <span className="active-pip" />}
    </button>
  );
  return (
    <div className={'app-shell ' + (side ? 'sidebar-visible' : '')}>
      {side && <div className="mobile-backdrop" onClick={() => setSide(false)} />}
      {side && (
        <aside className="sidebar">
          <div className="sidebar-brand">
            <button className="brand" onClick={() => navigate('/')} title="Рабочее пространство">
              {mark}
              <span>
                Доска<span className="brand-period">.</span>
              </span>
            </button>
            <button
              className="icon-button collapse-side"
              title="Свернуть меню"
              aria-label="Свернуть меню"
              onClick={() => setSide(false)}
            >
              <PanelLeftClose size={17} />
            </button>
          </div>
          <nav className="sidebar-nav">
            {profile?.role === 'student' || studentPath ? (
              navButton('Мой кабинет', '/student', <BookOpen size={18} />)
            ) : (
              <>
                {navButton('Доски', '/', <Layers3 size={18} />)}
                {navButton('Папки учеников', '/folders', <Folder size={18} />)}
                {navButton('Курсы', '/courses', <LayoutGrid size={18} />)}
                {navButton('Уроки', '/lessons', <BookOpen size={18} />)}
                {navButton('Архив', '/archive', <Archive size={18} />)}
                {navButton('Корзина', '/trash', <Trash2 size={18} />)}
                <div className="nav-caption second-caption">ПРЕДМЕТЫ</div>
                {(Object.keys(subjects) as Subject[]).map((key) => {
                  const Icon = subjectIcons[key];
                  return navButton(subjects[key].title, subjectPath(key), <Icon size={18} />);
                })}
              </>
            )}
            {profile?.role === 'admin' && (
              <div className="admin-nav">
                {navButton('Администрирование', '/admin', <Users size={18} />)}
              </div>
            )}
          </nav>
          <div className="side-footer">
            <button className="side-link" onClick={() => setModal('help')}>
              <CircleHelp size={18} />
              <span>Помощь</span>
            </button>
            <button className="side-link" onClick={() => setModal('settings')}>
              <Settings size={18} />
              <span>Настройки</span>
            </button>
          </div>
        </aside>
      )}
      <div className="main-shell">
        {!boardRoute && (
          <header className="topbar">
            <div className="topbar-left">
              {!side && (
                <button
                  className="icon-button outlined"
                  title="Открыть меню"
                  aria-label="Открыть меню"
                  onClick={() => setSide(true)}
                >
                  <Menu size={20} />
                </button>
              )}
              <div className="top-crumb">
                <span className="top-crumb-icon">
                  <Layers3 size={16} />
                </span>
                <button onClick={() => navigate('/')}>Пространство</button>
                <ChevronRight size={14} />
                <span>
                  {studentHome || studentPath
                    ? 'Кабинет ученика'
                    : boardRoute
                      ? 'Интерактивная доска'
                      : folderID || path === '/folders'
                        ? 'Папки учеников'
                        : subject
                          ? subjects[subject].title
                          : resource
                            ? resource[1] === 'lessons'
                              ? 'Урок'
                              : 'Курс'
                            : visibility === 'archive'
                              ? 'Архив'
                              : visibility === 'courses'
                                ? 'Курсы'
                                : visibility === 'lessons'
                                  ? 'Уроки'
                                  : path === '/admin'
                                    ? 'Администрирование'
                                    : 'Доски'}
                </span>
              </div>
            </div>
            <div className="topbar-actions">
              <button
                className="search-trigger"
                aria-label="Поиск"
                onClick={() => {
                  setSearch('');
                  setModal('search');
                }}
              >
                <Search size={17} />
                <span>Поиск</span>
                <kbd>Ctrl K</kbd>
              </button>
              <button
                className="icon-button theme-toggle"
                aria-label={dark ? 'Светлая тема' : 'Тёмная тема'}
                title={dark ? 'Светлая тема' : 'Тёмная тема'}
                onClick={() => setDark(!dark)}
              >
                {dark ? <Sun size={19} /> : <Moon size={18} />}
              </button>
              {profile ? (
                <>
                  <button
                    className="icon-button notice-button"
                    title="Уведомления"
                    aria-label="Уведомления"
                    onClick={() => setModal('notifications')}
                  >
                    <Bell size={19} />
                  </button>
                  <div className="profile-place">
                    <button
                      className="profile-button"
                      aria-label="Профиль"
                      onClick={() => setProfileMenu(!profileMenu)}
                    >
                      <Avatar user={profile} />
                      <ChevronDown size={13} />
                    </button>
                    {profileMenu && (
                      <div className="popover profile-menu">
                        <div className="profile-menu-title">
                          <strong>{profile.name}</strong>
                          <small>{profile.email}</small>
                        </div>
                        <button
                          onClick={() => {
                            setProfileMenu(false);
                            setModal('settings');
                          }}
                        >
                          <Settings size={16} /> Профиль и сессии
                        </button>
                        {profile.role === 'admin' && (
                          <button
                            onClick={() => {
                              setProfileMenu(false);
                              navigate('/admin');
                            }}
                          >
                            <Users size={16} /> Администрирование
                          </button>
                        )}
                        <button onClick={() => void logout()}>
                          <LogOut size={16} /> Выйти
                        </button>
                      </div>
                    )}
                  </div>
                </>
              ) : guest ? (
                <button className="button secondary" onClick={() => void logout()}>
                  <LogOut size={16} /> <span>Выйти</span>
                </button>
              ) : (
                <button className="button secondary auth-trigger" onClick={() => setAuth('login')}>
                  <LogIn size={16} />
                  <span>Войти</span>
                </button>
              )}
            </div>
          </header>
        )}
        {update && (
          <div className="update-banner">
            <span>Доступна новая версия приложения.</span>
            <button
              className="button secondary small"
              onClick={() => void applyUpdate().catch((e) => notify(message(e)))}
            >
              Обновить
            </button>
            <button className="icon-button" aria-label="Скрыть" onClick={() => setUpdate(false)}>
              <X size={16} />
            </button>
          </div>
        )}
        {!identityReady && !example ? (
          <div className="workspace-loading">
            <h2>Открываем пространство…</h2>
          </div>
        ) : verifyToken ? (
          <VerifyPage
            token={verifyToken}
            done={async () => {
              const me = await api<Identity>('/auth/me');
              if ('id' in me) {
                setProfile(me);
                await writeIdentity(me).catch(() => {});
              }
            }}
            go={() => navigate('/')}
          />
        ) : shareToken ? (
          <SharePage
            token={shareToken}
            profile={profile}
            auth={() => setAuth('login')}
            navigate={navigate}
            grant={() => {
              if (!profile) setGuest(true);
              else refresh();
            }}
          />
        ) : boardRoute ? (
          <BoardComponent
            askTrash={askTrash}
            publishDraft={() => {
              if (!draftID) return;
              if (!profile) {
                pendingDraft.current = draftID;
                setAuth('login');
              } else void publishDeviceBoard(draftID).catch((e) => notify(message(e)));
            }}
            key={path + (ns ?? '')}
            id={boardRoute}
            folder={(workspace.folders ?? []).find(
              (f) => f.id === workspace.boards.find((b) => b.id === boardRoute)?.folder_id,
            )}
            toggleNavigation={() => setSide(!side)}
            navigationOpen={side}
            exampleSubject={exampleSubject}
            initialTool={initialTool}
            ns={ns}
            user={profile}
            dark={dark}
            notify={notify}
            navigate={navigate}
            workspaceRefresh={refresh}
          />
        ) : folderID ? (
          <FolderPage
            askTrash={askTrash}
            trashVersion={trashVersion}
            key={folderID + (ns ?? '')}
            id={folderID}
            ns={ns}
            user={profile}
            workspace={workspace}
            navigate={navigate}
            refresh={refresh}
            notify={notify}
          />
        ) : studentHome && profile ? (
          <StudentCabinet
            workspace={workspace}
            user={profile}
            path={path}
            navigate={navigate}
            refresh={refresh}
            loading={workspaceLoading}
            error={workspaceError}
            notify={notify}
          />
        ) : studentPath ? (
          <main className="dashboard library">
            <div className="library-inner">
              <header className="library-heading">
                <div>
                  <h1>Кабинет ученика</h1>
                  <p>
                    {profile
                      ? 'Чтобы проверить кабинет, откройте эту страницу в приватном окне и войдите как ученик.'
                      : 'Войдите, чтобы открыть свои занятия, материалы и задания.'}
                  </p>
                </div>
              </header>
              {profile ? (
                <button className="button secondary" onClick={() => navigate('/')}>
                  К моим доскам
                </button>
              ) : (
                <div className="folder-actions">
                  <button className="button primary" onClick={() => setAuth('login')}>
                    Войти в кабинет
                  </button>
                  <button className="button secondary" onClick={() => setAuth('register')}>
                    Регистрация ученика
                  </button>
                </div>
              )}
            </div>
          </main>
        ) : path === '/trash' ? (
          <TrashPage key={ns ?? 'device'} signed={!!profile} refresh={refresh} notify={notify} />
        ) : path === '/folders' ? (
          <FolderDirectory
            askTrash={askTrash}
            folders={workspace.folders ?? []}
            error={workspaceError}
            navigate={navigate}
            create={profile?.role === 'student' ? undefined : startFolder}
          />
        ) : subject ? (
          <SubjectPage
            subject={subject}
            data={workspace}
            error={workspaceError}
            navigate={navigate}
            create={(kind) => selectCreate(kind, undefined, subject)}
            canCreate={!profile || profile.role !== 'student'}
          />
        ) : resource ? (
          <ResourcePage
            key={path}
            kind={resource[1] as 'courses' | 'lessons'}
            id={resource[2]}
            ns={ns}
            profile={profile}
            navigate={navigate}
            refresh={refresh}
            createLesson={(c) => selectCreate('lesson', c)}
            notify={notify}
            data={workspace}
          />
        ) : path === '/admin' ? (
          profile?.role === 'admin' ? (
            <AdminPage self={profile} notify={notify} />
          ) : (
            <main className="dashboard library">
              <div className="library-inner">
                <h1>Администрирование</h1>
                <p>Для доступа нужна учётная запись администратора.</p>
                <button
                  className="button secondary"
                  onClick={() => (profile ? navigate('/') : setAuth('login'))}
                >
                  {profile ? 'К доскам' : 'Войти в аккаунт'}
                </button>
              </div>
            </main>
          )
        ) : visibility === 'home' ? (
          <BoardLibrary
            askTrash={askTrash}
            trashVersion={trashVersion}
            admin={profile?.role === 'admin'}
            workspace={workspace}
            signed={!!profile || guest}
            canCreate={profile?.role !== 'student'}
            busy={creatingBoard || !identityReady}
            error={workspaceError}
            create={startBoard}
            newFolder={startFolder}
            navigate={navigate}
          />
        ) : (
          <main className="dashboard">
            <div className="dash-head">
              <h1>
                {visibility === 'courses' ? 'Курсы' : visibility === 'lessons' ? 'Уроки' : 'Архив'}
              </h1>
              {visibility !== 'archive' && (!profile || profile.role !== 'student') && (
                <div className="dash-actions">
                  <button
                    className="button primary"
                    onClick={() => selectCreate(visibility === 'courses' ? 'course' : 'lesson')}
                  >
                    <Plus size={17} />
                    {visibility === 'courses' ? 'Новый курс' : 'Новый урок'}
                  </button>
                </div>
              )}
            </div>
            {workspaceError && <p className="inline-error">{workspaceError}</p>}
            {visibility === 'courses' && (
              <section className="dash-section">
                <h2>Мои курсы</h2>
                {workspace.courses.length ? (
                  <div className="tile-grid">
                    {workspace.courses.map((c) => (
                      <button
                        className="resource-tile"
                        key={c.id}
                        onClick={() => navigate('/courses/' + c.id)}
                      >
                        <span className="tile-icon">
                          <Folder size={21} />
                        </span>
                        <strong>{c.name}</strong>
                        <small>{c.subject || 'Курс'}</small>
                        {c.description && <p>{c.description}</p>}
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="dash-empty">
                    <Folder size={23} />
                    <p>{profile ? 'Курсов пока нет' : 'Войдите, чтобы открыть свои курсы'}</p>
                  </div>
                )}
              </section>
            )}
            {visibility !== 'courses' && (
              <section className="dash-section">
                <h2>{visibility === 'archive' ? 'Архивные уроки' : 'Уроки'}</h2>
                <div className="lesson-list">
                  {workspace.lessons
                    .filter((l) => l.archived === (visibility === 'archive'))
                    .map((l) => (
                      <LessonRow key={l.id} lesson={l} go={() => navigate('/lessons/' + l.id)} />
                    ))}
                </div>
                {!workspace.lessons.some((l) => l.archived === (visibility === 'archive')) && (
                  <div className="dash-empty">
                    <BookOpen size={22} />
                    <p>{visibility === 'archive' ? 'Архивных уроков пока нет' : 'Уроков пока нет'}</p>
                  </div>
                )}
              </section>
            )}
          </main>
        )}
      </div>
      {(auth || resetToken) && (
        <AuthDialog
          mode={auth ?? 'reset'}
          token={resetToken}
          switchMode={setAuth}
          success={authSuccess}
          close={() => {
            pendingFolder.current = false;
            pendingDraft.current = '';
            setAuth(null);
            if (resetToken) navigate('/');
          }}
          notify={notify}
        />
      )}
      {create === 'course' && (
        <Dialog title="Новый курс" close={() => setCreate(null)}>
          <CourseForm
            discipline={discipline}
            label="Создать курс"
            cancel={() => setCreate(null)}
            save={async (data) => {
              const c = await api<Course>('/courses', 'POST', data);
              setCreate(null);
              refresh();
              navigate('/courses/' + c.id);
              notify('Курс создан');
            }}
          />
        </Dialog>
      )}
      {create === 'lesson' && (
        <Dialog title="Новый урок" close={() => setCreate(null)}>
          <LessonForm
            label="Создать урок"
            cancel={() => setCreate(null)}
            save={async (b) => {
              const lesson = await api<Lesson>('/courses/' + b.course + '/lessons', 'POST', b);
              setCreate(null);
              refresh();
              navigate('/lessons/' + lesson.id);
              notify('Урок создан');
            }}
            courses={workspace.courses.filter(
              (c) => c.managed && (discipline === 'other' || c.discipline === discipline),
            )}
            course={createCourse}
          />
        </Dialog>
      )}
      {trashTarget && (
        <TrashConfirm
          key={trashTarget.kind + trashTarget.id}
          target={trashTarget}
          close={() => askTrash(null)}
          remove={async () => {
            const t = trashTarget;
            if (t.kind === 'drafts') await setDraftTrash(t.id, false, t.name);
            else {
              if (!navigator.onLine)
                throw Error('Подключитесь к интернету, чтобы переместить объект в облачную корзину.');
              await api('/' + t.kind + '/' + t.id, 'DELETE', { name: t.name });
              if (ns) await invalidateTrashedCache(ns, t.kind, t.id).catch(() => {});
            }
            askTrash(null);
            bumpTrash((v) => v + 1);
            if (t.kind === 'folders' && folderID === t.id) navigate('/folders');
            else if (boardRoute === t.id) {
              const parent = workspace.boards.find((b) => b.id === t.id)?.folder_id;
              navigate(parent ? '/folders/' + parent : '/');
            }
            refresh();
            notify('В корзине: ' + t.name);
          }}
        />
      )}
      {folderForm && (
        <FolderForm
          close={() => setFolderForm(false)}
          done={(f) => {
            setFolderForm(false);
            refresh();
            navigate('/folders/' + f.id);
          }}
        />
      )}
      {modal === 'search' && (
        <Dialog title="Поиск" close={() => setModal(null)}>
          <div className="material-search global-search">
            <Search size={17} />
            <input
              aria-label="Искать уроки и курсы"
              placeholder="Название курса, урока или доски…"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="search-results">
            {[
              ...(workspace.folders ?? []).map((f) => [f.name, 'Папка ученика', '/folders/' + f.id]),
              ...workspace.courses.map((c) => [c.name, 'Курс', '/courses/' + c.id]),
              ...workspace.lessons.map((l) => [l.name, 'Урок', '/lessons/' + l.id]),
              ...workspace.boards.map((b) => [b.name, 'Доска', '/boards/' + b.id]),
              ...(Object.keys(subjects) as Subject[]).flatMap((key) => [
                [subjects[key].title, 'Предмет', subjectPath(key)],
                [subjects[key].example, 'Пример урока', examplePath(key)],
              ]),
            ]
              .filter(([name]) => name.toLowerCase().includes(search.toLowerCase()))
              .map(([name, kind, link]) => (
                <button
                  className="lesson-row"
                  key={link}
                  onClick={() => {
                    setModal(null);
                    navigate(link);
                  }}
                >
                  <Search size={16} />
                  <strong>{name}</strong>
                  <small>{kind}</small>
                </button>
              ))}
          </div>
        </Dialog>
      )}
      {modal === 'settings' && (
        <SettingsDialog
          user={profile}
          dark={dark}
          setDark={setDark}
          installed={matchMedia('(display-mode: standalone)').matches}
          install={() => setModal('install')}
          close={() => setModal(null)}
          update={(u) => {
            setProfile(u);
            void writeIdentity(u);
            notify('Профиль сохранён');
          }}
          logout={logout}
          notify={notify}
        />
      )}
      {modal === 'install' && (
        <Dialog title="Установить Доску" close={() => setModal(null)}>
          {!window.isSecureContext ? (
            <p>Для установки и запуска без сети откройте Доску по HTTPS.</p>
          ) : install ? (
            <button
              className="button primary"
              onClick={() =>
                void install
                  .prompt()
                  .then(() => install.userChoice)
                  .then(() => {
                    setInstall(null);
                    setModal(null);
                  })
              }
            >
              <ArrowDownToLine size={16} /> Установить приложение
            </button>
          ) : (
            <div className="help-content">
              <p>
                <strong>iPhone или iPad.</strong> В Safari нажмите «Поделиться» и выберите «На экран
                Домой».
              </p>
              <p>
                <strong>Android и компьютер.</strong> В поддерживаемом браузере откройте меню и выберите
                установку приложения.
              </p>
            </div>
          )}
        </Dialog>
      )}
      {modal === 'help' && (
        <Dialog title="Работа с Доской" close={() => setModal(null)}>
          <div className="help-content">
            <p>
              Нажмите «Создать доску» на главной и пишите пером. Вставьте ссылку через Ctrl+V или меню
              «Добавить». Для редактирования графика или формулы дважды нажмите на блок.
            </p>
            <p>
              Используйте «Поделиться», чтобы выдать доступ на просмотр или редактирование. В редакторе
              состояние синхронизации отображается рядом с названием.
            </p>
            <p>
              Для автономной работы заранее войдите в аккаунт и откройте урок, доску и нужные файлы на
              этом устройстве.
            </p>
            <button
              className="button secondary"
              onClick={() => {
                setModal(null);
                navigate('/demo');
              }}
            >
              <BookOpen size={16} /> Открыть пример
            </button>
          </div>
        </Dialog>
      )}
      {modal === 'notifications' && profile && (
        <Notifications close={() => setModal(null)} notify={notify} />
      )}
      {toast && (
        <div className="toast" role="status">
          <span>
            <Check size={15} />
          </span>
          {toast}
          <button className="icon-button" aria-label="Закрыть уведомление" onClick={() => setToast('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
function AuthDialog({
  mode,
  token,
  switchMode,
  success,
  close,
  notify,
}: {
  mode: AuthMode;
  token?: string;
  switchMode: (mode: AuthMode) => void;
  success: (u: User) => Promise<void>;
  close: () => void;
  notify: (s: string) => void;
}) {
  const [sent, setSent] = useState(false);
  const titles = {
    login: 'Вход в Доску',
    register: 'Регистрация ученика',
    forgot: 'Восстановить пароль',
    reset: 'Новый пароль',
  };
  return (
    <Dialog
      title={titles[mode]}
      subtitle={mode === 'register' ? 'Для входа достаточно почты и пароля.' : undefined}
      close={close}
    >
      {sent && mode === 'forgot' ? (
        <div className="help-content">
          <p>Если аккаунт с таким адресом существует, мы отправили ссылку на почту.</p>
          <button
            className="button secondary"
            onClick={() => {
              setSent(false);
              switchMode('login');
            }}
          >
            Ко входу
          </button>
        </div>
      ) : (
        <Form
          key={mode}
          label={
            mode === 'register'
              ? 'Зарегистрироваться'
              : mode === 'forgot'
                ? 'Отправить ссылку'
                : mode === 'reset'
                  ? 'Сохранить пароль'
                  : 'Войти'
          }
          action={async (d) => {
            const b = {
              email: field(d, 'email'),
              password: field(d, 'password'),
              token,
            };
            if (mode === 'forgot') {
              await api('/auth/forgot', 'POST', b);
              setSent(true);
            } else if (mode === 'reset') {
              await api('/auth/reset', 'POST', b);
              notify('Пароль обновлён');
              switchMode('login');
            } else await success(await api<User>('/auth/' + mode, 'POST', b));
          }}
        >
          {mode !== 'reset' && (
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required maxLength={254} />
            </label>
          )}
          {mode !== 'forgot' && (
            <label>
              Пароль
              <input
                name="password"
                type="password"
                required
                minLength={mode === 'login' ? undefined : 10}
                maxLength={72}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
              {mode !== 'login' && <small>Не менее 10 символов</small>}
            </label>
          )}
        </Form>
      )}
      <div className="auth-links">
        {mode === 'login' && (
          <>
            <button onClick={() => switchMode('register')}>Создать аккаунт</button>
            <button onClick={() => switchMode('forgot')}>Забыли пароль?</button>
          </>
        )}
        {mode === 'register' && (
          <button onClick={() => switchMode('login')}>Уже есть аккаунт? Войти</button>
        )}
        {mode === 'forgot' && !sent && <button onClick={() => switchMode('login')}>Ко входу</button>}
      </div>
    </Dialog>
  );
}
function SharePage({
  token,
  profile,
  auth,
  navigate,
  grant,
}: {
  token: string;
  profile?: User;
  auth: () => void;
  navigate: (p: string) => void;
  grant: () => void;
}) {
  const [info, setInfo] = useState<{
      name: string;
      kind: keyof typeof scopeName;
      protected: boolean;
      audience: string;
      permission: string;
    } | null>(null),
    [error, setError] = useState(''),
    [verificationSent, setVerificationSent] = useState(false);
  useEffect(() => {
    void api<typeof info>('/share/' + token)
      .then(setInfo)
      .catch((e) => setError(message(e)));
  }, [token]);
  return (
    <main className="share-page">
      <div className="share-card">
        <div className="tile-icon">
          <BookOpen size={24} />
        </div>
        <h1>{info?.name ?? 'Доступ по ссылке'}</h1>
        {error ? (
          <p className="inline-error">{error}</p>
        ) : !info ? (
          <p className="muted">Проверяем приглашение…</p>
        ) : (
          <>
            <p>
              Вас пригласили открыть {scopeName[info.kind]}.{' '}
              {info.permission === 'edit'
                ? 'Доступно совместное редактирование доски.'
                : 'Доступен просмотр.'}
            </p>
            {info.audience === 'guest' && !profile && (
              <button className="button secondary" onClick={auth}>
                Войти и сохранить в кабинете
              </button>
            )}
            {info.audience !== 'guest' && !profile ? (
              <button className="button primary" onClick={auth}>
                Войти для доступа
              </button>
            ) : info.audience === 'invited' && profile && !profile.email_verified ? (
              verificationSent ? (
                <p role="status">Письмо отправлено. Подтвердите email и снова откройте приглашение.</p>
              ) : (
                <Form
                  label="Отправить письмо"
                  action={async () => {
                    await api('/auth/verify/request', 'POST', {});
                    setVerificationSent(true);
                  }}
                >
                  <p>Подтвердите email аккаунта, чтобы открыть приглашение.</p>
                </Form>
              )
            ) : (
              <Form
                label="Открыть"
                action={async (d) => {
                  const r = await api<{ path: string }>('/share/' + token, 'POST', {
                    password: field(d, 'password'),
                  });
                  grant();
                  navigate(r.path);
                }}
              >
                {info.protected && (
                  <label>
                    Пароль ссылки
                    <input type="password" name="password" required />
                  </label>
                )}
              </Form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
function VerifyPage({ token, done, go }: { token: string; done: () => Promise<void>; go: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <main className="share-page">
      <div className="share-card">
        <div className="tile-icon">
          <Check size={23} />
        </div>
        <h1>Подтверждение email</h1>
        {confirmed ? (
          <>
            <p>Адрес подтверждён. Вернитесь к приглашению, чтобы открыть урок.</p>
            <button className="button primary" onClick={go}>
              В рабочее пространство
            </button>
          </>
        ) : (
          <Form
            label="Подтвердить email"
            action={async () => {
              await api('/auth/verify', 'POST', { token });
              setConfirmed(true);
              await done();
            }}
          >
            <p>Подтвердите адрес, чтобы пользоваться приглашениями по email.</p>
          </Form>
        )}
      </div>
    </main>
  );
}
function LessonRow({ lesson: l, go }: { lesson: Lesson; go: () => void }) {
  return (
    <button className="lesson-row" onClick={go}>
      <span className="tile-icon">
        <BookOpen size={19} />
      </span>
      <div>
        <strong>{l.name}</strong>
        <small>
          {l.course_name}
          {l.lesson_date
            ? ' · ' + new Date(l.lesson_date + 'T12:00:00').toLocaleDateString('ru-RU')
            : ''}
        </small>
      </div>
      <ChevronRight size={17} />
    </button>
  );
}
function SubjectPage({
  subject,
  data,
  error,
  navigate,
  create,
  canCreate,
}: {
  subject: Subject;
  data: Workspace;
  error: string;
  navigate: (url: string) => void;
  create: (kind: 'course' | 'lesson') => void;
  canCreate: boolean;
}) {
  const { title, description, tools, example } = subjects[subject],
    Icon = subjectIcons[subject];
  const courses = data.courses.filter((c) => c.discipline === subject);
  const lessons = data.lessons.filter((l) => l.discipline === subject && !l.archived);
  const [tool, setTool] = useState<MathKind | null>(null);
  const [selection, setSelection] = useState('');
  const lessonsById = new Map(lessons.filter((l) => l.managed).map((l) => [l.id, l]));
  const boards = data.boards.filter((board) => lessonsById.has(board.lesson_id));
  const openTool = (kind: MathKind) => {
    if (!boards.length) {
      navigate(examplePath(subject, kind));
      return;
    }
    setSelection(boards[0].id);
    setTool(kind);
  };
  return (
    <main className="dashboard subject-page">
      <header className="dash-head subject-head">
        <div className="lesson-crumb">
          <button onClick={() => navigate('/')}>Пространство</button>
          <ChevronRight size={14} />
          <span>Предметы</span>
        </div>
        <div className="subject-heading">
          <span className={'subject-icon ' + subject}>
            <Icon size={24} />
          </span>
          <div>
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
        </div>
        <div className="dash-actions">
          {canCreate && (
            <>
              <button className="button primary" onClick={() => create('course')}>
                <Plus size={17} /> Новый курс
              </button>
              {courses.some((c) => c.managed) && (
                <button className="button secondary" onClick={() => create('lesson')}>
                  <Plus size={17} /> Новый урок
                </button>
              )}
            </>
          )}
          <button className="button secondary" onClick={() => navigate(examplePath(subject))}>
            <BookOpen size={17} /> Пример урока
          </button>
        </div>
      </header>
      {error && <p className="inline-error">{error}</p>}
      <section className="dash-section">
        <h2>Инструменты</h2>
        <div className="subject-grid">
          {tools.map((tool) => {
            const ToolIcon = mathIcons[tool.kind];
            return (
              <button
                className={'subject-entry ' + subject}
                key={tool.kind}
                onClick={() => openTool(tool.kind)}
              >
                <span className="subject-icon">
                  <ToolIcon size={21} />
                </span>
                <span>
                  <strong>{tool.title}</strong>
                  <small>{tool.description}</small>
                </span>
                <ChevronRight size={17} />
              </button>
            );
          })}
        </div>
      </section>
      <section className="dash-section">
        <h2>Курсы</h2>
        {courses.length ? (
          <div className="tile-grid">
            {courses.map((c) => (
              <button className="resource-tile" key={c.id} onClick={() => navigate('/courses/' + c.id)}>
                <span className="tile-icon">
                  <Folder size={21} />
                </span>
                <strong>{c.name}</strong>
                <small>{c.subject || title}</small>
                {c.description && <p>{c.description}</p>}
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        ) : (
          <div className="dash-empty">
            <Folder size={20} />
            <p>В этом разделе пока нет курсов</p>
          </div>
        )}
      </section>
      <section className="dash-section">
        <h2>Уроки</h2>
        <div className="lesson-list">
          {lessons.map((l) => (
            <LessonRow key={l.id} lesson={l} go={() => navigate('/lessons/' + l.id)} />
          ))}
          <button className="lesson-row" onClick={() => navigate(examplePath(subject))}>
            <span className="tile-icon">
              <BookOpen size={19} />
            </span>
            <div>
              <strong>{example}</strong>
              <small>Пример урока</small>
            </div>
            <ChevronRight size={17} />
          </button>
        </div>
      </section>
      {tool && (
        <Dialog title="Открыть редактор на доске" close={() => setTool(null)}>
          <Form
            label="Открыть редактор"
            cancel={() => setTool(null)}
            action={() => navigate('/boards/' + selection + '/' + tool)}
          >
            <label>
              Доска урока
              <select value={selection} onChange={(e) => setSelection(e.target.value)}>
                {boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {lessonsById.get(board.lesson_id)?.name} · {board.name}
                  </option>
                ))}
              </select>
            </label>
          </Form>
          <button
            className="button secondary small"
            onClick={() => navigate(examplePath(subject, tool))}
          >
            Попробовать на примере
          </button>
        </Dialog>
      )}
    </main>
  );
}
function CourseForm({
  course,
  discipline = 'other',
  label,
  cancel,
  save,
}: {
  course?: Course;
  discipline?: Discipline;
  label: string;
  cancel: () => void;
  save: (v: { name: string; subject: string; discipline: string; description: string }) => Promise<void>;
}) {
  return (
    <Form
      label={label}
      cancel={cancel}
      action={(d) =>
        save({
          name: field(d, 'name'),
          subject: field(d, 'subject'),
          discipline: field(d, 'discipline'),
          description: field(d, 'description'),
        })
      }
    >
      <label>
        Название курса
        <input
          name="name"
          defaultValue={course?.name}
          required
          maxLength={130}
          placeholder="Например, Алгебра · 8 класс"
        />
      </label>
      <div className="two-fields">
        <label>
          Раздел
          <select name="discipline" defaultValue={course?.discipline ?? discipline}>
            <option value="algebra">Алгебра</option>
            <option value="geometry">Геометрия</option>
            <option value="other">Другой предмет</option>
          </select>
        </label>
        <label>
          Предмет
          <input
            name="subject"
            defaultValue={course?.subject ?? (isSubject(discipline) ? subjects[discipline].title : '')}
            maxLength={130}
            placeholder="Название предмета"
          />
        </label>
      </div>
      <label>
        Описание
        <textarea name="description" defaultValue={course?.description} rows={4} maxLength={5000} />
      </label>
    </Form>
  );
}
function LessonForm({
  lesson,
  courses,
  course,
  label,
  cancel,
  save,
}: {
  lesson?: Lesson;
  courses?: Course[];
  course?: string;
  label: string;
  cancel: () => void;
  save: (v: {
    name: string;
    date: string;
    description: string;
    archived: boolean;
    course: string;
  }) => Promise<void>;
}) {
  return (
    <Form
      label={label}
      cancel={cancel}
      action={(d) =>
        save({
          name: field(d, 'name'),
          date: field(d, 'date'),
          description: field(d, 'description'),
          archived: lesson?.archived ?? false,
          course: field(d, 'course') || course || '',
        })
      }
    >
      {courses && (
        <label>
          Курс
          <select name="course" defaultValue={course} required>
            <option value="">Выберите курс</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Название урока
        <input name="name" defaultValue={lesson?.name} required maxLength={130} />
      </label>
      <label>
        Дата урока
        <input type="date" name="date" defaultValue={lesson?.lesson_date ?? ''} />
      </label>
      <label>
        Описание
        <textarea name="description" defaultValue={lesson?.description} rows={4} maxLength={5000} />
      </label>
    </Form>
  );
}
function ResourcePage({
  kind,
  id,
  ns,
  profile,
  navigate,
  refresh,
  createLesson,
  notify,
  data,
}: {
  kind: 'courses' | 'lessons';
  id: string;
  ns?: string;
  profile?: User;
  navigate: (url: string) => void;
  refresh: () => void;
  createLesson: (id: string) => void;
  notify: (s: string) => void;
  data: Workspace;
}) {
  const [item, setItem] = useState<Course | Lesson | null>(null),
    [error, setError] = useState(''),
    [modal, setModal] = useState<'edit' | 'share' | 'newBoard' | null>(null),
    [tab, setTab] = useState('main');
  const url = '/' + kind + '/' + id;
  const load = () =>
    void stored<Course | Lesson>(url, ns)
      .then((v) => {
        setItem(v);
        setError('');
      })
      .catch((e) => {
        setError(message(e));
        setItem(null);
      });
  useEffect(load, [url, ns]);
  if (!item)
    return (
      <div className="workspace-loading">
        <h2>{error || 'Открываем…'}</h2>
        {error && (
          <button className="button secondary" onClick={() => navigate('/')}>
            В рабочее пространство
          </button>
        )}
      </div>
    );
  const manage = item.permission === 'manage',
    course = kind === 'courses' ? (item as Course) : null,
    lesson = kind === 'lessons' ? (item as Lesson) : null;
  const archive = async () => {
    if (!lesson) return;
    try {
      await api(url, 'PATCH', {
        name: item.name,
        description: item.description,
        date: lesson.lesson_date ?? '',
        archived: !lesson.archived,
      });
      load();
      refresh();
      notify(lesson.archived ? 'Урок возвращён из архива' : 'Урок отправлен в архив');
    } catch (e) {
      notify(message(e));
    }
  };
  return (
    <main className="dashboard resource-page">
      <div className="dash-head">
        <div className="lesson-crumb">
          <button onClick={() => navigate(kind === 'courses' ? '/courses' : '/lessons')}>
            {kind === 'courses' ? 'Курсы' : 'Уроки'}
          </button>
          <ChevronRight size={14} />
          <span>{course?.subject || lesson?.course_name || item.name}</span>
        </div>
        <h1>{item.name}</h1>
        <p>
          {item.description ||
            (lesson?.lesson_date
              ? new Date(lesson.lesson_date + 'T12:00:00').toLocaleDateString('ru-RU')
              : course?.subject || '')}
        </p>
        <div className="dash-actions">
          {manage && (
            <>
              <button
                className="button primary"
                onClick={() => (course ? createLesson(id) : setModal('newBoard'))}
              >
                <Plus size={17} />
                {course ? 'Новый урок' : 'Новая доска'}
              </button>
              <button className="button secondary" onClick={() => setModal('edit')}>
                Настройки
              </button>
              <button className="button secondary" onClick={() => setModal('share')}>
                Поделиться
              </button>
            </>
          )}
          {manage && lesson && (
            <>
              <button
                className="button secondary"
                onClick={() =>
                  void api<{ id: string }>(url + '/duplicate', 'POST', {})
                    .then((v) => {
                      refresh();
                      navigate('/lessons/' + v.id);
                      notify('Копия урока создана');
                    })
                    .catch((e) => notify(message(e)))
                }
              >
                Дублировать
              </button>
              <button className="button secondary" onClick={() => void archive()}>
                <Archive size={16} />
                {lesson.archived ? 'Из архива' : 'В архив'}
              </button>
            </>
          )}
        </div>
      </div>
      <div className="resource-tabs">
        <button className={tab === 'main' ? 'active' : ''} onClick={() => setTab('main')}>
          {course ? 'Уроки' : 'Доски'}
        </button>
        <button className={tab === 'materials' ? 'active' : ''} onClick={() => setTab('materials')}>
          Материалы
        </button>
        {lesson && (
          <button
            className={tab === 'assignments' ? 'active' : ''}
            onClick={() => setTab('assignments')}
          >
            Домашние задания
          </button>
        )}
      </div>
      <section className="dash-section">
        {tab === 'main' && course && (
          <div className="lesson-list">
            {data.lessons
              .filter((l) => l.course_id === id && !l.archived)
              .map((l) => (
                <LessonRow key={l.id} lesson={l} go={() => navigate('/lessons/' + l.id)} />
              ))}
            {!data.lessons.some((l) => l.course_id === id && !l.archived) && (
              <div className="dash-empty">
                <BookOpen size={22} />
                <p>На курсе пока нет уроков</p>
              </div>
            )}
          </div>
        )}
        {tab === 'main' && lesson && (
          <div className="tile-grid">
            {lesson.boards?.map((b) => (
              <button key={b.id} className="resource-tile" onClick={() => navigate('/boards/' + b.id)}>
                <span className="tile-icon">
                  <Layers3 size={22} />
                </span>
                <strong>{b.name}</strong>
                <small>Интерактивная доска</small>
                <ChevronRight size={17} />
              </button>
            ))}
          </div>
        )}
        {tab === 'materials' && (
          <div className="resource-materials">
            <MaterialList
              scope={url}
              destinationLabel={(kind === 'courses' ? 'Курс · ' : 'Урок · ') + item.name}
              materials={item.materials ?? []}
              searchable
              manage={manage}
              refresh={load}
              ns={ns}
              notify={notify}
            />
          </div>
        )}
        {tab === 'assignments' && lesson && (
          <div className="resource-materials">
            <Assignments
              scope={url}
              items={lesson.assignments ?? []}
              manage={manage}
              user={profile}
              refresh={load}
              notify={notify}
            />
          </div>
        )}
      </section>
      {modal === 'edit' && (
        <Dialog title={course ? 'Настройки курса' : 'Настройки урока'} close={() => setModal(null)}>
          {course ? (
            <CourseForm
              course={course}
              label="Сохранить"
              cancel={() => setModal(null)}
              save={async (d) => {
                await api(url, 'PATCH', d);
                setModal(null);
                load();
                refresh();
                notify('Курс обновлён');
              }}
            />
          ) : (
            <LessonForm
              lesson={lesson!}
              label="Сохранить"
              cancel={() => setModal(null)}
              save={async (d) => {
                await api(url, 'PATCH', d);
                setModal(null);
                load();
                refresh();
                notify('Урок обновлён');
              }}
            />
          )}
        </Dialog>
      )}
      {modal === 'share' && <ShareDialog scope={url} close={() => setModal(null)} notify={notify} />}
      {modal === 'newBoard' && (
        <Dialog title="Новая доска" close={() => setModal(null)}>
          <Form
            label="Создать доску"
            cancel={() => setModal(null)}
            action={async (d) => {
              const b = await api<BoardInfo>(url + '/boards', 'POST', { name: field(d, 'name') });
              setModal(null);
              refresh();
              navigate('/boards/' + b.id);
            }}
          >
            <label>
              Название доски
              <input name="name" required maxLength={130} />
            </label>
          </Form>
        </Dialog>
      )}
    </main>
  );
}
function SettingsDialog({
  user,
  dark,
  setDark,
  installed,
  install,
  close,
  update,
  logout,
  notify,
}: {
  user?: User;
  dark: boolean;
  setDark: (b: boolean) => void;
  installed: boolean;
  install: () => void;
  close: () => void;
  update: (u: User) => void;
  logout: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const [tab, setTab] = useState('app'),
    [sessions, setSessions] = useState<
      { id: string; agent: string; created_at: string; current: boolean }[]
    >([]);
  const load = () =>
    void api<typeof sessions>('/auth/sessions')
      .then(setSessions)
      .catch((e) => notify(message(e)));
  useEffect(() => {
    if (tab === 'sessions' && user) load();
  }, [tab, user?.id]);
  return (
    <Dialog title="Настройки" close={close}>
      <div className="resource-tabs">
        <button className={tab === 'app' ? 'active' : ''} onClick={() => setTab('app')}>
          Приложение
        </button>
        {user && (
          <>
            <button className={tab === 'profile' ? 'active' : ''} onClick={() => setTab('profile')}>
              Профиль
            </button>
            <button className={tab === 'sessions' ? 'active' : ''} onClick={() => setTab('sessions')}>
              Сессии
            </button>
          </>
        )}
      </div>
      {tab === 'app' && (
        <div className="settings-options">
          <label className="check">
            <input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} /> Тёмная
            тема
          </label>
          {!installed && (
            <button className="button secondary" onClick={install}>
              <ArrowDownToLine size={17} /> Установить как приложение
            </button>
          )}
        </div>
      )}
      {tab === 'profile' && user && (
        <Form
          action={async (d) => {
            const file = d.get('avatar');
            let avatar = d.has('remove') ? '' : user.avatar;
            if (file instanceof File && file.size) {
              if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8000000)
                throw Error('Выберите PNG, JPEG или WebP размером до 8 МБ');
              const image = await createImageBitmap(file),
                canvas = document.createElement('canvas'),
                side = Math.min(image.width, image.height);
              canvas.width = 160;
              canvas.height = 160;
              canvas
                .getContext('2d')!
                .drawImage(
                  image,
                  (image.width - side) / 2,
                  (image.height - side) / 2,
                  side,
                  side,
                  0,
                  0,
                  160,
                  160,
                );
              image.close();
              avatar = canvas.toDataURL('image/webp', 0.85);
            }
            update(await api<User>('/auth/me', 'PATCH', { name: field(d, 'name'), avatar }));
          }}
        >
          <div className="profile-preview">
            <Avatar user={user} size="large" />
            <div>
              <strong>{user.name}</strong>
              <small>
                {user.email} · {roles[user.role]}
              </small>
              {user.email_verified && <small>Email подтверждён</small>}
            </div>
          </div>
          {!user.email_verified && (
            <button
              className="button secondary small"
              type="button"
              onClick={() =>
                void api('/auth/verify/request', 'POST', {})
                  .then(() => notify('Письмо для подтверждения отправлено'))
                  .catch((e) => notify(message(e)))
              }
            >
              Подтвердить email
            </button>
          )}
          <label>
            Имя
            <input name="name" required defaultValue={user.name} />
          </label>
          <label>
            Аватар
            <input name="avatar" type="file" accept="image/png,image/jpeg,image/webp" />
          </label>
          {user.avatar && (
            <label className="check">
              <input type="checkbox" name="remove" /> Удалить аватар
            </label>
          )}
        </Form>
      )}
      {tab === 'sessions' &&
        sessions.map((s) => (
          <div className="history-row" key={s.id}>
            <span>
              <strong>{s.current ? 'Текущая сессия' : 'Сессия браузера'}</strong>
              <small>
                {new Date(s.created_at).toLocaleString('ru-RU')} · {s.agent}
              </small>
            </span>
            <button
              className="button secondary small"
              onClick={() =>
                s.current
                  ? void logout()
                  : void api('/auth/sessions/' + s.id, 'DELETE')
                      .then(load)
                      .catch((e) => notify(message(e)))
              }
            >
              Завершить
            </button>
          </div>
        ))}
    </Dialog>
  );
}
function Notifications({ close, notify }: { close: () => void; notify: (s: string) => void }) {
  const [notes, setNotes] = useState<Notice[]>([]);
  useEffect(() => {
    void api<Notice[]>('/notifications')
      .then(setNotes)
      .catch((e) => notify(message(e)));
  }, []);
  const push = async () => {
    try {
      if (!('PushManager' in window) || !navigator.serviceWorker)
        throw Error('Этот браузер не поддерживает push-уведомления');
      const { key } = await api<{ key: string }>('/push');
      if (!key) throw Error('Push-уведомления пока не настроены');
      if ((await Notification.requestPermission()) !== 'granted')
        throw Error('Браузер не разрешил уведомления');
      const reg = await navigator.serviceWorker.ready;
      const buffer = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (h) =>
        h.charCodeAt(0),
      );
      const existing = await reg.pushManager.getSubscription(),
        sub =
          existing ??
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: buffer }));
      await api('/push', 'POST', sub.toJSON());
      notify('Push-уведомления включены');
    } catch (e) {
      notify(message(e));
    }
  };
  return (
    <Dialog title="Уведомления" close={close}>
      {notes.length ? (
        notes.map((n) => (
          <div className="history-row" key={n.id}>
            <span>
              <strong>
                {!n.read_at ? '● ' : ''}
                {n.title}
              </strong>
              <small>
                {n.body} · {new Date(n.created_at).toLocaleDateString('ru-RU')}
              </small>
            </span>
          </div>
        ))
      ) : (
        <p className="muted">Новых уведомлений пока нет</p>
      )}
      <footer className="form-footer">
        {notes.some((n) => !n.read_at) && (
          <button
            className="button secondary"
            onClick={() =>
              void api('/notifications/read', 'POST', {})
                .then(() => setNotes(notes.map((n) => ({ ...n, read_at: new Date().toISOString() }))))
                .catch((e) => notify(message(e)))
            }
          >
            Прочитать все
          </button>
        )}
        {window.isSecureContext ? (
          <button className="button primary" onClick={() => void push()}>
            <Bell size={16} /> Включить push
          </button>
        ) : (
          <small>Для push-уведомлений откройте Доску по HTTPS.</small>
        )}
      </footer>
    </Dialog>
  );
}
