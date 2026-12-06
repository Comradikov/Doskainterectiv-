CREATE TABLE roles (name text PRIMARY KEY);
INSERT INTO roles VALUES ('admin'),('teacher'),('student');
CREATE TABLE permissions (name text PRIMARY KEY);
INSERT INTO permissions VALUES ('platform.manage'),('courses.create'),('lessons.read');
CREATE TABLE role_permissions (role text REFERENCES roles, permission text REFERENCES permissions, PRIMARY KEY(role,permission));
INSERT INTO role_permissions VALUES ('admin','platform.manage'),('admin','courses.create'),('admin','lessons.read'),('teacher','courses.create'),('teacher','lessons.read'),('student','lessons.read');
CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL, name text NOT NULL,
 password text NOT NULL, role text NOT NULL REFERENCES roles, avatar text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (token text PRIMARY KEY, id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), agent text NOT NULL DEFAULT '');
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE TABLE password_resets (token text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE courses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users, name text NOT NULL, subject text NOT NULL DEFAULT '', description text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX courses_owner_idx ON courses(owner_id);
CREATE TABLE lessons (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), course_id uuid NOT NULL REFERENCES courses ON DELETE CASCADE,
 name text NOT NULL, description text NOT NULL DEFAULT '', lesson_date date, archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lessons_course_idx ON lessons(course_id);
CREATE TABLE boards (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lesson_id uuid NOT NULL REFERENCES lessons ON DELETE CASCADE, name text NOT NULL, revision bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX boards_lesson_idx ON boards(lesson_id);
CREATE TABLE board_objects (
 board_id uuid NOT NULL REFERENCES boards ON DELETE CASCADE, id uuid NOT NULL, version bigint NOT NULL, value jsonb, PRIMARY KEY(board_id,id)
);
CREATE TABLE board_operations (
 board_id uuid NOT NULL REFERENCES boards ON DELETE CASCADE, revision bigint NOT NULL, op_id uuid NOT NULL, object_id uuid NOT NULL, version bigint NOT NULL, value jsonb,
 user_id uuid REFERENCES users ON DELETE SET NULL, actor text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(board_id,revision), UNIQUE(board_id,op_id)
);
CREATE TABLE access_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token text UNIQUE NOT NULL, course_id uuid REFERENCES courses ON DELETE CASCADE,
 lesson_id uuid REFERENCES lessons ON DELETE CASCADE, board_id uuid REFERENCES boards ON DELETE CASCADE,
 permission text NOT NULL CHECK(permission IN ('view','edit')), audience text NOT NULL CHECK(audience IN ('guest','authenticated','invited')),
 password text NOT NULL DEFAULT '', expires_at timestamptz, revoked boolean NOT NULL DEFAULT false,
 CHECK(num_nonnulls(course_id,lesson_id,board_id)=1)
);
CREATE INDEX links_course_idx ON access_links(course_id);
CREATE INDEX links_lesson_idx ON access_links(lesson_id);
CREATE INDEX links_board_idx ON access_links(board_id);
CREATE TABLE invitations (link_id uuid NOT NULL REFERENCES access_links ON DELETE CASCADE, email text NOT NULL, PRIMARY KEY(link_id,email));
CREATE TABLE access_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), link_id uuid NOT NULL REFERENCES access_links ON DELETE CASCADE, session_key text NOT NULL, user_id uuid REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL, UNIQUE(link_id,session_key)
);
CREATE INDEX grants_session_idx ON access_grants(session_key);
CREATE TABLE materials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), course_id uuid REFERENCES courses ON DELETE CASCADE, lesson_id uuid REFERENCES lessons ON DELETE CASCADE,
 name text NOT NULL, category text NOT NULL DEFAULT '', content_type text NOT NULL DEFAULT '', object_key text, external_url text,
 size bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(num_nonnulls(course_id,lesson_id)=1), CHECK(num_nonnulls(object_key,external_url)=1)
);
CREATE INDEX materials_course_idx ON materials(course_id);
CREATE INDEX materials_lesson_idx ON materials(lesson_id);
CREATE TABLE assignments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lesson_id uuid NOT NULL REFERENCES lessons ON DELETE CASCADE, name text NOT NULL, body text NOT NULL, due_date date);
CREATE INDEX assignments_lesson_idx ON assignments(lesson_id);
CREATE TABLE submissions (assignment_id uuid NOT NULL REFERENCES assignments ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, body text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(assignment_id,user_id));
CREATE TABLE push_subscriptions (endpoint text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, data jsonb NOT NULL);
CREATE TABLE notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, title text NOT NULL, body text NOT NULL, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX notifications_user_idx ON notifications(user_id,created_at DESC);
