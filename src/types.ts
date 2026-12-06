import type { Discipline } from './subjects';
import type { Geometry } from './geometry';
import type { Plot } from './math';
import type { Solid } from './solid';

export type Kind =
  | 'page'
  | 'link'
  | 'pen'
  | 'pencil'
  | 'marker'
  | 'rectangle'
  | 'ellipse'
  | 'triangle'
  | 'line'
  | 'arrow'
  | 'text'
  | 'note'
  | 'image'
  | 'pdf'
  | 'formula'
  | 'plot'
  | 'geometry'
  | 'solid';
export type Background = 'dots' | 'grid' | 'lines' | 'plain' | 'isometric';
export type Paper = {
  background: Background;
  step: number;
  major: number;
  color: string;
  ink: string;
  opacity: number;
  snap: boolean;
  axes: boolean;
  unit: number;
  origin: [number, number];
};
export type BoardItem = {
  kind: Kind;
  page: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color?: string;
  weight?: number;
  fill?: string;
  text?: string;
  url?: string;
  points?: number[][];
  group?: string;
  from?: string;
  to?: string;
  material?: string;
  pdfPage?: number;
  order?: number;
  data?: {
    background?: Background;
    paper?: Paper;
    equation?: import('./equations').Equation;
    formulaInput?: string;
    calculator?: import('./calculator-input').CalculatorEntry;
    fontSize?: number;
    reverse?: boolean;
    role?: string;
    plot?: Plot;
    geometry?: Geometry;
    solid?: Solid;
  };
};
export type Item = { id: string; version: number; value: BoardItem | null };
export type Operation = { id: string; objectId: string; base: number; value: BoardItem | null };
export type Permission = 'view' | 'edit' | 'manage';
export type User = {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'teacher' | 'student';
  avatar: string;
  email_verified?: boolean;
  session_expires_at?: string;
};
export type FolderStudent = Pick<User, 'id' | 'name' | 'email'>;
export type Course = {
  student_name?: string | null;
  id: string;
  name: string;
  subject: string;
  discipline: Discipline;
  description: string;
  managed: boolean;
  permission?: Permission;
  materials?: Material[];
};
export type Lesson = {
  id: string;
  name: string;
  description: string;
  course_id: string;
  course_name: string;
  discipline: Discipline;
  lesson_date: string | null;
  archived: boolean;
  managed: boolean;
  board_id?: string;
  boards?: BoardInfo[];
  materials?: Material[];
  assignments?: Assignment[];
  permission?: Permission;
};
export type Assignment = {
  scope_name?: string;
  id: string;
  name: string;
  body: string;
  due_date: string | null;
  submission: string | null;
};
export type Material = {
  scope_name?: string;
  lesson_name?: string;
  id: string;
  name: string;
  category: string;
  content_type: string;
  external_url: string | null;
  size: number;
  created_at: string;
};
export type BoardInfo = {
  lesson_name?: string;
  id: string;
  name: string;
  lesson_id: string;
  created_at?: string;
  touched_at?: string;
  personal?: boolean;
  owned?: boolean;
  folder_id?: string | null;
  is_template?: boolean;
  lesson_date?: string | null;
  discipline?: Discipline;
  archived?: boolean;
};
export type Board = BoardInfo & {
  course_id: string;
  course_name: string;
  lesson_name: string;
  discipline: Discipline;
  permission: Permission;
  offline_until?: string;
  revision: number;
  delta?: boolean;
  objects: Item[];
};
export type StudentFolder = Course & {
  student?: FolderStudent | null;
  student_permission?: 'view' | 'edit' | null;
  homework_lesson_id: string;
  boards: BoardInfo[];
  materials: Material[];
  assignments: Assignment[];
};
export type Workspace = {
  materials?: Material[];
  assignments?: Assignment[];
  courses: Course[];
  lessons: Lesson[];
  boards: BoardInfo[];
  folders?: Course[];
};
export type AccessLink = {
  id: string;
  token: string;
  permission: 'view' | 'edit';
  audience: 'guest' | 'authenticated' | 'invited';
  expires_at: string | null;
  revoked: boolean;
  protected: boolean;
  emails: string[];
};
export type History = {
  revision: number;
  object_id: string;
  version: number;
  value: BoardItem | null;
  previous: BoardItem | null;
  actor: string;
  created_at: string;
};
export type View = { x: number; y: number; zoom: number };
