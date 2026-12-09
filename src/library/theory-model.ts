import type { Entry } from "./model";
export type Material = Pick<
  Entry,
  | "id"
  | "name"
  | "size"
  | "content_type"
  | "description"
  | "tags"
  | "trashed_at"
>;
export type NoteDraft = {
  title: string;
  subject: string;
  level: string;
  body: string;
  example: string;
  exercise: string;
  answer: string;
  files: Material[];
};
export type Note = NoteDraft & {
  id: string;
  version: number;
  updated_at: string;
  archived_at: string | null;
};
export type NoteSummary = Pick<
  Note,
  "id" | "title" | "subject" | "level" | "updated_at"
> & { excerpt: string; file_count: number };
export type NoteList = {
  items: NoteSummary[];
  total: number;
  all_count: number;
  subjects: string[];
};
export function blank(subject = ""): NoteDraft {
  return {
    title: "",
    subject,
    level: "",
    body: "",
    example: "",
    exercise: "",
    answer: "",
    files: [],
  };
}
export const fileTitle = (name: string) =>
  name
    .replace(/\.[^.]+$/, "")
    .replace(/[_]+/g, " ")
    .trim()
    .slice(0, 200) || name.slice(0, 200);
