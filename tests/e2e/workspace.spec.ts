import {
  expect,
  test as baseTest,
  type Page,
  type BrowserContext,
  type Locator,
} from '@playwright/test';
import type { Geometry } from '../../src/geometry';
import type { Paper } from '../../src/types';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import {
  anchorPoint,
  buildMesh,
  newSolid,
  pickSolidAnchor,
  planeThrough,
  sectionArea,
  sectionPoints,
  solidView,
  type Solid,
  type SolidAnchor,
} from '../../src/solid';

const base = process.env.DOSKA_TEST_URL ?? 'http://127.0.0.1:8080';
const test = baseTest.extend<{}, { geometrySession: Awaited<ReturnType<BrowserContext['cookies']>> }>({
  geometrySession: [
    async ({ browser }, use) => {
      const context = await browser.newContext();
      try {
        await register(await context.newPage(), 'teacher');
        await use(await context.cookies());
      } finally {
        await context.close();
      }
    },
    { scope: 'worker' },
  ],
});
type RecordObject = {
  id: string;
  version: number;
  value: {
    kind: string;
    page: string;
    color?: string;
    material?: string;
    points?: number[][];
    x: number;
    y: number;
    w: number;
    h: number;
    data?: {
      plot?: { params: Record<string, number> };
      solid?: Solid;
      geometry?: Geometry;
      paper?: Paper;
    };
  } | null;
};
async function snapshot(page: Page) {
  const response = await page.request.get(
    new URL('/api' + new URL(page.url()).pathname, base).toString(),
  );
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as {
    objects: RecordObject[];
    permission: string;
  };
}
function count(items: RecordObject[], kind: string) {
  return items.filter((o) => o.value?.kind === kind).length;
}
async function waitSaved(page: Page) {
  await expect(page.getByRole('button', { name: 'Сохранено', exact: true })).toBeVisible();
}
const testPassword = 'board-example-password-678';
function provisionTestTeacher(email: string, password = testPassword) {
  const binary = process.env.DOSKA_TEST_PROMOTE_BIN;
  const database = process.env.DOSKA_TEST_DATABASE_URL;
  if (!binary || !database) throw Error('Укажите DOSKA_TEST_PROMOTE_BIN и DOSKA_TEST_DATABASE_URL тестовой базы');
  execFileSync(binary, ['create-teacher', email], {
    input: password + '\n',
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: database },
  });
}
async function register(page: Page, role: 'teacher' | 'student', goto = base) {
  const email = role + '-' + crypto.randomUUID() + '@example.test';
  if (role === 'teacher') provisionTestTeacher(email);
  await page.goto(goto);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  const dialog = page.getByRole('dialog');
  if (role === 'student') await dialog.getByRole('button', { name: 'Создать аккаунт' }).click();
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByLabel('Пароль').fill(testPassword);
  await dialog.getByRole('button', { name: role === 'student' ? 'Зарегистрироваться' : 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Профиль', exact: true })).toBeVisible();
  return email;
}
async function draw(page: Page) {
  await page.getByRole('button', { name: 'Перо (P)', exact: true }).click();
  const b = await page.getByRole('img', { name: 'Интерактивная доска' }).boundingBox();
  if (!b) throw Error('Canvas is missing');
  const x = b.x + b.width * 0.46,
    y = b.y + b.height * 0.48;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 52, y + 29, { steps: 10 });
  await page.mouse.move(x + 110, y - 18, { steps: 9 });
  await page.mouse.up();
}
async function tool(page: Page, name: string) {
  await page.getByRole('button', { name: 'Математика', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
  if (['Планиметрия', 'Стереометрия', 'Векторы'].includes(name))
    await page.getByRole('button', { name: 'Открыть выбранный объект' }).click();
  return page.getByRole('dialog');
}
async function finishTool(page: Page) {
  await page.getByRole('button', { name: 'Сохранить на доске' }).click();
  await waitSaved(page);
}
async function hasWorker(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(async () =>
        Boolean(
          (await navigator.serviceWorker.getRegistration())?.active &&
          navigator.serviceWorker.controller,
        ),
      ),
    )
    .toBeTruthy();
}
async function createLink(page: Page, permission: 'view' | 'edit', password?: string) {
  await page.getByRole('button', { name: 'Поделиться', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Новая ссылка' }).click();
  await dialog.getByLabel('Разрешение').selectOption(permission);
  if (password) await dialog.getByLabel('Пароль ссылки').fill(password);
  await dialog.getByRole('button', { name: 'Создать ссылку' }).click();
  const row = dialog
    .locator('.share-row')
    .filter({
      hasText: permission === 'edit' ? 'Совместное редактирование' : 'Только просмотр',
    })
    .last();
  const link = await row.getByRole('link', { name: 'Открыть ссылку' }).getAttribute('href');
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
  return new URL(link!, base).toString();
}
async function redeem(context: BrowserContext, url: string, password?: string) {
  const page = await context.newPage();
  await page.goto(url);
  if (password) await page.getByLabel('Пароль ссылки').fill(password);
  await page.getByRole('button', { name: 'Открыть', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Интерактивная доска' })).toBeVisible();
  return page;
}
async function buildSection(dialog: Locator, touch = false, kind: Solid['kind'] = 'cube') {
  const canvas = dialog.getByRole('img', { name: 'Трёхмерная модель' });
  await dialog.getByRole('button', { name: 'Сечение по точкам' }).click();
  const rect = await canvas.boundingBox();
  if (!rect) throw Error('3D canvas is missing');
  const model = newSolid(kind),
    mesh = buildMesh(model),
    view = solidView(model, mesh, Math.round(rect.width), Math.round(rect.height));
  const picked: SolidAnchor[] = [];
  for (const [x, y] of view.points) {
    const position = { x: Math.round(x), y: Math.round(y) };
    const anchor = pickSolidAnchor(
      model,
      mesh,
      Math.round(rect.width),
      Math.round(rect.height),
      [position.x, position.y],
      touch ? 16 : 11,
    );
    if (!anchor || anchor.kind !== 'vertex' || picked.some((p) => p.index === anchor.index)) continue;
    if (picked.length === 2 && !planeThrough([...picked, anchor].map((a) => anchorPoint(mesh, a)!)))
      continue;
    if (touch) await canvas.tap({ position });
    else await canvas.click({ position });
    picked.push(anchor);
    if (picked.length === 3) break;
  }
  expect(picked).toHaveLength(3);
  await expect(dialog.getByTestId('section-area')).toContainText('Площадь сечения');
  return picked;
}
test('разделы ведут к отдельным урокам и подходящим редакторам', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Доски', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Создать доску' })).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: 'Геометрия', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Геометрия', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Планиметрия Стройте/ }).click();
  await page.getByRole('button', { name: 'Открыть выбранный объект' }).click();
  await expect(page.getByRole('heading', { name: 'Динамическая планиметрия' })).toBeVisible();
  await expect(page.getByTestId('geometry-measurement')).toContainText('S = 12');
  const before = await page.getByTestId('geometry-measurement').textContent();
  const canvas = await page.getByRole('img', { name: 'Геометрический чертёж' }).boundingBox();
  if (!canvas) throw Error('Geometry canvas is missing');
  const scale = 37 * Math.min(canvas.width / 540, canvas.height / 380),
    x = canvas.x + canvas.width / 2 - 3 * scale,
    y = canvas.y + canvas.height / 2 + 1.8 * scale;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 36, y + 13, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByTestId('geometry-measurement')).not.toHaveText(before!);
  await page.getByRole('button', { name: 'Сохранить на доске' }).click();
  await expect(page.getByRole('heading', { name: 'Треугольник и его построения' })).toBeVisible();
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Алгебра', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Алгебра', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Графики функций Постройте/ }).click();
  await expect(page.getByRole('heading', { name: 'Графический калькулятор' })).toBeVisible();
});
test('преподаватель загружает PDF, рисует, делится доступом и синхронизирует офлайн-изменения', async ({
  page,
  browser,
  context,
}) => {
  await register(page, 'teacher', base + '/subjects/algebra');
  await page.getByRole('main').getByRole('button', { name: 'Новый курс' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название курса').fill('Алгебра — тестовый курс');
  await expect(dialog.getByLabel('Раздел')).toHaveValue('algebra');
  await dialog.getByRole('button', { name: 'Создать курс' }).click();
  await expect(page.getByRole('heading', { name: 'Алгебра — тестовый курс' })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Новый урок' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название урока').fill('Свойства параболы');
  await dialog.getByLabel('Дата урока').fill('2026-12-12');
  await dialog.getByRole('button', { name: 'Создать урок' }).click();
  await expect(page.getByRole('heading', { name: 'Свойства параболы' })).toBeVisible();
  const lessonUrl = page.url();
  await page.getByRole('button', { name: /Основная доска/ }).click();
  await expect(page.getByRole('img', { name: 'Интерактивная доска' })).toBeVisible();
  const boardUrl = page.url();
  await hasWorker(page);
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Алгебра', exact: true }).click();
  await page.getByRole('button', { name: /Графики функций Постройте/ }).click();
  const chooser = page.getByRole('dialog');
  await expect(chooser.getByRole('heading', { name: 'Открыть редактор на доске' })).toBeVisible();
  await chooser.getByRole('button', { name: 'Открыть редактор', exact: true }).click();
  await expect(chooser.getByRole('heading', { name: 'Графический калькулятор' })).toBeVisible();
  await expect(page).toHaveURL(boardUrl + '/plot');
  await page.goto(boardUrl);
  await page.getByRole('button', { name: 'Открыть материалы' }).click();
  await page.getByRole('button', { name: 'Загрузить файл' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Файл', { exact: false }).setInputFiles({
    name: 'Парабола.pdf',
    mimeType: 'application/pdf',
    buffer: await readFile('public/examples/quadratic.pdf'),
  });
  await dialog.getByLabel('Группа').fill('Упражнения');
  await dialog.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await page.getByRole('button', { name: /^Парабола.pdf/ }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('img', { name: 'Страница PDF 1' })).toBeVisible({ timeout: 12000 });
  await dialog.getByRole('button', { name: 'Далее' }).click();
  await expect(dialog.getByRole('img', { name: 'Страница PDF 2' })).toBeVisible();
  await dialog.getByRole('button', { name: 'На доску' }).click();
  await waitSaved(page);
  expect(count((await snapshot(page)).objects, 'pdf')).toBe(1);
  await draw(page);
  await waitSaved(page);
  expect(count((await snapshot(page)).objects, 'pen')).toBe(1);
  const viewLink = await createLink(page, 'view', 'scope-password');
  const editLink = await createLink(page, 'edit');
  const anonymous = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const collaborator = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  try {
    const noAccess = await anonymous.request.get(boardUrl.replace(base, base + '/api'));
    expect(noAccess.status()).toBe(403);
    const reader = await redeem(anonymous, viewLink, 'scope-password');
    expect((await snapshot(reader)).permission).toBe('view');
    await expect(reader.getByRole('button', { name: 'Перо (P)', exact: true })).toHaveCount(0);
    const student = await redeem(collaborator, editLink);
    expect((await snapshot(student)).permission).toBe('edit');
    await draw(student);
    await waitSaved(student);
    await expect(page.getByRole('img', { name: 'Интерактивная доска' })).toHaveAttribute(
      'aria-description',
      'Объектов на странице: 3',
    );
    const plot = await tool(student, 'График функции');
    await plot.getByLabel('Коэффициент a', { exact: true }).focus();
    await student.keyboard.press('ArrowRight');
    await plot.getByRole('checkbox', { name: 'Определённый интеграл' }).check();
    await expect(plot.getByTestId('integral-result')).toContainText('-7.06667');
    await finishTool(student);
    await expect(page.getByRole('img', { name: 'Интерактивная доска' })).toHaveAttribute(
      'aria-description',
      'Объектов на странице: 4',
    );
    expect(
      (await snapshot(page)).objects.find((o) => o.value?.kind === 'plot')?.value?.data?.plot?.params.a,
    ).toBeCloseTo(1.1);
    await context.setOffline(true);
    await expect(page.getByRole('button', { name: 'Офлайн', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('img', { name: 'Интерактивная доска' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Офлайн', exact: true })).toBeVisible();
    const solid = await tool(page, 'Стереометрия');
    const points = await buildSection(solid);
    const model = newSolid(),
      mesh = buildMesh(model);
    const visual = solid.getByRole('img', { name: 'Трёхмерная модель' }),
      area = solid.getByTestId('section-area');
    const box = await visual.boundingBox();
    if (!box) throw Error('3D canvas is missing');
    const w = Math.round(box.width),
      h = Math.round(box.height),
      view = solidView(model, mesh, w, h);
    const original = await area.textContent();
    const measure = (group: SolidAnchor[]) => {
      const plane = planeThrough(group.map((a) => anchorPoint(mesh, a)!));
      return plane ? sectionArea(sectionPoints(mesh, plane)) : 0;
    };
    const target = view.points.find(([x, y]) => {
      const a = pickSolidAnchor(model, mesh, w, h, [Math.round(x), Math.round(y)]);
      return (
        a?.kind === 'vertex' &&
        !points.some((point) => point.index === a.index) &&
        Math.abs(measure(points) - measure([a, ...points.slice(1)])) > 0.1
      );
    });
    if (!target) throw Error('No vertex changes the section');
    const from = view.points[points[0].index];
    await page.mouse.move(box.x + from[0], box.y + from[1]);
    await page.mouse.down();
    await page.mouse.move(box.x + target[0], box.y + target[1]);
    await page.mouse.up();
    await expect(area).not.toHaveText(original!);
    await solid.getByRole('button', { name: 'Параметры' }).click();
    await expect(solid.getByRole('checkbox', { name: 'Координатные оси' })).not.toBeChecked();
    await solid.getByLabel('Трёхмерный объект').selectOption('surface');
    await solid.getByLabel('Выражение поверхности').fill('x^2-y^2');
    await solid.getByRole('button', { name: 'Сохранить на доске' }).click();
    await expect(solid).toBeHidden();
    await expect(page.getByRole('button', { name: 'Офлайн', exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Интерактивная доска' })).toHaveAttribute(
      'aria-description',
      'Объектов на странице: 5',
    );
    await page.reload();
    await expect(page.getByRole('img', { name: 'Интерактивная доска' })).toHaveAttribute(
      'aria-description',
      'Объектов на странице: 5',
    );
    await context.setOffline(false);
    await waitSaved(page);
    await expect(student.getByRole('img', { name: 'Интерактивная доска' })).toHaveAttribute(
      'aria-description',
      'Объектов на странице: 5',
    );
    await page.reload();
    await waitSaved(page);
    expect(count((await snapshot(page)).objects, 'solid')).toBe(1);
    await page.goto(lessonUrl);
    await page.getByRole('button', { name: 'Дублировать' }).click();
    await expect(page.getByRole('heading', { name: 'Свойства параболы (копия)' })).toBeVisible();
    await page.getByRole('button', { name: /Основная доска/ }).click();
    await waitSaved(page);
    expect(count((await snapshot(page)).objects, 'pdf')).toBe(1);
  } finally {
    await anonymous.close();
    await collaborator.close();
  }
});

const headers = { Origin: new URL(base).origin };
async function createLesson(page: Page, discipline: 'algebra' | 'geometry') {
  const course = await page.request.post(base + '/api/courses', {
    headers,
    data: { name: 'Курс для проверки', discipline },
  });
  expect(course.ok(), await course.text()).toBeTruthy();
  const courseId = (await course.json()).id;
  const lesson = await page.request.post(base + '/api/courses/' + courseId + '/lessons', {
    headers,
    data: { name: 'Урок для проверки' },
  });
  expect(lesson.ok(), await lesson.text()).toBeTruthy();
  const { id, board_id } = await lesson.json();
  return { course: courseId, lesson: id, board: board_id };
}
test('конфликт одной версии сохраняет офлайн-правку и позволяет применить её', async ({
  page,
  context,
  browser,
}) => {
  const email = await register(page, 'teacher');
  const { board } = await createLesson(page, 'geometry');
  const endpoint = base + '/api/boards/' + board + '/operations';
  const objectId = crypto.randomUUID(),
    original = {
      kind: 'text',
      page: 'main',
      x: 100,
      y: 100,
      w: 240,
      h: 85,
      text: 'Исходный текст',
    };
  const initial = await page.request.post(endpoint, {
    headers,
    data: { id: crypto.randomUUID(), objectId, base: 0, value: original },
  });
  expect(initial.ok(), await initial.text()).toBeTruthy();
  await page.goto('/boards/' + board);
  await waitSaved(page);
  await hasWorker(page);
  const remote = await browser.newContext();
  try {
    const login = await remote.request.post(base + '/api/auth/login', {
      headers,
      data: { email, password: 'board-example-password-678' },
    });
    expect(login.ok(), await login.text()).toBeTruthy();
    await context.setOffline(true);
    await expect(page.getByRole('button', { name: 'Офлайн', exact: true })).toBeVisible();
    const canvas = page.getByRole('img', { name: 'Интерактивная доска' }),
      rect = await canvas.boundingBox();
    if (!rect) throw Error('Canvas is missing');
    await canvas.dblclick({
      position: { x: rect.width / 2, y: rect.height / 2 },
    });
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Текст', exact: true }).fill('Моя автономная версия');
    await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(dialog).toBeHidden();
    const changed = await remote.request.post(endpoint, {
      headers,
      data: {
        id: crypto.randomUUID(),
        objectId,
        base: 1,
        value: { ...original, text: 'Правка в другой сессии' },
      },
    });
    expect(changed.ok(), await changed.text()).toBeTruthy();
    await context.setOffline(false);
    const conflict = page.getByRole('button', {
      name: 'Есть конфликт',
      exact: true,
    });
    await expect(conflict).toBeVisible();
    await conflict.click();
    await expect(dialog.getByText('Моя автономная версия', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Применить моё' }).click();
    await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await waitSaved(page);
    const latest = await snapshot(page);
    expect(latest.objects.find((o) => o.id === objectId)).toMatchObject({
      version: 3,
      value: { text: 'Моя автономная версия' },
    });
  } finally {
    await remote.close();
  }
});

test('приглашение требует подтверждённой почты, ученик сдаёт задание и сбрасывает пароль', async ({
  page,
  browser,
  request,
}) => {
  const mail = process.env.DOSKA_TEST_MAIL_URL;
  test.skip(!mail, 'Тесту нужен Mailpit и настроенный SMTP-порт.');
  const messageToken = async (email: string, route: string) => {
    let found = '';
    await expect
      .poll(
        async () => {
          const listing = await request.get(mail + '/api/v1/search', {
            params: { query: 'to:' + email },
          });
          for (const item of (await listing.json()).messages ?? []) {
            const msg = await (await request.get(mail + '/api/v1/message/' + item.ID)).json();
            const match = String(msg.Text ?? '').match(new RegExp('/' + route + '/([a-f0-9]{64})'));
            if (match) {
              found = match[1];
              return true;
            }
          }
          return false;
        },
        { timeout: 10000 },
      )
      .toBeTruthy();
    return found;
  };
  await register(page, 'teacher');
  const { lesson, course } = await createLesson(page, 'geometry');
  const recipient = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  try {
    const student = await recipient.newPage(),
      email = await register(student, 'student');
    const studentForbidden = await student.request.post(base + '/api/courses', {
      headers,
      data: { name: 'Запрещённый курс' },
    });
    expect(studentForbidden.status()).toBe(403);
    const link = await page.request.post(base + '/api/courses/' + course + '/links', {
      headers,
      data: { permission: 'view', audience: 'invited', emails: [email] },
    });
    expect(link.ok(), await link.text()).toBeTruthy();
    const { token } = await link.json(),
      share = base + '/share/' + token;
    expect(
      (
        await student.request.post(base + '/api/share/' + token, {
          headers,
          data: {},
        })
      ).status(),
    ).toBe(403);
    await student.goto(share);
    await student.getByRole('button', { name: 'Отправить письмо' }).click();
    const verification = await messageToken(email, 'verify');
    await student.goto('/verify/' + verification);
    await student.getByRole('button', { name: 'Подтвердить email', exact: true }).click();
    await expect(student.getByText(/Адрес подтверждён/)).toBeVisible();
    await student.goto(share);
    await student.getByRole('button', { name: 'Открыть', exact: true }).click();
    await student.getByRole('button', { name: /Урок для проверки/ }).click();
    const task = await page.request.post(base + '/api/lessons/' + lesson + '/assignments', {
      headers,
      data: {
        name: 'Площадь фигуры',
        body: 'Найдите площадь фигуры в тетради.',
      },
    });
    expect(task.ok(), await task.text()).toBeTruthy();
    const assignmentID = (await task.json()).id;
    await student.reload();
    await student.getByRole('button', { name: 'Уведомления', exact: true }).click();
    await expect(student.getByText('Площадь фигуры', { exact: false })).toBeVisible();
    await student.getByRole('dialog').getByRole('button', { name: 'Закрыть', exact: true }).click();
    await student.getByRole('button', { name: 'Домашние задания' }).click();
    await student.getByRole('button', { name: /Площадь фигуры/ }).click();
    await student.getByLabel('Ваш ответ').fill('12 квадратных единиц');
    await student.getByRole('button', { name: 'Отправить ответ' }).click();
    const submissions = await page.request.get(
      base + '/api/assignments/' + assignmentID + '/submissions',
    );
    await expect
      .poll(
        async () =>
          (
            await (
              await page.request.get(base + '/api/assignments/' + assignmentID + '/submissions')
            ).json()
          ).length,
      )
      .toBe(1);
    expect(submissions.ok()).toBeTruthy();
    const forgot = await student.request.post(base + '/api/auth/forgot', {
      headers,
      data: { email },
    });
    expect(forgot.ok(), await forgot.text()).toBeTruthy();
    const reset = await messageToken(email, 'reset');
    await student.goto('/reset/' + reset);
    await student
      .getByRole('dialog')
      .getByLabel('Пароль', { exact: false })
      .fill('new-board-password-909');
    await student.getByRole('button', { name: 'Сохранить пароль' }).click();
    await expect(student.getByRole('heading', { name: 'Вход в Доску' })).toBeVisible();
    await student.getByRole('dialog').getByLabel('Email').fill(email);
    await student
      .getByRole('dialog')
      .getByLabel('Пароль', { exact: false })
      .fill('new-board-password-909');
    await student.getByRole('dialog').getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(student.getByRole('heading', { name: 'Кабинет ученика', exact: true })).toBeVisible();
    await student.getByRole('button', { name: /^Задания/ }).click();
    await expect(student.getByRole('button', { name: /Площадь фигуры.*Ответ отправлен/ })).toBeVisible();
  } finally {
    await recipient.close();
  }
});

test('редактор формул вычисляет дроби и экспортирует доску', { tag: '@ip' }, async ({ page }) => {
  await page.goto('/demo/algebra/formula');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Формула', exact: true })).toBeVisible();
  await dialog.getByText('Исходный LaTeX', { exact: true }).click();
  await dialog.getByRole('textbox', { name: 'LaTeX', exact: true }).fill('\\frac{1}{3}+\\frac{1}{6}');
  await expect(dialog.getByRole('math', { name: 'Точный результат' })).toHaveAttribute(
    'data-latex',
    '\\frac{1}{2}',
  );
  await expect(dialog.getByRole('math', { name: 'Приближённый результат' })).toHaveAttribute(
    'data-latex',
    '0.5',
  );
  await dialog.getByRole('button', { name: 'Сохранить на доске' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Действия с доской' }).click();
  await page.getByRole('button', { name: 'Экспорт доски', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Все страницы в PDF', exact: true }).click();
  const pdf = await downloaded;
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  const data = await readFile((await pdf.path())!);
  expect(data.subarray(0, 5).toString()).toBe('%PDF-');
  expect(data.length).toBeGreaterThan(10000);
});

test('предметные разделы доступны на узком сенсорном экране', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  try {
    const page = await context.newPage();
    await page.goto(base);
    await page.getByRole('button', { name: 'Открыть меню' }).tap();
    await page.getByRole('navigation').getByRole('button', { name: 'Геометрия', exact: true }).tap();
    await expect(page.getByRole('heading', { name: 'Геометрия', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.getByRole('button', { name: /Стереометрия Вращайте/ }).tap();
    await page.getByRole('button', { name: 'Открыть выбранный объект' }).tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Стереометрия', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Пирамида', exact: true }).tap();
    await expect(dialog.getByRole('button', { name: 'Пирамида', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await buildSection(dialog, true, 'pyramid');
    await dialog.getByRole('button', { name: 'Сбросить точки' }).tap();
    await expect(dialog.getByTestId('section-instruction')).toHaveText('Выберите точку A');
    await dialog.getByRole('button', { name: 'Закрыть', exact: true }).tap();
    await page.goto('/demo/geometry/geometry');
    await page.getByRole('button', { name: 'Открыть выбранный объект' }).tap();
    await expect(dialog.getByRole('heading', { name: 'Динамическая планиметрия' })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('действующая сессия теряет право редактирования и доступ после отзыва ссылки', async ({
  page,
  browser,
  geometrySession,
}) => {
  await page.context().addCookies(geometrySession);
  const { board } = await createLesson(page, 'algebra');
  const collection = base + '/api/boards/' + board + '/links';
  const create = async (expires?: string) => {
    const res = await page.request.post(collection, {
      headers,
      data: { permission: 'edit', audience: 'guest', expires },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    return res.json() as Promise<{ id: string; token: string }>;
  };
  const expired = await create(new Date(Date.now() - 60000).toISOString());
  expect((await page.request.get(base + '/api/share/' + expired.token)).status()).toBe(404);
  const link = await create(),
    visitor = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
  try {
    const guest = await redeem(visitor, base + '/share/' + link.token);
    const drawing = guest.getByRole('button', {
      name: 'Перо (P)',
      exact: true,
    });
    await expect(drawing).toBeEnabled();
    const endpoint = base + '/api/links/' + link.id;
    const downgrade = await page.request.patch(endpoint, {
      headers,
      data: { permission: 'view', audience: 'guest' },
    });
    expect(downgrade.ok(), await downgrade.text()).toBeTruthy();
    await expect(drawing).toHaveCount(0, { timeout: 12000 });
    const edit = await guest.request.post(base + '/api/boards/' + board + '/operations', {
      headers,
      data: {
        id: crypto.randomUUID(),
        objectId: crypto.randomUUID(),
        base: 0,
        value: {
          kind: 'text',
          page: 'main',
          x: 0,
          y: 0,
          w: 120,
          h: 80,
          text: 'Нет права',
        },
      },
    });
    expect(edit.status()).toBe(403);
    const revoke = await page.request.patch(endpoint, {
      headers,
      data: { permission: 'view', audience: 'guest', revoked: true },
    });
    expect(revoke.ok(), await revoke.text()).toBeTruthy();
    await expect(guest.getByRole('heading', { name: 'Недостаточно прав' })).toBeVisible();
    expect((await guest.request.get(base + '/api/boards/' + board)).status()).toBe(403);
  } finally {
    await visitor.close();
  }
});

test('пишет с нажимом пера, удерживает штрих при касании пальцем и сохраняет сечение по точкам', { tag: '@ip' }, async ({
  page,
  geometrySession,
}) => {
  await page.context().addCookies(geometrySession);
  const { board } = await createLesson(page, 'geometry');
  await page.goto('/boards/' + board);
  await waitSaved(page);
  await expect(page.getByRole('button', { name: 'Открыть материалы' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await page.getByRole('button', { name: 'Выбор пера' }).click();
  await page.getByRole('button', { name: 'Карандаш', exact: true }).click();
  await page.getByRole('button', { name: 'Синий', exact: true }).click();
  const canvas = page.getByRole('img', { name: 'Интерактивная доска' }),
    rect = await canvas.boundingBox();
  if (!rect) throw Error('Board canvas is missing');
  const x = rect.x + rect.width / 2 - 60,
    y = rect.y + rect.height / 2;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchMouseEvent', {
      pointerType: 'pen',
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
      force: 0.25,
    });
    await cdp.send('Input.dispatchMouseEvent', {
      pointerType: 'pen',
      type: 'mouseMoved',
      x: x + 46,
      y: y + 12,
      buttons: 1,
      force: 0.45,
    });
    await canvas.evaluate(
      (el, p) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            pointerType: 'touch',
            pointerId: 903,
            clientX: p.x,
            clientY: p.y + 55,
            bubbles: true,
          }),
        );
      },
      { x, y },
    );
    await cdp.send('Input.dispatchMouseEvent', {
      pointerType: 'pen',
      type: 'mouseMoved',
      x: x + 89,
      y: y - 14,
      buttons: 1,
      force: 0.85,
    });
    await cdp.send('Input.dispatchMouseEvent', {
      pointerType: 'pen',
      type: 'mouseReleased',
      x: x + 89,
      y: y - 14,
      button: 'left',
      buttons: 0,
    });
  } finally {
    await cdp.detach();
  }
  await waitSaved(page);
  const stroke = (await snapshot(page)).objects.filter((o) => o.value?.kind === 'pencil');
  expect(stroke).toHaveLength(1);
  expect(stroke[0].value).toMatchObject({ color: '#2c69c3' });
  const pressures = stroke[0].value?.points?.map((p) => p[2]) ?? [];
  expect(Math.min(...pressures)).toBeCloseTo(0.25);
  expect(Math.max(...pressures)).toBeCloseTo(0.85);
  const solid = await tool(page, 'Стереометрия');
  await buildSection(solid);
  await finishTool(page);
  const saved = (await snapshot(page)).objects.find((o) => o.value?.kind === 'solid')?.value?.data
    ?.solid;
  expect(saved?.anchors).toHaveLength(3);
  expect(saved?.axes).toBe(false);
  await page.reload();
  await waitSaved(page);
  expect(
    (await snapshot(page)).objects.find((o) => o.value?.kind === 'solid')?.value?.data?.solid?.anchors,
  ).toEqual(saved?.anchors);
});

test('с главной в чистую доску, вставка адреса из буфера, общий доступ и повторное открытие', async ({
  page,
  context,
  browser,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(base).origin,
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Создать доску' }).click();
  await expect(page).toHaveURL(/\/drafts\//);
  await draw(page);
  await waitSaved(page);
  await page.reload();
  await waitSaved(page);
  await page.getByRole('button', { name: 'Сохранить в облако' }).click();
  const dialog = page.getByRole('dialog');
  const email = 'board-' + crypto.randomUUID() + '@example.test';
  provisionTestTeacher(email);
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByLabel('Пароль').fill(testPassword);
  await dialog.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).toHaveURL(/\/boards\/[a-f0-9-]+$/);
  await waitSaved(page);
  expect(count((await snapshot(page)).objects, 'pen')).toBe(1);
  const boardUrl = page.url(),
    title = 'Разбор ссылок';
  await page.getByRole('button', { name: 'Без названия' }).click();
  await dialog.getByLabel('Название').fill(title);
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  const pasteURL = async (url: string) => {
    await page.evaluate((s) => navigator.clipboard.writeText(s), url);
    await page.keyboard.press('Control+v');
  };
  await pasteURL('https://example.org/lesson?unit=2#exercise');
  await expect(page.getByRole('link', { name: 'Открыть ссылку' })).toHaveAttribute(
    'href',
    'https://example.org/lesson?unit=2#exercise',
  );
  await page.keyboard.press('Control+c');
  await pasteURL('https://example.net/second');
  await expect(page.getByRole('link', { name: 'Открыть ссылку' })).toHaveAttribute(
    'href',
    'https://example.net/second',
  );
  await waitSaved(page);
  expect(count((await snapshot(page)).objects, 'link')).toBe(2);
  await page.getByRole('button', { name: 'Добавить объект' }).click();
  await page.getByRole('button', { name: /^Ссылка/ }).click();
  await dialog.getByLabel('Адрес сайта').fill('example.edu/tasks');
  await dialog.getByLabel('Название').fill('Упражнения');
  await dialog.getByRole('button', { name: 'Вставить на доску' }).click();
  await waitSaved(page);
  await page.keyboard.press('Control+k');
  await expect(dialog.getByLabel('Название')).toHaveValue('Упражнения');
  await dialog.getByLabel('Название').fill('Упражнения к уроку');
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await waitSaved(page);
  await page.getByRole('button', { name: 'Действия с доской' }).click();
  await page.getByRole('button', { name: 'Только холст' }).click();
  await expect(page.getByRole('button', { name: 'Выбор пера' })).toBeHidden();
  await page.getByRole('button', { name: 'Вернуть панели' }).click();
  await page.getByRole('button', { name: 'Поделиться' }).click();
  await dialog.getByRole('button', { name: 'Скопировать ссылку на просмотр' }).click();
  const link = await dialog.getByRole('link', { name: 'Открыть ссылку' }).getAttribute('href');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(link!, base).href);
  await dialog.getByRole('button', { name: 'Скопировать ссылку на просмотр' }).click();
  await expect(dialog.locator('.share-row')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
  const readerContext = await browser.newContext();
  try {
    const reader = await redeem(readerContext, new URL(link!, base).href);
    expect(count((await snapshot(reader)).objects, 'link')).toBe(3);
    await expect(reader.getByRole('button', { name: 'Добавить объект' })).toHaveCount(0);
  } finally {
    await readerContext.close();
  }
  await page.reload();
  await waitSaved(page);
  await page.getByRole('button', { name: 'Доски', exact: true }).click();
  await page.getByRole('button', { name: /Разбор ссылок Личная доска/ }).click();
  await expect(page).toHaveURL(boardUrl);
  const workspace = await (await page.request.get(base + '/api/workspace')).json();
  expect(workspace.courses).toHaveLength(0);
  expect(workspace.lessons).toHaveLength(0);
  expect(workspace.boards).toHaveLength(1);
});

test('администрирование защищено, администратор находит пользователя, меняет роль и завершает сеансы', async ({
  page,
  browser,
}) => {
  test.skip(
    !process.env.DOSKA_TEST_PROMOTE_BIN || !process.env.DOSKA_TEST_DATABASE_URL,
    'Для создания администратора требуется отдельная тестовая БД',
  );
  const email = await register(page, 'teacher');
  expect((await page.request.get(base + '/api/admin/directory?page=1')).status()).toBe(403);
  execFileSync(process.env.DOSKA_TEST_PROMOTE_BIN!, ['promote', email], {
    env: { ...process.env, DATABASE_URL: process.env.DOSKA_TEST_DATABASE_URL },
  });
  await page.reload();
  await page.getByRole('navigation').getByRole('button', { name: 'Администрирование' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const other = await browser.newContext();
  try {
    const student = await other.newPage(),
      target = await register(student, 'student');
    expect((await student.request.post(base + '/api/boards', { headers, data: {} })).status()).toBe(403);
    await page.getByRole('searchbox', { name: 'Поиск пользователей' }).fill(target);
    await page.getByRole('combobox', { name: 'Роль ' + target, exact: true }).selectOption('teacher');
    await expect
      .poll(async () => (await (await student.request.get(base + '/api/auth/me')).json()).role)
      .toBe('teacher');
    await page.getByRole('button', { name: 'Завершить сеансы ' + target, exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Завершить сеансы', exact: true })
      .click();
    await expect
      .poll(async () => (await (await student.request.get(base + '/api/auth/me')).json()).id)
      .toBeUndefined();
  } finally {
    await other.close();
  }
});

test('перетаскивает PDF и вставляет изображение на личную доску, материалы изолированы по доскам', { tag: '@ip' }, async ({
  page,
}) => {
  await register(page, 'teacher');
  await page.getByRole('button', { name: 'Создать доску' }).click();
  await waitSaved(page);
  const first = page.url();
  const canvas = page.getByRole('img', { name: 'Интерактивная доска' });
  const pdf = Array.from(await readFile('public/examples/quadratic.pdf'));
  await canvas.evaluate((el, bytes) => {
    const dt = new DataTransfer();
    dt.items.add(
      new File([new Uint8Array(bytes)], 'Задачи.pdf', {
        type: 'application/pdf',
      }),
    );
    const rect = el.getBoundingClientRect();
    el.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + 300,
        clientY: rect.top + 220,
        dataTransfer: dt,
      }),
    );
  }, pdf);
  await expect.poll(async () => count((await snapshot(page)).objects, 'pdf')).toBe(1);
  await canvas.evaluate(async (el) => {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 18;
    const blob = await new Promise<Blob>((resolve) => c.toBlob((b) => resolve(b!), 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    el.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect.poll(async () => count((await snapshot(page)).objects, 'image')).toBe(1);
  await page.getByRole('button', { name: 'Открыть материалы' }).click();
  await expect(page.getByRole('button', { name: /^Задачи.pdf/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^image.png/ })).toBeVisible();
  await page.getByRole('button', { name: 'Доски', exact: true }).click();
  await page.getByRole('button', { name: 'Создать доску' }).click();
  await waitSaved(page);
  expect(page.url()).not.toBe(first);
  await page.getByRole('button', { name: 'Открыть материалы' }).click();
  await expect(page.getByText('Материалов пока нет')).toBeVisible();
  const workspace = await (await page.request.get(base + '/api/workspace')).json();
  expect(workspace.boards).toHaveLength(2);
  expect(new Set(workspace.boards.map((b: { lesson_id: string }) => b.lesson_id)).size).toBe(2);
});

test('папки учеников хранят занятия, материалы, задания, шаблоны и параметры листа на сервере', async ({
  page,
  browser,
  geometrySession,
}) => {
  await page.context().addCookies(geometrySession);
  const button = (name: string) => page.getByRole('button', { name, exact: true }),
    dlg = page.getByRole('dialog');
  const folder = async (name: string) => {
    await page.goto(base + '/folders');
    await button('Новая папка').click();
    await dlg.getByRole('button', { name: 'Выбрать позже' }).click();
    await dlg.getByLabel('Название папки').fill(name);
    await dlg.getByLabel('Класс или группа').fill('9 класс');
    await dlg.getByRole('button', { name: 'Создать папку' }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    return page.url();
  };
  const first = await folder('Маша'),
    second = await folder('Саша'),
    otherID = second.split('/').pop();
  await page.goto(first);
  await page.getByRole('button', { name: /^Материалы/ }).click();
  await button('Разместить материал').click();
  await dlg.getByLabel('Файл').setInputFiles({
    name: 'Учебник.pdf',
    mimeType: 'application/pdf',
    buffer: await readFile('public/examples/quadratic.pdf'),
  });
  await dlg.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Учебник.pdf/ })).toBeVisible();
  await page.getByRole('button', { name: /^Домашние задания/ }).click();
  await button('Новое задание').click();
  await dlg.getByLabel('Название').fill('Задача о векторах');
  await dlg.getByLabel('Условие').fill('Найти сумму двух векторов.');
  await dlg.getByRole('button', { name: 'Создать', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Задача о векторах/ })).toBeVisible();
  await button('Новое занятие').click();
  await dlg.getByLabel('Название занятия').fill('Сложение векторов');
  await dlg.getByRole('button', { name: 'Открыть доску' }).click();
  await waitSaved(page);
  await button('Холст').click();
  await button('Все настройки листа').click();
  await dlg.getByLabel('Бумага').selectOption('grid');
  await dlg.getByLabel('Шаг сетки').fill('36');
  await dlg.getByLabel(/Использовать для новых занятий/).check();
  await dlg.getByRole('button', { name: 'Применить' }).click();
  await waitSaved(page);
  await draw(page);
  await waitSaved(page);
  await button('Открыть материалы').click();
  await page.getByRole('button', { name: /^Учебник.pdf/ }).click();
  await dlg.getByRole('button', { name: 'На доску' }).click();
  await waitSaved(page);
  await button('Действия с доской').click();
  await button('Сохранить как шаблон').click();
  await dlg.getByLabel('Название шаблона').fill('Чертёж и учебник');
  await dlg.getByRole('button', { name: 'Создать шаблон' }).click();
  await expect(dlg).toHaveCount(0);
  await button('В папку Маша').click();
  await button('Новое занятие').click();
  await dlg.getByRole('button', { name: 'Открыть доску' }).click();
  await waitSaved(page);
  expect(
    (await snapshot(page)).objects.find((o) => o.value?.kind === 'page')?.value?.data,
  ).toMatchObject({ paper: { step: 36, background: 'grid' } });
  const blankBoard = page.url().split('/').pop()!;
  const editorLink = await createLink(page, 'edit');
  const limited = await browser.newContext();
  try {
    const boardGuest = await redeem(limited, editorLink);
    const masha = await (await page.request.get(base + '/api/folders/' + first.split('/').pop())).json();
    const fileId = masha.materials[0].id;
    expect(
      (
        await boardGuest.request.get(base + '/api/materials/' + fileId + '/file?board=' + blankBoard)
      ).status(),
    ).toBe(403);
    expect(
      (await boardGuest.request.get(base + '/api/folders/' + first.split('/').pop())).status(),
    ).toBe(403);
  } finally {
    await limited.close();
  }
  await page.goto(second);
  await button('Новое занятие').click();
  await dlg.getByLabel('Начать с').selectOption({ label: 'Чертёж и учебник' });
  await dlg.getByRole('button', { name: 'Открыть доску' }).click();
  await waitSaved(page);
  const duplicate = await snapshot(page);
  expect(count(duplicate.objects, 'pdf')).toBe(1);
  expect(count(duplicate.objects, 'pen')).toBe(1);
  const duplicatePDF = duplicate.objects.find((o) => o.value?.kind === 'pdf')!.value!.material!;
  const copiedFile = await page.request.get(base + '/api/materials/' + duplicatePDF + '/file');
  expect(copiedFile.ok()).toBeTruthy();
  expect((await copiedFile.body()).subarray(0, 5).toString()).toBe('%PDF-');
  await page.goto(first);
  const link = await createLink(page, 'view');
  const ctx = await browser.newContext();
  try {
    const guest = await ctx.newPage();
    await guest.goto(link);
    await guest.getByRole('button', { name: 'Открыть', exact: true }).click();
    await expect(guest).toHaveURL(first);
    await expect(guest.getByRole('heading', { name: 'Маша' })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Новое занятие', exact: true })).toHaveCount(0);
    await guest.getByRole('button', { name: /^Материалы/ }).click();
    await expect(guest.getByRole('button', { name: /^Учебник.pdf/ })).toBeVisible();
    expect((await guest.request.get(base + '/api/folders/' + otherID)).status()).toBe(403);
    expect(
      (
        await guest.request.post(base + '/api/folders/' + first.split('/').pop() + '/boards', {
          headers,
          data: { name: 'Чужое занятие' },
        })
      ).status(),
    ).toBe(403);
    expect(
      (await (await guest.request.get(base + '/api/workspace')).json()).folders.map(
        (f: { name: string }) => f.name,
      ),
    ).toEqual(['Маша']);
  } finally {
    await ctx.close();
  }
  await page.goto(second);
  await page.reload();
  await page.getByRole('button', { name: /^Домашние задания/ }).click();
  await expect(page.getByText('Заданий пока нет')).toBeVisible();
  await hasWorker(page);
  await page.context().setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Саша', exact: true })).toBeVisible();
    await button('Продолжить').click();
    await expect(page.getByRole('button', { name: 'Офлайн', exact: true })).toBeVisible();
  } finally {
    await page.context().setOffline(false);
  }
});

test('репетитор сохраняет уравнение с решением и зависимую сумму векторов на одной доске', async ({
  page,
  geometrySession,
}) => {
  await page.context().addCookies(geometrySession);
  await page.goto('/');
  await page.getByRole('button', { name: 'Создать доску', exact: true }).click();
  await waitSaved(page);
  const equation = await tool(page, 'Уравнение');
  await equation.getByLabel('Условие').fill('2x+3=11');
  await equation.getByRole('button', { name: 'Строка решения' }).click();
  await equation.getByLabel('Шаг 1', { exact: true }).fill('x=3');
  await equation.getByRole('button', { name: 'Проверить переходы' }).click();
  await expect(equation.getByRole('status')).toContainText('изменилось множество');
  await equation.getByLabel('Шаг 1', { exact: true }).fill('x=4');
  await equation.getByRole('button', { name: 'Проверить переходы' }).click();
  await expect(equation.getByRole('status')).toContainText('Все переходы');
  await equation.getByLabel('Показать ответ на доске').check();
  await finishTool(page);
  const vectors = await tool(page, 'Векторы');
  await vectors.getByRole('combobox', { name: 'Построение', exact: true }).selectOption('vectorSum');
  await vectors.getByLabel('Объект 1').selectOption({ label: 'u' });
  await vectors.getByLabel('Объект 2').selectOption({ label: 'v' });
  await vectors.getByRole('button', { name: 'Построить', exact: true }).click();
  await expect(vectors.getByText('Сумма векторов (4; 3)', { exact: true })).toBeVisible();
  await vectors.getByText('Координаты точек', { exact: true }).click();
  await vectors.getByLabel('A · x', { exact: true }).fill('4');
  await expect(vectors.getByText('Сумма векторов (5; 3)', { exact: true })).toBeVisible();
  await finishTool(page);
  await page.reload();
  await waitSaved(page);
  const saved = await snapshot(page);
  expect(saved.objects.find((o) => o.value?.kind === 'formula')?.value?.data).toMatchObject({
    equation: { steps: ['x=4'], answer: true },
  });
  expect(saved.objects.find((o) => o.value?.kind === 'geometry')?.value?.data).toMatchObject({
    geometry: {
      nodes: expect.arrayContaining([
        expect.objectContaining({ kind: 'vectorSum' }),
        expect.objectContaining({ name: 'A', point: [4, 1] }),
      ]),
    },
  });
  await page.getByRole('button', { name: 'Калькулятор', exact: true }).click();
  const calc = page.getByRole('dialog');
  await calc.getByRole('textbox', { name: 'Выражение', exact: true }).fill('1,5 × (2+3)');
  await expect(calc.getByRole('math', { name: 'Точный результат' })).toHaveAttribute(
    'data-latex',
    '\\frac{15}{2}',
  );
  await finishTool(page);
  await page.reload();
  await waitSaved(page);
  expect((await snapshot(page)).objects.map((o) => o.value)).toContainEqual(
    expect.objectContaining({
      kind: 'formula',
      text: expect.stringContaining('=\\frac{15}{2}'),
      data: expect.objectContaining({
        calculator: { input: '1,5 × (2+3)', approximate: false },
      }),
    }),
  );
});

test('сенсорный калькулятор сохраняет результат, исходный ввод и формулы без сети', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await page.goto(base);
    await page.getByRole('button', { name: 'Создать доску', exact: true }).click();
    await hasWorker(page);
    const canvas = page.getByRole('img', { name: 'Интерактивная доска' });
    await expect(canvas).toBeVisible();
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Калькулятор', exact: true }).tap();
    const d = page.getByRole('dialog');
    const btn = (name: string) => d.getByRole('button', { name, exact: true }),
      field = d.getByRole('textbox', { name: 'Выражение', exact: true });
    await field.fill('15% от 800');
    await expect(d.getByRole('math', { name: 'Точный результат' })).toHaveAttribute('data-latex', '120');
    await field.fill('sin((10+20)°)');
    await expect(d.getByRole('math', { name: 'Точный результат' })).toHaveAttribute(
      'data-latex',
      '\\frac{1}{2}',
    );
    await btn('Очистить выражение').tap();
    for (const k of ['1', '÷', '3', '+', '1', '÷', '6']) await btn(k).tap();
    await expect(d.getByRole('math', { name: 'Точный результат' })).toHaveAttribute(
      'data-latex',
      '\\frac{1}{2}',
    );
    await expect(d.getByRole('math', { name: 'Приближённый результат' })).toHaveAttribute(
      'data-latex',
      '0.5',
    );
    await btn('Уравнения').tap();
    const eq = d.getByLabel('Условие', { exact: true });
    await eq.fill('0,5х=2');
    await expect(d.getByRole('math', { name: 'Корни уравнения' })).toHaveAttribute('data-latex', 'x=4');
    await btn('Вычисления').tap();
    await expect(field).toHaveValue('1÷3+1÷6');
    await d.getByLabel('На доску с приближённым ответом').check();
    await btn('Сохранить на доске').tap();
    await expect(d).toHaveCount(0);
    await page.reload();
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    if (!box) throw Error('Нет холста');
    await canvas.dblclick({
      position: { x: box.width / 2, y: box.height / 2 },
    });
    await expect(field).toHaveValue('1÷3+1÷6');
    await expect(d.getByLabel('На доску с приближённым ответом')).toBeChecked();
    await field.fill('1/0');
    await expect(d.getByRole('alert')).toContainText('не определено');
    await expect(btn('Сохранить на доске')).toBeDisabled();
    await btn('Отмена').tap();
    await page.getByRole('button', { name: 'Калькулятор', exact: true }).tap();
    await btn('Формулы').tap();
    await btn('Дробь').tap();
    await btn('1').tap();
    await btn('Следующее поле шаблона').tap();
    await btn('2').tap();
    await expect(d.getByRole('math', { name: 'Точный результат' })).toHaveAttribute(
      'data-latex',
      '\\frac{1}{2}',
    );
    await d.getByLabel('Добавить результат на доску').check();
    await btn('Сохранить на доске').tap();
    await expect(d).toHaveCount(0);
    await page.getByRole('button', { name: 'Добавить объект', exact: true }).tap();
    await page.getByRole('button', { name: 'Формула', exact: true }).tap();
    await btn('Буквы').tap();
    for (const key of ['y', '=', 'a', 'x', '+', 'b']) await btn(key).tap();
    const formula = d.locator('.math-field-wrap math-field');
    await expect
      .poll(() => formula.evaluate((el) => (el as HTMLElement & { value: string }).value))
      .toBe('y=ax+b');
    await btn('Сохранить на доске').tap();
    await expect(d).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('клавиатура графика вводит функцию в выбранную координату', async ({ page }) => {
  await page.goto('/demo/algebra/plot');
  const d = page.getByRole('dialog'),
    item = d.locator('section').filter({ has: page.getByLabel('Тип графика 1', { exact: true }) });
  await item.getByLabel('Тип графика 1').selectOption('parametric');
  const y = item.getByRole('textbox', { name: 'y(t)', exact: true });
  await y.fill('');
  await item.getByRole('button', { name: 'Клавиатура', exact: true }).click();
  await item.getByRole('button', { name: 'Функции', exact: true }).click();
  await item.getByRole('button', { name: 'sin', exact: true }).click();
  await item.getByRole('button', { name: 'Знаки', exact: true }).click();
  await item.getByRole('button', { name: 't', exact: true }).click();
  await expect(y).toHaveValue('sin(t)');
  await expect(item.getByLabel('Выражение 1', { exact: true })).toHaveValue('3*cos(t)');
});

test('ввод с клавиатуры попадает в формулу сразу после открытия и при смене режима', async ({
  page,
}) => {
  await page.goto('/demo/algebra/formula');
  const dialog = page.getByRole('dialog');
  const formula = dialog.locator('.math-field-wrap math-field');
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const value = () => formula.evaluate((el) => (el as HTMLElement & { value: string }).value);
  // keyboard.type deliberately sends input to the current browser focus, unlike locator.fill().
  await expect(dialog.getByRole('heading', { name: 'Формула', exact: true })).toBeVisible();
  await page.keyboard.type('y=x+1');
  await expect.poll(value).toBe('y=x+1');
  await button('Формулы').click();
  await page.keyboard.type('+2');
  await expect.poll(value).toBe('y=x+1+2');
  await button('Вычисления').click();
  await page.keyboard.type('y=2x+5');
  const input = dialog.getByRole('textbox', { name: 'Выражение' });
  await expect(input).toHaveValue('y=2x+5');
  await button('Открыть в редакторе формул').click();
  await page.keyboard.type('+4');
  await expect.poll(value).toBe('y=2x+5+4');
  await button('Шаблоны').click();
  await page.keyboard.type('-1');
  await expect.poll(value).toBe('y=2x+5+4-1');
  await dialog.getByText('Исходный LaTeX', { exact: true }).click();
  await expect(dialog.getByRole('textbox', { name: 'LaTeX' })).toBeFocused();
  await formula.click();
  await page.keyboard.press('End');
  await page.keyboard.type('+8');
  await expect.poll(value).toContain('+8');
  await button('Уравнения').click();
  await page.keyboard.press('End');
  await page.keyboard.type('x=7');
  await expect(dialog.getByLabel('Условие')).toHaveValue('x=7');
  await button('Отмена').click();
  await page.getByRole('button', { name: 'Добавить объект', exact: true }).click();
  await page.getByRole('button', { name: 'Формула', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Формула', exact: true })).toBeVisible();
  await page.keyboard.type('s=a+b');
  await expect.poll(value).toBe('s=a+b');
  await button('Сохранить на доске').click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Открыть выбранный объект', exact: true }).click();
  await expect.poll(value).toBe('s=a+b');
  await page.keyboard.press('End');
  await page.keyboard.type('+c');
  await expect.poll(value).toBe('s=a+b+c');
});

test('меняет холст и строит сечение и зависимый чертёж прямо на общей доске', async ({
  page,
  context,
  geometrySession,
}) => {
  await context.addCookies(geometrySession);
  const { board } = await createLesson(page, 'geometry');
  await page.goto('/boards/' + board);
  await waitSaved(page);
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  const canvas = page.getByRole('img', { name: 'Интерактивная доска' });
  const getValue = async (kind: string) =>
    (await snapshot(page)).objects.find((o) => o.value?.kind === kind)!.value!;
  const addFigure = async (name: string) => {
    await btn('Математика').click();
    await btn(name).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await waitSaved(page);
  };
  await btn('Холст').click();
  const panel = page.getByRole('region', { name: 'Настройки холста' });
  await panel.getByRole('button', { name: 'Клетка', exact: true }).click();
  await panel.getByLabel('Шаг сетки').selectOption('32');
  await panel.getByLabel('Координатная плоскость').check();
  await panel.getByLabel('Привязка к сетке').check();
  await waitSaved(page);
  const paper = (await getValue('page')).data!.paper!;
  expect(paper).toMatchObject({ background: 'grid', step: 32, axes: true, snap: true });
  expect(paper.origin[0]).toBeGreaterThan(32);
  await panel.getByLabel('Привязка к сетке').uncheck();
  await btn('Холст').click();
  await addFigure('Планиметрия');
  await btn('Построения').click();
  const figureOptions = page.getByRole('region', { name: 'Вид чертежа' });
  for (const name of ['Медианы', 'Высоты', 'Описанная окружность']) {
    const toggle = figureOptions.getByLabel(name, { exact: true });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
  }
  await btn('Построения').click();
  await waitSaved(page);
  const geo = await getValue('geometry'),
    g = geo.data!.geometry!;
  const area = await canvas.boundingBox();
  if (!area) throw Error('Нет холста');
  const frame = (o: typeof geo) => ({
    x: area.x + o.x + 1,
    y: area.y + o.y + 42,
    w: o.w - 2,
    h: o.h - 43,
  });
  const f = frame(geo),
    k = g.scale * Math.min(f.w / 540, f.h / 380),
    vertex = g.nodes.find((n) => n.name === 'A')!;
  const gx = f.x + f.w / 2 + vertex.point![0] * k,
    gy = f.y + f.h / 2 - vertex.point![1] * k;
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 7 });
    await page.mouse.up();
  };
  await drag(gx, gy, 28, -18);
  await waitSaved(page);
  const updated = await getValue('geometry'),
    nodes = updated.data!.geometry!.nodes;
  expect(nodes.find((n) => n.name === 'A')!.point![0]).toBeCloseTo(vertex.point![0] + 28 / k, 1);
  expect(nodes.find((n) => n.name === 'B')!.point).toEqual(g.nodes.find((n) => n.name === 'B')!.point);
  expect(updated.x).toBeCloseTo(geo.x);
  await btn('Отменить (Ctrl+Z)').click();
  await waitSaved(page);
  expect((await getValue('geometry')).data!.geometry!.nodes).toEqual(g.nodes);
  await addFigure('Стереометрия');
  const cube = await getValue('solid'),
    sf = frame(cube);
  await drag(sf.x + sf.w / 2, sf.y + sf.h / 2, 39, 15);
  await waitSaved(page);
  const rotated = await getValue('solid'),
    s = rotated.data!.solid!;
  expect(s.yaw).toBeCloseTo(cube.data!.solid!.yaw + 39 * 0.012, 2);
  expect(rotated.x).toBe(cube.x);
  await btn('Сечение по точкам').click();
  const mesh = buildMesh(s),
    view = solidView(s, mesh, sf.w, sf.h);
  for (const i of [0, 2, 6]) {
    const [x, y] = view.points[i];
    await page.mouse.click(sf.x + x, sf.y + y);
  }
  await expect(btn('Новое сечение')).toBeVisible();
  await waitSaved(page);
  const anchors = (await getValue('solid')).data!.solid!.anchors!;
  expect(anchors).toEqual([0, 2, 6].map((index) => ({ kind: 'vertex', index })));
  const [ax, ay] = view.points[0],
    [bx, by] = view.points[1];
  await drag(sf.x + ax, sf.y + ay, bx - ax, by - ay);
  await waitSaved(page);
  expect((await getValue('solid')).data!.solid!.anchors![0]).toEqual({ kind: 'vertex', index: 1 });
  await hasWorker(page);
  await context.setOffline(true);
  await btn('Холст').click();
  await panel.getByLabel('Координатная плоскость').uncheck();
  await btn('Холст').click();
  await btn('Перенести фигуру').click();
  await drag(sf.x + sf.w / 2, sf.y + sf.h / 2, 34, 23);
  await expect(btn('Офлайн')).toBeVisible();
  await page.reload();
  await canvas.waitFor();
  await btn('Холст').click();
  await expect(panel.getByLabel('Координатная плоскость')).not.toBeChecked();
  await context.setOffline(false);
  await waitSaved(page);
  expect((await getValue('solid')).x).toBeCloseTo(cube.x + 34);
  expect((await getValue('page')).data!.paper!.axes).toBe(false);
});

test('корзина защищает папку и доски, восстанавливает содержимое и доступ по ссылке', async ({
  page,
  context,
  browser,
  geometrySession,
}) => {
  await context.addCookies(geometrySession);
  const post = async (url: string, data: object) => {
    const r = await page.request.post(base + '/api' + url, { headers, data });
    expect(r.ok(), await r.text()).toBe(true);
    return await r.json();
  };
  const folder = await post('/folders', {
    name: 'Ученица Ирина',
    subject: '9 класс',
    discipline: 'geometry',
  });
  const session = await post('/folders/' + folder.id + '/boards', { name: 'Медианы' });
  const personal = await post('/folders/' + folder.id + '/boards', { name: 'Высоты' });
  const folderUrl = '/folders/' + folder.id,
    boardUrl = '/boards/' + session.id;
  await post('/courses/' + folder.id + '/materials', {
    url: 'https://example.org/math',
    name: 'Конспект',
    category: 'Теория',
  });
  await page.goto(boardUrl);
  await waitSaved(page);
  await draw(page);
  await waitSaved(page);
  const objects = (await snapshot(page)).objects;
  const link = await createLink(page, 'edit'),
    guestContext = await browser.newContext();
  try {
    const guest = await redeem(guestContext, link);
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    const dlg = page.getByRole('dialog');
    await guest.getByRole('button', { name: 'Действия с доской' }).click();
    await expect(guest.getByRole('button', { name: 'Удалить доску', exact: true })).toHaveCount(0);
    expect(
      (
        await guest.request.delete(base + '/api' + boardUrl, { headers, data: { name: 'Медианы' } })
      ).status(),
    ).toBe(401);
    expect(
      (
        await page.request.delete(base + '/api' + folderUrl, { headers, data: { name: 'Другая папка' } })
      ).status(),
    ).toBe(409);
    await btn('Действия с доской').click();
    await btn('Удалить доску').click();
    await expect(dlg).toContainText('Медианы');
    await dlg.getByRole('button', { name: 'Отмена', exact: true }).click();
    expect((await snapshot(page)).objects).toEqual(objects);
    await page.goto(folderUrl);
    await btn('Удалить доску «Высоты»').click();
    await dlg.getByRole('button', { name: 'Переместить в корзину' }).click();
    await expect(btn('Удалить доску «Высоты»')).toHaveCount(0);
    await btn('Действия с папкой').click();
    await btn('Удалить папку').click();
    const accept = dlg.getByRole('button', { name: 'Переместить в корзину' });
    const confirmName = dlg.getByLabel('Введите название папки для подтверждения');
    await expect(accept).toBeDisabled();
    await confirmName.fill('Ирин');
    await expect(accept).toBeDisabled();
    await confirmName.fill('Ученица Ирина');
    await accept.click();
    await expect(page).toHaveURL(base + '/folders');
    await expect(guest.getByRole('img', { name: 'Интерактивная доска' })).toHaveCount(0, {
      timeout: 12000,
    });
    expect((await guest.request.get(base + '/api' + boardUrl)).status()).toBe(410);
    const granted = await guest.request.get(base + '/api/workspace');
    expect((await granted.json()).boards.some((b: { id: string }) => b.id === session.id)).toBe(false);
    const sharePath = new URL(link).pathname;
    expect((await guest.request.get(base + '/api' + sharePath)).status()).toBe(404);
    await btn('Корзина').click();
    await page.reload();
    await expect(btn('Восстановить «Высоты»')).toHaveCount(0);
    await btn('Восстановить «Ученица Ирина»').click();
    await expect(btn('Восстановить «Высоты»')).toBeVisible();
    const folderState = await (await page.request.get(base + '/api' + folderUrl)).json();
    expect(folderState.boards.map((b: { id: string }) => b.id)).toEqual([session.id]);
    expect(folderState.materials[0].name).toBe('Конспект');
    await guest.reload();
    await expect(guest.getByRole('img', { name: 'Интерактивная доска' })).toBeVisible();
    await btn('Восстановить «Высоты»').click();
    await expect(btn('Восстановить «Высоты»')).toHaveCount(0);
    expect((await page.request.get(base + '/api/boards/' + personal.id)).ok()).toBe(true);
    await page.goto(boardUrl);
    await waitSaved(page);
    expect((await snapshot(page)).objects).toEqual(objects);
  } finally {
    await guestContext.close();
  }
});
test('черновик восстанавливается из корзины без сети на том же устройстве', async ({
  page,
  context,
}) => {
  await page.goto('/');
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  await btn('Создать доску').click();
  await draw(page);
  await waitSaved(page);
  await hasWorker(page);
  const boardUrl = page.url(),
    canvas = page.getByRole('img', { name: 'Интерактивная доска' }),
    description = await canvas.getAttribute('aria-description');
  await context.setOffline(true);
  await btn('Действия с доской').click();
  await btn('Удалить доску').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Переместить в корзину' }).click();
  await expect(page).toHaveURL(base + '/');
  await expect(btn('Без названия')).toHaveCount(0);
  await btn('Корзина').click();
  await page.reload();
  await btn('Восстановить «Без названия»').click();
  await expect(page.getByText('Корзина пуста')).toBeVisible();
  await page.goto(boardUrl);
  await expect(canvas).toHaveAttribute('aria-description', description!);
});

test('офлайн-штрих владельца переживает удаление доски на другом устройстве и восстановление', async ({
  page,
  context,
  browser,
  geometrySession,
}) => {
  await context.addCookies(geometrySession);
  const response = await page.request.post(base + '/api/boards', {
    headers,
    data: { name: 'Черновик схемы' },
  });
  expect(response.ok()).toBe(true);
  const { id, name } = await response.json();
  const url = base + '/api/boards/' + id;
  await page.goto('/boards/' + id);
  await waitSaved(page);
  await hasWorker(page);
  const other = await browser.newContext();
  await other.addCookies(geometrySession);
  try {
    await context.setOffline(true);
    await draw(page);
    await expect(page.getByRole('button', { name: 'Офлайн', exact: true })).toBeVisible();
    const drop = await other.request.delete(url, { headers, data: { name } });
    expect(drop.ok(), await drop.text()).toBe(true);
    await context.setOffline(false);
    await expect(page.getByRole('heading', { name: /Доска в корзине/ })).toBeVisible();
    const recovered = await other.request.post(base + '/api/trash/boards/' + id + '/restore', {
      headers,
      data: {},
    });
    expect(recovered.ok(), await recovered.text()).toBe(true);
    await page.reload();
    await waitSaved(page);
    expect(count((await snapshot(page)).objects, 'pen')).toBe(1);
  } finally {
    await other.close();
  }
});

test('размещение материалов в папке и занятии, кабинет ученика, сдача и отзыв доступа', async ({
  page,
  browser,
  geometrySession,
}) => {
  const teacher = page;
  await teacher.context().addCookies(geometrySession);
  const post = async (path: string, data: object) => {
    const r = await teacher.request.post(base + '/api' + path, { headers, data });
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  const folder = await post('/folders', { name: 'Ученица Анна', subject: 'Геометрия' }),
    board = await post('/folders/' + folder.id + '/boards', { name: 'Окружности' }),
    lesson = (await (await teacher.request.get(base + '/api/boards/' + board.id)).json()).lesson_id;
  const dlg = teacher.getByRole('dialog');
  await teacher.goto('/folders/' + folder.id);
  await teacher.getByRole('button', { name: 'Разместить материал' }).click();
  await dlg.getByLabel('Куда разместить').selectOption('/lessons/' + lesson);
  await dlg.getByLabel('Файл', { exact: true }).setInputFiles([
    {
      name: 'Чертёж.pdf',
      mimeType: 'application/pdf',
      buffer: await readFile('public/examples/quadratic.pdf'),
    },
    { name: 'Ошибка.pdf', mimeType: 'application/pdf', buffer: Buffer.from('invalid pdf') },
    { name: 'Условие.txt', mimeType: 'text/plain', buffer: Buffer.from('Найдите радиус окружности.') },
  ]);
  await dlg.getByLabel('Группа').fill('Практика');
  await dlg.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await expect(dlg.getByRole('alert')).toBeVisible();
  await expect(dlg.locator('li').filter({ hasText: 'Размещён' })).toHaveCount(2);
  await dlg.getByRole('button', { name: 'Повторить загрузку' }).click();
  await expect(dlg.getByRole('alert')).toBeVisible();
  await dlg.getByRole('button', { name: 'Убрать Ошибка.pdf' }).click();
  await dlg.locator('footer').getByRole('button', { name: 'Закрыть' }).click();
  await expect(teacher.getByRole('button', { name: /^Чертёж.pdf/ })).toHaveCount(1);
  await teacher.getByRole('main').evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File(['Личные заметки ученика'], 'Памятка.txt', { type: 'text/plain' }));
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await expect(dlg.getByLabel('Куда разместить')).toHaveValue('/courses/' + folder.id);
  await expect(dlg.getByText('Памятка.txt')).toBeVisible();
  await dlg.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await teacher.getByRole('button', { name: 'Разместить материал' }).click();
  await dlg.getByRole('button', { name: 'Ссылка', exact: true }).click();
  await dlg.getByLabel('Адрес').fill('https://example.org/exercises');
  await dlg.getByLabel('Название').fill('К задачам');
  await dlg.getByRole('button', { name: 'Добавить ссылку' }).click();
  await expect(teacher.getByRole('button', { name: /^К задачам/ })).toBeVisible();

  const replayPayload = {
    request_id: crypto.randomUUID(),
    name: 'Повтор запроса',
    url: 'https://example.org/retry',
  };
  const replay = await Promise.all([
    post('/lessons/' + lesson + '/materials', replayPayload),
    post('/lessons/' + lesson + '/materials', replayPayload),
  ]);
  expect(replay[0].id).toBe(replay[1].id);
  const folderData = await (await teacher.request.get(base + '/api/folders/' + folder.id)).json();
  expect(folderData.materials).toHaveLength(5);
  const pdf = folderData.materials.find((m: { name: string }) => m.name === 'Чертёж.pdf');
  const task = await post('/lessons/' + lesson + '/assignments', {
    name: 'Радиус круга',
    body: 'Диаметр равен 8. Найдите радиус.',
  });
  await teacher.goto('/boards/' + board.id);
  await waitSaved(teacher);
  const pick = async () => {
    await teacher.getByRole('button', { name: 'Открыть материалы' }).click();
    await teacher.getByRole('button', { name: /^Чертёж.pdf/ }).click();
    await dlg.getByRole('button', { name: 'Указать место' }).click();
  };
  await pick();
  await teacher.keyboard.press('Escape');
  const placement = teacher.getByRole('button', { name: 'Разместить материал в этой точке' });
  await expect(placement).toHaveCount(0);
  expect(count((await snapshot(teacher)).objects, 'pdf')).toBe(0);
  await pick();
  await placement.click({ position: { x: 380, y: 230 } });
  await expect.poll(async () => count((await snapshot(teacher)).objects, 'pdf')).toBe(1);
  const object = (await snapshot(teacher)).objects.find((o) => o.value?.kind === 'pdf')!.value!;
  expect(object.x + object.w / 2).toBeCloseTo(380, 0);
  expect(object.y + object.h / 2).toBeCloseTo(230, 0);
  const view = { permission: 'view', audience: 'authenticated' };
  const boardLink = await post('/boards/' + board.id + '/links', view);
  const folderLink = await post('/courses/' + folder.id + '/links', view);
  const recipient = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const student = await recipient.newPage(),
      email = await register(student, 'student', base + '/student');
    await expect(student.getByRole('heading', { name: 'Кабинет ученика' })).toBeVisible();
    const accept = async (token: string) => {
      await student.goto('/student');
      await student.getByRole('button', { name: 'Открыть приглашение' }).click();
      const dialog = student.getByRole('dialog');
      await dialog.getByLabel('Ссылка от преподавателя').fill(base + '/share/' + token);
      await dialog.getByRole('button', { name: 'Открыть', exact: true }).click();
      await student.getByRole('main').getByRole('button', { name: 'Открыть', exact: true }).click();
    };
    await accept(boardLink.token);
    await expect(student).toHaveURL(new RegExp('/boards/' + board.id + '$'));
    const data = async () => (await student.request.get(base + '/api/workspace')).json();
    const narrow = await data();
    expect(narrow.boards.map((b: { id: string }) => b.id)).toEqual([board.id]);
    expect(narrow.materials).toEqual([]);
    expect(narrow.assignments).toEqual([]);
    expect(narrow.folders).toEqual([]);
    expect((await student.request.get(base + '/api/materials/' + pdf.id + '/file')).status()).toBe(403);
    expect(
      (await student.request.get(base + '/api/materials/' + pdf.id + '/file?board=' + board.id)).ok(),
    ).toBe(true);
    await accept(folderLink.token);
    await expect(student).toHaveURL(new RegExp('/folders/' + folder.id + '$'));
    await student.getByRole('button', { name: 'Мой кабинет', exact: true }).click();
    await student.getByRole('button', { name: /^Материалы/ }).click();
    await student.getByLabel('Поиск материалов').fill('Практика');
    await expect(student.getByRole('button', { name: /^Памятка.txt/ })).toHaveCount(0);
    await student.getByRole('button', { name: /^Чертёж.pdf/ }).click();
    await expect(student.getByRole('img', { name: 'Страница PDF 1' })).toBeVisible();
    const downloaded = student.waitForEvent('download');
    await student.getByRole('link', { name: 'Скачать' }).click();
    expect((await downloaded).suggestedFilename()).toBe('Чертёж.pdf');
    await student.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click();
    await hasWorker(student);
    await recipient.setOffline(true);
    try {
      await student.reload();
      await student.getByRole('button', { name: /^Чертёж.pdf/ }).click();
      await expect(student.getByRole('img', { name: 'Страница PDF 1' })).toBeVisible();
      await student.getByRole('dialog').getByRole('button', { name: 'Далее' }).click();
      await expect(student.getByRole('img', { name: 'Страница PDF 2' })).toBeVisible();
      await student.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).click();
    } finally {
      await recipient.setOffline(false);
    }
    expect(
      (
        await student.request.post(base + '/api/lessons/' + lesson + '/materials', {
          headers,
          data: { url: 'https://example.org', name: 'Файл' },
        })
      ).status(),
    ).toBe(403);
    await student.getByRole('button', { name: /^Задания/ }).click();
    await student.getByRole('button', { name: /Радиус круга/ }).click();
    await student.getByLabel('Ваш ответ').fill('4 см');
    await student.getByRole('button', { name: 'Отправить ответ' }).click();
    await expect(student.getByRole('button', { name: /Радиус круга.*Ответ отправлен/ })).toBeVisible();
    await teacher.goto('/lessons/' + lesson);
    await teacher.getByRole('button', { name: 'Домашние задания' }).click();
    await teacher.getByRole('button', { name: /Радиус круга/ }).click();
    await dlg.getByRole('button', { name: 'Посмотреть ответы' }).click();
    await expect(dlg.getByText('4 см', { exact: true })).toBeVisible();
    await student.getByRole('button', { name: 'Профиль', exact: true }).click();
    await student.getByRole('button', { name: 'Выйти', exact: true }).click();
    await expect
      .poll(async () => (await (await student.request.get(base + '/api/auth/me')).json()).id)
      .toBeUndefined();
    await student.goto('/student');
    await student.getByRole('button', { name: 'Войти в кабинет' }).click();
    await student.getByRole('dialog').getByLabel('Email').fill(email);
    await student.getByRole('dialog').getByLabel('Пароль').fill('board-example-password-678');
    await student.getByRole('dialog').getByRole('button', { name: 'Войти', exact: true }).click();
    await student.getByRole('button', { name: /^Задания/ }).click();
    await expect(student.getByRole('button', { name: /Радиус круга.*Ответ отправлен/ })).toBeVisible();
    const revoked = await teacher.request.patch(base + '/api/links/' + folderLink.id, {
      headers,
      data: { ...view, revoked: true },
    });
    expect(revoked.ok(), await revoked.text()).toBe(true);
    await student.getByRole('button', { name: 'Обновить кабинет' }).click();
    await expect(student.getByText('Заданий пока нет')).toBeVisible();
    expect((await data()).materials).toHaveLength(0);
    expect(
      (
        await student.request.put(base + '/api/assignments/' + task.id + '/submission', {
          headers,
          data: { body: 'Нет доступа' },
        })
      ).status(),
    ).toBe(403);
  } finally {
    await recipient.close();
  }
});

test('преподаватель выбирает ученика для новой и существующей папки, меняет доступ и переназначает её', { tag: '@ip' }, async ({
  page,
  browser,
  geometrySession,
}) => {
  await page.context().addCookies(geometrySession);
  const firstContext = await browser.newContext(),
    secondContext = await browser.newContext();
  try {
    const first = await firstContext.newPage(),
      second = await secondContext.newPage();
    const firstEmail = await register(first, 'student', base + '/student'),
      secondEmail = await register(second, 'student');
    const profile = async (p: Page) => (await p.request.get(base + '/api/auth/me')).json();
    const one = await profile(first),
      two = await profile(second),
      owner = await profile(page);
    const post = async (path: string, data: object) => {
      const res = await page.request.post(base + '/api' + path, { headers, data });
      expect(res.ok(), await res.text()).toBe(true);
      return res.json();
    };
    const directory = async (q: string) =>
      (await page.request.get(base + '/api/folder-students', { params: { q } })).json() as Promise<
        { id: string; email: string }[]
      >;
    expect((await directory(firstEmail.slice(0, -5))).map((u) => u.id)).not.toContain(one.id);
    expect((await directory('student-')).map((u) => u.id)).not.toContain(one.id);
    expect(await directory(owner.email)).toEqual([]);
    expect((await first.request.get(base + '/api/folder-students')).status()).toBe(403);
    expect(
      (
        await page.request.post(base + '/api/folders', {
          headers,
          data: { name: 'Не создавать', student_id: owner.id },
        })
      ).status(),
    ).toBe(400);
    await page.goto('/folders');
    await page.getByRole('button', { name: 'Новая папка', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const pick = async (email: string) => {
      await dialog.getByRole('searchbox', { name: 'Выберите ученика' }).fill(email.toUpperCase());
      await dialog.getByRole('button').filter({ hasText: email }).click();
    };
    await expect(dialog.getByRole('searchbox', { name: 'Выберите ученика' })).toBeFocused();
    await expect(dialog.getByRole('button', { name: 'Создать папку' })).toBeDisabled();
    await pick(firstEmail);
    await expect(dialog.getByLabel('Название папки')).toHaveValue(one.name);
    const name = 'Персональное занятие';
    await dialog.getByLabel('Название папки').fill(name);
    await dialog.getByRole('button', { name: 'Создать папку' }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    const folder = page.url().split('/').pop()!;
    expect((await directory('student-')).map((u) => u.id)).toContain(one.id);
    expect((await directory('student-')).map((u) => u.id)).not.toContain(two.id);
    const key = '/api/folders/' + folder,
      folderURL = base + key;
    const teacherFolder = await (await page.request.get(folderURL)).json();
    expect(teacherFolder.student.id).toBe(one.id);
    expect((await second.request.get(folderURL)).status()).toBe(403);
    expect(
      (await first.request.patch(folderURL, { headers, data: { name, student_id: two.id } })).status(),
    ).toBe(403);
    const file = await page.request.post(base + '/api/courses/' + folder + '/materials', {
      headers,
      multipart: {
        file: { name: 'План.txt', mimeType: 'text/plain', buffer: Buffer.from('План занятия') },
      },
    });
    expect(file.ok(), await file.text()).toBe(true);
    const fileURL = base + '/api/materials/' + (await file.json()).id + '/file';
    const board = (await post('/folders/' + folder + '/boards', { name: 'Теорема Пифагора' })).id;
    const task = await post('/lessons/' + teacherFolder.homework_lesson_id + '/assignments', {
      name: 'Найти гипотенузу',
      body: 'Катеты равны 3 и 4.',
    });
    await first.goto('/student');
    await first.getByRole('button', { name: new RegExp(name + ' Папка') }).click();
    await expect(first.getByRole('heading', { name, exact: true })).toBeVisible();
    expect((await (await first.request.get(folderURL)).json()).student).toBeNull();
    expect((await first.request.get(fileURL)).ok()).toBe(true);
    expect((await second.request.get(fileURL)).status()).toBe(403);
    const revisions = base + '/api/boards/' + board + '/operations';
    const edit = () =>
      first.request.post(revisions, {
        headers,
        data: {
          id: crypto.randomUUID(),
          objectId: crypto.randomUUID(),
          base: 0,
          value: { kind: 'text', page: 'main', x: 0, y: 0, w: 150, h: 64, text: 'Ответ ученика' },
        },
      });
    expect((await edit()).status()).toBe(403);
    expect(await (await first.request.get(base + '/api/notifications')).json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ body: 'Найти гипотенузу' })]),
    );
    expect(
      (
        await first.request.put(base + '/api/assignments/' + task.id + '/submission', {
          headers,
          data: { body: '5' },
        })
      ).ok(),
    ).toBe(true);
    await first.goto('/boards/' + board);
    await expect(first.getByRole('img', { name: 'Интерактивная доска' })).toBeVisible();
    const settings = async () => {
      await page.getByRole('button', { name: 'Действия с папкой' }).click();
      await page.getByRole('button', { name: 'Настройки папки' }).click();
    };
    await settings();
    await dialog.getByLabel('Доступ к доскам').selectOption('edit');
    await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(first.getByRole('button', { name: 'Перо (P)', exact: true })).toBeVisible();
    expect((await edit()).ok()).toBe(true);
    await settings();
    await dialog.getByRole('button', { name: 'Сменить' }).click();
    await pick(secondEmail);
    await expect(dialog.getByLabel('Доступ к доскам')).toHaveValue('view');
    await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(first.getByRole('heading', { name: 'Недостаточно прав' })).toBeVisible();
    expect((await first.request.get(fileURL)).status()).toBe(403);
    expect((await second.request.get(fileURL)).ok()).toBe(true);
    expect((await (await second.request.get(folderURL)).json()).assignments[0].submission).toBeNull();
    expect(
      (
        await page.request.patch(folderURL, {
          headers,
          data: { name, student_id: one.id, previous_student_id: one.id },
        })
      ).status(),
    ).toBe(409);
    const other = await post('/folders', { name: 'Папка до регистрации' });
    await page.goto('/folders/' + other.id);
    await page.getByRole('button', { name: 'Выбрать ученика', exact: true }).click();
    await dialog.getByRole('button').filter({ hasText: secondEmail }).click();
    await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await second.goto('/student');
    await expect(second.getByRole('button', { name: /Папка до регистрации Папка/ })).toBeVisible();
    await settings();
    await dialog.getByRole('button', { name: 'Сменить' }).click();
    await dialog.getByRole('button', { name: 'Снять назначение' }).click();
    await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect
      .poll(async () => (await second.request.get(base + '/api/folders/' + other.id)).status())
      .toBe(403);
    expect((await second.request.get(folderURL)).ok()).toBe(true);
  } finally {
    await firstContext.close();
    await secondContext.close();
  }
});

test('совместный урок по ссылке с регистрацией ученика и правками в обе стороны', { tag: '@ip' }, async ({
  page, browser, geometrySession,
}) => {
  await page.context().addCookies(geometrySession);
  await page.goto('/');
  await page.getByRole('button', { name: 'Создать доску', exact: true }).click();
  await expect(page).toHaveURL(/\/boards\/[a-f0-9-]+$/);
  await page.getByRole('button', { name: 'Поделиться', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Пригласить ученика на доску' }).click();
  const link = dialog.getByRole('link', { name: 'Открыть ссылку' });
  await expect(link).toHaveAttribute('href', /\/share\//);
  const url = new URL((await link.getAttribute('href'))!, base).href;
  if (!(await page.evaluate(() => !!navigator.clipboard))) {
    await expect(dialog.getByLabel('Адрес для копирования')).toHaveValue(url);
  }
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
  const studentContext = await browser.newContext();
  try {
    const student = await studentContext.newPage();
    await student.goto(url);
    await student.getByRole('button', { name: 'Войти для доступа' }).click();
    const login = student.getByRole('dialog');
    await login.getByRole('button', { name: 'Создать аккаунт' }).click();
    await expect(login.locator('input')).toHaveCount(2);
    await login.getByLabel('Email').fill('participant-' + crypto.randomUUID() + '@example.test');
    await login.getByLabel('Пароль').fill(testPassword);
    await login.getByRole('button', { name: 'Зарегистрироваться' }).click();
    await student.getByRole('button', { name: 'Открыть', exact: true }).click();
    await expect(student).toHaveURL(page.url());
    expect((await (await student.request.get(base + '/api/auth/me')).json())).toMatchObject({
      role: 'student', email_verified: false,
    });
    const canvas = (p: Page) => p.getByRole('img', { name: 'Интерактивная доска' });
    await draw(page);
    await expect(canvas(student)).toHaveAttribute('aria-description', 'Объектов на странице: 1');
    await draw(student);
    await expect(canvas(page)).toHaveAttribute('aria-description', 'Объектов на странице: 2');
    await student.reload();
    await expect(canvas(student)).toHaveAttribute('aria-description', 'Объектов на странице: 2');
    expect((await snapshot(student)).permission).toBe('edit');
  } finally {
    await studentContext.close();
  }
});

test('публичная регистрация выдаёт только роль ученика, запуск сохраняет ранее созданные аккаунты', async ({ request }) => {
  const email = 'roles-' + crypto.randomUUID() + '@example.test';
  const register = (role?: string) => request.post(base + '/api/auth/register', {
    headers, data: { email, password: testPassword, role },
  });
  for (const role of ['admin', 'teacher']) expect((await register(role)).status()).toBe(403);
  const student = await register();
  expect(student.ok()).toBe(true);
  expect(await student.json()).toMatchObject({ email, role: 'student' });
  expect(() => provisionTestTeacher(email)).toThrow();
  expect((await (await request.get(base + '/api/auth/me')).json()).role).toBe('student');

  const teacher = 'provision-' + crypto.randomUUID() + '@example.test';
  provisionTestTeacher(teacher);
  provisionTestTeacher(teacher, 'ignored-replacement-password');
  const login = await request.post(base + '/api/auth/login', {
    headers, data: { email: teacher, password: testPassword },
  });
  expect(login.ok()).toBe(true);
  expect(await login.json()).toMatchObject({ email: teacher, role: 'teacher' });
});
