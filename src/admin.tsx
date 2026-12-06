import { useEffect, useState } from 'react';
import { LogOut, Search } from 'lucide-react';
import { api, message } from './api';
import { Dialog, Form } from './dialog';
import type { User } from './types';

type Member = Pick<User, 'id' | 'name' | 'email' | 'role'> & { sessions: number };
type Directory = { items: Member[]; total: number; users: number; boards: number; sessions: number };
export const roles = { admin: 'Администратор', teacher: 'Преподаватель', student: 'Ученик' };

export function AdminPage({ self, notify }: { self: User; notify: (s: string) => void }) {
  const [data, setData] = useState<Directory>(),
    [error, setError] = useState('');
  const [query, setQuery] = useState(''),
    [role, setRole] = useState(''),
    [page, setPage] = useState(1);
  const [reload, setReload] = useState(0),
    [busy, setBusy] = useState(''),
    [ending, setEnding] = useState<Member>();
  useEffect(() => {
    const abort = new AbortController();
    setError('');
    const timer = window.setTimeout(() => {
      void api<Directory>(
        '/admin/directory?' + new URLSearchParams({ q: query, role, page: String(page) }),
        'GET',
        undefined,
        abort.signal,
      )
        .then((result) => {
          if (abort.signal.aborted) return;
          if (page > 1 && !result.items.length) setPage(Math.max(1, Math.ceil(result.total / 25)));
          else setData(result);
        })
        .catch((e) => {
          if (!abort.signal.aborted) {
            setData(undefined);
            setError(message(e));
          }
        });
    }, 140);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, role, page, reload]);
  async function changeRole(member: Member, next: string) {
    setBusy(member.id);
    try {
      await api('/admin/users/' + member.id, 'PATCH', { role: next });
      setData(
        (previous) =>
          previous && {
            ...previous,
            items: previous.items.map((m) =>
              m.id === member.id ? { ...m, role: next as User['role'] } : m,
            ),
          },
      );
      setReload((n) => n + 1);
      notify('Роль обновлена');
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <main className="dashboard library admin-page">
      <div className="library-inner">
        <h1>Администрирование</h1>
        {data && (
          <dl className="admin-stats">
            {[
              ['Пользователей', data.users],
              ['Досок', data.boards],
              ['Активных сессий', data.sessions],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <h2>Пользователи</h2>
        <div className="directory-filters">
          <label className="library-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Поиск пользователей"
              placeholder="Имя или email"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <select
            aria-label="Фильтр по роли"
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все роли</option>
            {Object.entries(roles).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {!data && !error && <p role="status">Загружаем пользователей…</p>}
        {data && !data.items.length && <p className="muted">Пользователей с такими параметрами нет.</p>}
        {data?.items.map((member) => (
          <div className="member-row" key={member.id}>
            <div className="member-name">
              <strong>
                {member.name}
                {member.id === self.id ? ' (вы)' : ''}
              </strong>
              <small>{member.email}</small>
            </div>
            <select
              aria-label={'Роль ' + member.email}
              value={member.role}
              disabled={busy !== '' || self.id === member.id}
              onChange={(e) => void changeRole(member, e.target.value)}
            >
              {Object.entries(roles).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <button
              className="icon-button"
              title="Завершить сеансы"
              aria-label={'Завершить сеансы ' + member.email}
              disabled={!member.sessions || member.id === self.id}
              onClick={() => setEnding(member)}
            >
              <LogOut size={16} />
            </button>
          </div>
        ))}
        {data && data.total > 25 && (
          <div className="directory-pages">
            <button
              className="button secondary small"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Назад
            </button>
            <span>
              {page} из {Math.ceil(data.total / 25)}
            </span>
            <button
              className="button secondary small"
              disabled={page * 25 >= data.total}
              onClick={() => setPage(page + 1)}
            >
              Далее
            </button>
          </div>
        )}
        {ending && (
          <Dialog title="Завершить все сеансы?" close={() => setEnding(undefined)}>
            <Form
              label="Завершить сеансы"
              cancel={() => setEnding(undefined)}
              action={async () => {
                await api('/admin/users/' + ending.id + '/sessions', 'DELETE');
                setEnding(undefined);
                setReload((n) => n + 1);
                notify('Сеансы завершены');
              }}
            >
              <p>{ending.email} потребуется снова войти на своих устройствах.</p>
            </Form>
          </Dialog>
        )}
      </div>
    </main>
  );
}
