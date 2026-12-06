import { useEffect, useState } from 'react';
import { Copy, ExternalLink, Plus } from 'lucide-react';
import { api, message } from './api';
import { Dialog, Form, field } from './dialog';
import type { AccessLink } from './types';

const audiences = {
  guest: 'Гостевой доступ',
  authenticated: 'Авторизованные пользователи',
  invited: 'По приглашению',
};
const formatLocal = (v: string | null | undefined) => {
  if (!v) return '';
  const d = new Date(v);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export function ShareDialog({
  scope,
  explanation,
  close,
  notify,
}: {
  scope: string;
  explanation?: string;
  close: () => void;
  notify: (s: string) => void;
}) {
  const [links, setLinks] = useState<AccessLink[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [quickBusy, setQuickBusy] = useState(false),
    [copyFallback, setCopyFallback] = useState(''),
    [editing, setEditing] = useState<AccessLink | true | null>(null);
  const load = () =>
    api<AccessLink[]>(scope + '/links')
      .then((v) => {
        setLinks(v);
        setError('');
      })
      .catch((e) => setError(message(e)))
      .finally(() => setLoading(false));
  useEffect(() => {
    void load();
  }, [scope]);
  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(location.origin + '/share/' + token);
      setCopyFallback('');
      notify('Ссылка скопирована');
    } catch {
      setCopyFallback(location.origin + '/share/' + token);
    }
  };
  const quickLink = async (permission: 'view' | 'edit') => {
    const audience = permission === 'edit' ? 'authenticated' : 'guest';
    if (quickBusy) return;
    setQuickBusy(true);
    setError('');
    try {
      const plain = links.find(
        (l) =>
          l.permission === permission &&
          l.audience === audience &&
          !l.protected &&
          !l.revoked &&
          !l.expires_at,
      );
      const link =
        plain ??
        (await api<{ token: string }>(scope + '/links', 'POST', {
          permission,
          audience,
        }));
      await copy(link.token);
      if (!plain) await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setQuickBusy(false);
    }
  };
  return (
    <Dialog title="Поделиться" close={close}>
      {loading && <p className="muted">Загружаем ссылки…</p>}
      {error && <p className="inline-error">{error}</p>}
      {!loading && !error && !editing && (
        <div className="quick-share">
          {scope.startsWith('/boards/') && (
            <>
              <button className="button primary" disabled={quickBusy} onClick={() => void quickLink('edit')}>
                <Copy size={16} /> Пригласить ученика на доску
              </button>
              <p>По этой ссылке ученик входит по почте и паролю и может писать на доске.</p>
            </>
          )}
          {explanation && <p>{explanation}</p>}
          <button className="button secondary" disabled={quickBusy} onClick={() => void quickLink('view')}>
            <Copy size={16} /> Скопировать ссылку на просмотр
          </button>
        </div>
      )}
      {copyFallback && (
        <label className="copy-fallback">
          Скопируйте адрес
          <input
            aria-label="Адрес для копирования"
            readOnly
            value={copyFallback}
            onFocus={(e) => e.currentTarget.select()}
            autoFocus
          />
        </label>
      )}
      {links.map((link) => (
        <article key={link.id} className="share-row">
          <div>
            <strong>
              {link.permission === 'edit' ? 'Совместное редактирование' : 'Только просмотр'}
            </strong>
            <small>
              {audiences[link.audience]}
              {link.protected ? ' · С паролем' : ''}
              {link.revoked ? ' · Отозвана' : ''}
              {link.expires_at ? ' · до ' + new Date(link.expires_at).toLocaleString('ru-RU') : ''}
            </small>
          </div>
          <button
            className="icon-button"
            title="Копировать ссылку"
            aria-label="Копировать ссылку"
            disabled={link.revoked}
            onClick={() => void copy(link.token)}
          >
            <Copy size={17} />
          </button>
          <a
            className="icon-button"
            title="Открыть ссылку"
            aria-label="Открыть ссылку"
            href={'/share/' + link.token}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={16} />
          </a>
          <button className="button secondary small" onClick={() => setEditing(link)}>
            Настроить
          </button>
        </article>
      ))}
      {editing ? (
        <LinkForm
          entry={editing === true ? undefined : editing}
          cancel={() => setEditing(null)}
          save={async (data) => {
            const result =
              editing === true
                ? await api<{ token: string }>(scope + '/links', 'POST', data)
                : await api('/links/' + editing.id, 'PATCH', data);
            setEditing(null);
            await load();
            notify(editing === true ? 'Ссылка создана' : 'Настройки ссылки обновлены');
            if (
              editing === true &&
              result &&
              typeof result === 'object' &&
              'token' in result &&
              typeof result.token === 'string'
            )
              void copy(result.token);
          }}
        />
      ) : (
        <footer className="form-footer">
          <button className="button secondary" onClick={() => setEditing(true)}>
            <Plus size={17} /> Новая ссылка
          </button>
        </footer>
      )}
    </Dialog>
  );
}
function LinkForm({
  entry,
  cancel,
  save,
}: {
  entry?: AccessLink;
  cancel: () => void;
  save: (v: unknown) => Promise<void>;
}) {
  const [audience, setAudience] = useState(entry?.audience ?? 'guest');
  return (
    <Form
      label={entry ? 'Сохранить' : 'Создать ссылку'}
      cancel={cancel}
      action={async (d) => {
        const until = field(d, 'expires'),
          emails = field(d, 'emails')
            .split(/[\s,;]+/)
            .filter(Boolean);
        await save({
          permission: field(d, 'permission'),
          audience,
          password: field(d, 'password'),
          expires: until ? new Date(until).toISOString() : '',
          emails,
          revoked: d.has('revoked'),
          clearPassword: d.has('clear'),
        });
      }}
    >
      <div className="two-fields">
        <label>
          Разрешение
          <select name="permission" defaultValue={entry?.permission ?? 'view'}>
            <option value="view">Только просмотр</option>
            <option value="edit">Совместное редактирование</option>
          </select>
        </label>
        <label>
          Участники
          <select
            name="audience"
            value={audience}
            onChange={(e) => setAudience(e.target.value as AccessLink['audience'])}
          >
            {Object.entries(audiences).map(([key, v]) => (
              <option key={key} value={key}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      {audience === 'invited' && (
        <label>
          Email приглашённых
          <textarea
            name="emails"
            required
            rows={3}
            defaultValue={entry?.emails.join('\n')}
            placeholder="По одному email на строку"
          />
        </label>
      )}
      <label>
        {entry?.protected ? 'Новый пароль ссылки' : 'Пароль ссылки'}
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          minLength={6}
          maxLength={72}
          placeholder="Необязательно"
        />
      </label>
      <label>
        Действует до
        <input type="datetime-local" name="expires" defaultValue={formatLocal(entry?.expires_at)} />
      </label>
      {entry?.protected && (
        <label className="check">
          <input name="clear" type="checkbox" /> Убрать пароль
        </label>
      )}
      {entry && (
        <label className="check">
          <input name="revoked" type="checkbox" defaultChecked={entry.revoked} /> Отозвать ссылку
        </label>
      )}
    </Form>
  );
}
