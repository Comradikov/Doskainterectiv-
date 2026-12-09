export type User = { id: string; name: string; email: string };
export type Folder = { id: string; parent_id: string | null; name: string };
export type Entry = {
  id: string;
  folder_id: string | null;
  name: string;
  description: string;
  tags: string[];
  favorite: boolean;
  theory_count?: number;
  content_type: string;
  size: number;
  created_at: string;
  trashed_at: string | null;
};
export type Catalog = { folders: Folder[]; count: number; bytes: number };
export type View = "all" | "favorites" | "trash";
export function bytes(value: number) {
  if (value < 1024) return value + " Б";
  const unit = value < 1024 ** 2 ? 1 : value < 1024 ** 3 ? 2 : 3;
  return (
    (value / 1024 ** unit).toLocaleString("ru", { maximumFractionDigits: 1 }) +
    " " +
    ["Б", "КБ", "МБ", "ГБ"][unit]
  );
}
export function folderPath(id: string | null, folders: Folder[]): Folder[] {
  const chain: Folder[] = [];
  const byId = new Map(folders.map((f) => [f.id, f]));
  while (id) {
    const item = byId.get(id);
    if (!item || chain.includes(item)) break;
    chain.unshift(item);
    id = item.parent_id;
  }
  return chain;
}
export function contentUrl(id: string, download = false) {
  return (
    "/api/library/files/" + id + "/content" + (download ? "?download=1" : "")
  );
}
export function fileKind(file: Pick<Entry, "name" | "content_type">) {
  const type = file.content_type;
  if (type === "application/pdf") return "PDF";
  if (type.startsWith("image/")) return "Изображение";
  if (type.startsWith("audio/")) return "Аудио";
  if (type.startsWith("video/")) return "Видео";
  if (type === "text/plain") return "Текст";
  return file.name.match(/\.([a-z0-9]{1,8})$/i)?.[1].toUpperCase() || "Файл";
}
