import { useEffect, useState, type ComponentProps } from 'react';
import { BoardWorkspace } from './board-ui';
import { readBoardState, draftKey } from './storage';
import type { Board } from './types';
export function DraftBoard(props: ComponentProps<typeof BoardWorkspace>) {
  const [board, setBoard] = useState<Board>(),
    [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    const reload = () =>
      void readBoardState(draftKey(props.id))
        .then((d) => {
          if (live) {
            setBoard(d.board);
            setError(!d.board);
          }
        })
        .catch(() => {
          if (live) setError(true);
        });
    reload();
    const external = (e: StorageEvent) => {
      if (e.key === 'doska-drafts-changed' && e.newValue?.startsWith(props.id + ':')) reload();
    };
    window.addEventListener('storage', external);
    return () => {
      window.removeEventListener('storage', external);
      live = false;
    };
  }, [props.id]);
  if (!board)
    return (
      <main className="dashboard library">
        <p>
          {error
            ? 'Черновик недоступен. Проверьте корзину на устройстве, где его создали.'
            : 'Открываем черновик…'}
        </p>
        {error && (
          <button className="button secondary" onClick={() => props.navigate('/')}>
            К доскам
          </button>
        )}
      </main>
    );
  return <BoardWorkspace {...props} draft={board} />;
}
