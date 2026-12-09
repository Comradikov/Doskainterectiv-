import { Archive, BookMarked, Star, Trash2 } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import type { View } from "./model";

export function WorkspaceNav({
  active,
  count,
  open,
  rootDrop,
}: {
  active: View | "theory" | null;
  count?: number;
  open: (section: string) => void;
  rootDrop?: ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  const links = [
    ["theory", "Моя теория", BookMarked],
    ["all", "Все файлы", Archive],
    ["favorites", "Избранные файлы", Star],
    ["trash", "Корзина", Trash2],
  ] as const;
  return (
    <nav aria-label="Библиотека">
      {links.map(([id, label, Icon]) => (
        <button
          key={id}
          className={"nav-item " + (active === id ? "selected" : "")}
          aria-current={active === id ? "page" : undefined}
          onClick={() => open(id)}
          {...(id === "all" && rootDrop)}
        >
          <Icon size={18} />
          {label}
          {id === "all" && count !== undefined && <small>{count}</small>}
        </button>
      ))}
    </nav>
  );
}
