import { LibraryBig, LogOut } from "lucide-react";
import type { User } from "./model";
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-symbol">
        <LibraryBig size={22} />
      </span>
      <span>
        SecoderZ<small>Библиотека</small>
      </span>
    </div>
  );
}
export function Profile({
  user,
  signOut,
}: {
  user: User;
  signOut: () => void;
}) {
  return (
    <div className="profile">
      <span className="avatar">
        {(user.name || user.email).slice(0, 1).toUpperCase()}
      </span>
      <div>
        <strong>{user.name}</strong>
        <small>{user.email}</small>
      </div>
      <button aria-label="Выйти" title="Выйти" onClick={() => void signOut()}>
        <LogOut size={16} />
      </button>
    </div>
  );
}
