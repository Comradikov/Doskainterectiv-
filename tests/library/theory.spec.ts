import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
const origin = process.env.LIBRARY_TEST_URL || "http://127.0.0.1:8091";
const headers = { Origin: origin };
async function account(request: APIRequestContext) {
  const r = await request.post("/api/auth/register", {
    headers,
    data: {
      email: randomUUID() + "@example.org",
      password: randomUUID(),
      name: "Репетитор",
    },
  });
  expect(r.status()).toBe(200);
}

test("авторская теория от черновика до показа на уроке и варианта для ученика", async ({
  page,
}) => {
  await account(page.request);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Моя теория", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Написать конспект/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Название", { exact: true })
    .fill("Как раскрывать скобки");
  await dialog.getByLabel("Предмет", { exact: true }).fill("Алгебра");
  await dialog.getByLabel("Класс или уровень").fill("7 класс");
  await dialog
    .getByLabel("Объяснение")
    .fill("Распределительный закон умножения");
  await dialog.getByRole("button", { name: "Добавить пример" }).click();
  await dialog.getByLabel("Пример", { exact: true }).fill("2(x + 3) = 2x + 6");
  await dialog.getByRole("button", { name: "Добавить задание" }).click();
  await dialog
    .getByLabel("Задание", { exact: true })
    .fill("Раскройте скобки в 3(x + 7)");
  await dialog.getByLabel("Решение", { exact: true }).fill("3x + 21");
  await page.evaluate(() => {
    location.hash = "all";
  });
  await dialog.getByRole("button", { name: "Продолжить писать" }).click();
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await dialog.getByRole("button", { name: "Продолжить писать" }).click();
  await dialog.getByRole("button", { name: "Сохранить конспект" }).click();
  await expect(
    page.getByRole("heading", { name: "Как раскрывать скобки" }),
  ).toBeVisible();
  const original = page.url();
  await page.reload();
  await page.getByRole("button", { name: "Показать решение" }).click();
  await page.getByRole("button", { name: "Показать на уроке" }).click();
  await expect(page.getByRole("navigation")).toBeHidden();
  await expect(page.getByText("3x + 21", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Показать решение" }).click();
  await expect(page.getByText("3x + 21", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Создать вариант" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Создать вариант" }).click();
  await dialog.getByLabel("Название", { exact: true }).fill("Скобки для Иры");
  await dialog
    .getByRole("textbox", { name: "Задание", exact: true })
    .fill("4(y + 2)");
  await dialog.getByRole("button", { name: "Сохранить конспект" }).click();
  await expect(
    page.getByRole("heading", { name: "Скобки для Иры" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "В архив", exact: true }).click();
  await dialog.getByRole("button", { name: "В архив", exact: true }).click();
  await page.getByRole("link", { name: /Скобки для Иры/ }).click();
  await page.getByRole("button", { name: "Восстановить", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Восстановить", exact: true })
    .click();
  await page.getByLabel("Фильтр по предмету").selectOption("Алгебра");
  await page.getByLabel("Поиск по теории").fill("распределительный");
  await expect(page.locator(".note-row")).toHaveCount(2);
  await page.goto(original);
  await expect(page.getByText("Раскройте скобки в 3(x + 7)")).toBeVisible();
});

test("репетитор импортирует готовую подборку с телефона и использует её файлы повторно", async ({
  page,
}) => {
  await account(page.request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: /Из готовых файлов/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Выбрать готовую теорию").setInputFiles([
    {
      name: "Закон_Ома.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("I = U / R"),
    },
    {
      name: "Схемы.pdf",
      mimeType: "application/pdf",
      buffer: await import("node:fs/promises").then((fs) =>
        fs.readFile("tests/fixtures/example.pdf"),
      ),
    },
  ]);
  await dialog.getByLabel("Предмет", { exact: true }).fill("Физика");
  await dialog.getByLabel("Класс или уровень").fill("8 класс");
  await dialog.getByRole("button", { name: "Добавить в мою теорию" }).click();
  await expect(page.locator(".note-row")).toHaveCount(2);
  await page.getByRole("link", { name: /Схемы/ }).click();
  await expect
    .poll(() =>
      page
        .locator(".inline-material canvas")
        .evaluate((c) => (c as HTMLCanvasElement).width),
    )
    .toBeGreaterThan(100);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const usage = async () =>
    (await (await page.request.get("/api/library/folders")).json())
      .bytes as number;
  const before = await usage();
  await page.getByRole("button", { name: "К конспектам" }).click();
  await page.getByRole("button", { name: "Новый конспект" }).click();
  await dialog
    .getByLabel("Название", { exact: true })
    .fill("Повторение к контрольной");
  await dialog.getByRole("button", { name: "Из библиотеки" }).click();
  await dialog.getByLabel("Найти файл в библиотеке").fill("Закон");
  await dialog.getByRole("button", { name: /Закон_Ома.txt/ }).click();
  await dialog.getByRole("button", { name: "Сохранить конспект" }).click();
  await expect(page.getByText("I = U / R", { exact: true })).toBeVisible();
  expect(await usage()).toBe(before);
  await page.getByRole("button", { name: "Открыть меню" }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Все файлы" })
    .click();
  await page.getByLabel("Выбрать все файлы на странице").check();
  await page.getByRole("button", { name: "В мою теорию" }).click();
  await dialog.getByLabel("Предмет", { exact: true }).fill("Повторение");
  await dialog.getByRole("button", { name: "Добавить в мою теорию" }).click();
  await page.getByLabel("Фильтр по предмету").selectOption("Повторение");
  await expect(page.locator(".note-row")).toHaveCount(2);
  expect(await usage()).toBe(before);
});

test("автор, вложения и параллельные правки защищены на сервере", async ({
  request,
  playwright,
}) => {
  await account(request);
  const other = await playwright.request.newContext({ baseURL: origin });
  await account(other);
  try {
    const file = await request.post("/api/library/files", {
      headers,
      multipart: {
        file: {
          name: "тест.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("материал"),
        },
      },
    });
    const id = (await file.json()).id;
    const payload = { title: "Черновик", body: "Объяснение", files: [id] };
    expect(
      (await other.post("/api/theory", { headers, data: payload })).status(),
    ).toBe(404);
    const r = await request.post("/api/theory", { headers, data: payload });
    expect(r.status()).toBe(200);
    const { id: note, version } = await r.json();
    const path = "/api/theory/" + note;
    expect((await other.get(path)).status()).toBe(404);
    expect(
      (
        await other.put(path, { headers, data: { ...payload, version } })
      ).status(),
    ).toBe(404);
    expect((await other.get("/api/library/files/" + id)).status()).toBe(404);
    expect(
      (
        await request.put(path, {
          headers,
          data: { ...payload, title: "Исправлено", version },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await request.put(path, { headers, data: { ...payload, version } })
      ).status(),
    ).toBe(409);
    const batch = { request_id: randomUUID(), files: [id], subject: "Предмет" };
    const [a, b] = await Promise.all([
      request.post("/api/theory/import", { headers, data: batch }),
      request.post("/api/theory/import", { headers, data: batch }),
    ]);
    expect(a.status()).toBe(200);
    expect(await a.json()).toEqual(await b.json());
    expect(
      (
        await request.post("/api/theory/import", {
          headers,
          data: { ...batch, level: "10" },
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await request.post("/api/theory/import", {
          headers,
          data: {
            ...batch,
            files: [id, randomUUID()],
            request_id: randomUUID(),
          },
        })
      ).status(),
    ).toBe(404);
    expect((await (await request.get("/api/theory")).json()).total).toBe(2);
    await request.delete("/api/library/files/" + id, { headers });
    const trashed = await (await request.get(path)).json();
    expect(trashed.files[0].trashed_at).toBeTruthy();
    expect(
      (
        await request.put(path, {
          headers,
          data: { ...payload, version: trashed.version },
        })
      ).status(),
    ).toBe(200);
    expect(
      (await request.post("/api/theory", { headers, data: payload })).status(),
    ).toBe(404);
    await request.delete("/api/library/files/" + id + "?permanent=1", {
      headers,
    });
    expect((await (await request.get(path)).json()).files).toEqual([]);
    expect((await (await other.get("/api/theory")).json()).total).toBe(0);
  } finally {
    await other.dispose();
  }
});
