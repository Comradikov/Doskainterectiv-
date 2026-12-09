import {
  expect,
  test,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { randomUUID } from "node:crypto";

const origin = process.env.LIBRARY_TEST_URL || "http://127.0.0.1:8091";
const headers = { Origin: origin };
const password = () => randomUUID();
async function account(request: APIRequestContext) {
  const response = await request.post("/api/auth/register", {
    headers,
    data: {
      email: randomUUID() + "@example.org",
      password: password(),
      name: "Читатель",
    },
  });
  expect(response.ok()).toBeTruthy();
}
async function createFolder(page: Page, name: string) {
  await page.getByRole("button", { name: "Новая папка", exact: true }).click();
  await page.getByLabel("Название папки").fill(name);
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .locator(".folder-grid")
    .getByRole("button", { name, exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name, exact: true }),
  ).toBeVisible();
}
test("личная база знаний от регистрации до восстановления файла", async ({
  page,
}) => {
  const email = randomUUID() + "@example.org",
    pw = password();
  await page.goto("/");
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await page.getByLabel("Имя", { exact: true }).fill("Репетитор");
  await page.getByLabel("Почта").fill(email);
  await page.getByLabel("Пароль").fill(pw);
  await page.getByRole("button", { name: "Зарегистрироваться" }).click();
  await createFolder(page, "Предметы");
  await createFolder(page, "Алгебра");
  const input = page.getByLabel("Выбрать файлы для загрузки");
  await input.setInputFiles({
    name: "План.md",
    mimeType: "text/plain",
    buffer: Buffer.from("корни квадратного уравнения"),
  });
  await page.getByTitle("Редактировать", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Название", { exact: true }).fill("Урок.md");
  await dialog.getByLabel("Заметка").fill("повторение программы");
  await dialog.getByLabel("Теги через запятую").fill("Графики, экзамен");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await page.getByTitle("В избранное", { exact: true }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Избранное" })
    .click();
  await expect(
    page.getByRole("button", { name: "Урок.md", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Поиск файлов").fill("квадратного");
  await page.getByRole("button", { name: "Урок.md", exact: true }).click();
  await expect(dialog.locator("pre")).toHaveText("корни квадратного уравнения");
  await expect(dialog.getByText("повторение программы")).toBeVisible();
  await dialog.getByRole("button", { name: "Закрыть" }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Урок.md", exact: true }),
  ).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await page.getByTitle("Скачать", { exact: true }).click();
  expect((await downloaded).suggestedFilename()).toBe("Урок.md");
  await page.getByTitle("В корзину", { exact: true }).click();
  await dialog.getByRole("button", { name: "Переместить" }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Корзина" })
    .click();
  await page.getByTitle("Восстановить", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Корзина пуста" }),
  ).toBeVisible();
  await page.getByTitle("Выйти", { exact: true }).click();
  await page.getByLabel("Почта").fill(email);
  await page.getByLabel("Пароль").fill(pw);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Урок.md", exact: true }),
  ).toBeVisible();
});

test("просмотр PDF, перенос и удаление пустой папки на телефоне", async ({
  page,
}) => {
  await account(page.request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await createFolder(page, "Архив");
  await page
    .getByLabel("Выбрать файлы для загрузки")
    .setInputFiles("tests/fixtures/example.pdf");
  await page.getByRole("button", { name: "example.pdf", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect
    .poll(() =>
      dialog.locator("canvas").evaluate((c) => (c as HTMLCanvasElement).width),
    )
    .toBeGreaterThan(300);
  await dialog.getByRole("button", { name: "Закрыть" }).click();
  await page
    .getByRole("button", { name: "Удалить папку", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("пустую папку");
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await page.getByTitle("Редактировать").click();
  await dialog
    .getByRole("combobox", { name: "Папка", exact: true })
    .selectOption("");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(
    page.getByRole("heading", { name: "Пока нет файлов" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Удалить папку", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Все файлы" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "example.pdf", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("файлы и папки изолированы, удаление в два шага", async ({
  request,
  playwright,
}) => {
  await account(request);
  const other = await playwright.request.newContext({ baseURL: origin });
  try {
    expect((await other.get("/api/library/files")).status()).toBe(401);
    await account(other);
    const f = await request.post("/api/library/folders", {
      headers,
      data: { name: "Материалы" },
    });
    expect(f.ok()).toBeTruthy();
    const folder = (await f.json()).id;
    const upload = await request.post("/api/library/files", {
      headers,
      multipart: {
        folder,
        file: {
          name: "notes.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("Геометрия и графики"),
        },
      },
    });
    expect(upload.ok()).toBeTruthy();
    const file = "/api/library/files/" + (await upload.json()).id;
    const matches = await request.get("/api/library/files", {
      params: { q: "ГЕОМЕТРИЯ" },
    });
    expect(matches.ok()).toBeTruthy();
    expect((await matches.json()).total).toBe(1);
    const range = await request.get(file + "/content", {
      headers: { Range: "bytes=0-9" },
    });
    expect(range.status()).toBe(206);
    expect((await range.body()).length).toBe(10);
    expect((await other.get(file + "/content")).status()).toBe(404);
    expect(
      (await other.patch(file, { headers, data: { name: "другое" } })).status(),
    ).toBe(404);
    expect(
      (
        await other.post("/api/library/files", {
          headers,
          multipart: {
            folder,
            file: {
              name: "x.txt",
              mimeType: "text/plain",
              buffer: Buffer.from("x"),
            },
          },
        })
      ).status(),
    ).toBe(404);
    expect((await other.get("/api/library/files")).ok()).toBeTruthy();
    expect((await (await other.get("/api/library/files")).json()).total).toBe(
      0,
    );
    expect(
      (await request.delete(file + "?permanent=1", { headers })).status(),
    ).toBe(404);
    expect((await request.delete(file, { headers })).ok()).toBeTruthy();
    expect((await request.get(file + "/content")).status()).toBe(404);
    expect(
      (await request.delete(file + "?permanent=1", { headers })).ok(),
    ).toBeTruthy();
    expect((await request.post(file + "/restore", { headers })).status()).toBe(
      404,
    );
    expect((await request.get("/api/workspace")).status()).toBe(404);
  } finally {
    await other.dispose();
  }
});
