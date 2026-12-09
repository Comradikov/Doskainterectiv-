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
  await page.goto("/#all");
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
  await page.getByRole("button", { name: "Действия с файлом План.md" }).click();
  await page.getByTitle("Редактировать", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Название", { exact: true }).fill("Урок.md");
  await dialog.getByLabel("Заметка").fill("повторение программы");
  await dialog.getByLabel("Теги через запятую").fill("Графики, экзамен");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await page.getByTitle("В избранное", { exact: true }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Избранные файлы" })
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
  await page.getByRole("button", { name: "Действия с файлом Урок.md" }).click();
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
  await page
    .getByRole("navigation")
    .getByRole("button", { name: /Все файлы/ })
    .click();
  await expect(
    page.getByRole("button", { name: "Урок.md", exact: true }),
  ).toBeVisible();
});

test("просмотр PDF, перенос и удаление пустой папки на телефоне", async ({
  page,
}) => {
  await account(page.request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#all");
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
  await page
    .getByRole("button", { name: "Действия с файлом example.pdf" })
    .click();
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

async function uploadText(
  request: APIRequestContext,
  name: string,
  text = name,
) {
  const response = await request.post("/api/library/files", {
    headers,
    multipart: {
      file: { name, mimeType: "text/plain", buffer: Buffer.from(text) },
    },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).id as string;
}

test("несколько файлов: выделение, копирование, перенос, корзина и восстановление", async ({
  page,
}) => {
  await account(page.request);
  const folder = await page.request.post("/api/library/folders", {
    headers,
    data: { name: "Ученик" },
  });
  const target = (await folder.json()).id;
  const names = ["01.txt", "02.txt", "03.txt"];
  const originalIds = await Promise.all(
    names.map((name) => uploadText(page.request, name)),
  );
  await page.goto("/#all");
  await page.getByLabel("Сортировка").selectOption("name");
  const select = (name: string) =>
    page.getByRole("checkbox", { name: "Выбрать файл " + name, exact: true });
  await select(names[0]).click();
  await select(names[2]).click({ modifiers: ["Shift"] });
  await expect(
    page.getByRole("group", { name: "Выбранные файлы" }),
  ).toContainText("Выбрано: 3");
  await page.keyboard.press("Control+c");
  await page
    .locator(".folder-grid")
    .getByRole("button", { name: "Ученик" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Ученик", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Control+v");
  for (const name of names) await expect(select(name)).toBeVisible();
  const copies = (
    await (
      await page.request.get("/api/library/files", {
        params: { folder: target, sort: "name" },
      })
    ).json()
  ).items as { id: string; name: string }[];
  expect(copies.map((f) => f.name)).toEqual(names);
  expect(copies.every((f) => !originalIds.includes(f.id))).toBe(true);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "01.txt", exact: true })
    .click({ button: "right" });
  await page.getByRole("button", { name: "Создать копию рядом" }).click();
  await expect(select("01 (копия).txt")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await select("02.txt").click();
  await page.keyboard.press("Control+x");
  const clipboard = page.getByRole("group", { name: "Буфер файлов" });
  await clipboard.getByRole("button", { name: "Выбрать папку…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Папка назначения").selectOption("");
  await dialog
    .getByRole("button", { name: "Переместить", exact: true })
    .click();
  await expect(select("02.txt")).toHaveCount(0);
  await expect(clipboard).toHaveCount(0);
  const all = (await (await page.request.get("/api/library/files")).json())
    .items as { id: string; folder_id: string | null; name: string }[];
  expect(all.find((f) => f.id === copies[1].id)).toMatchObject({
    folder_id: null,
    name: "02 (2).txt",
  });
  await select("03.txt").click();
  await page.keyboard.press("Control+a");
  await expect(
    page.getByRole("group", { name: "Выбранные файлы" }),
  ).toContainText("Выбрано: 3");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Delete");
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(select("03.txt")).toBeChecked();
  await page
    .getByRole("group", { name: "Выбранные файлы" })
    .getByRole("button", { name: "В корзину" })
    .click();
  await dialog
    .getByRole("button", { name: "Переместить", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Пока нет файлов" }),
  ).toBeVisible();
  await page.goto("/#trash");
  await page
    .getByRole("checkbox", { name: "Выбрать все файлы на странице" })
    .check();
  await page
    .getByRole("group", { name: "Выбранные файлы" })
    .getByRole("button", { name: "Восстановить" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Корзина пуста" }),
  ).toBeVisible();
  await page.goto("/#folder/" + target);
  await page.reload();
  await expect(select("01 (копия).txt")).toBeVisible();
  await expect(select("03.txt")).toBeVisible();
});

test("копии независимы, повторная вставка идемпотентна и пакет проверяется целиком", async ({
  request,
  playwright,
}) => {
  await account(request);
  const other = await playwright.request.newContext({ baseURL: origin });
  try {
    await account(other);
    const foreign = await uploadText(other, "Чужой.txt");
    const target = (
      await (
        await other.post("/api/library/folders", {
          headers,
          data: { name: "Чужая папка" },
        })
      ).json()
    ).id;
    const name = "План.txt",
      content = "Свойства треугольника";
    const id = await uploadText(request, name, content);
    const path = "/api/library/files/";
    const catalog = async () =>
      (await request.get("/api/library/folders")).json();
    expect(
      (
        await request.patch(path + id, {
          headers,
          data: { description: "Глава 1", tags: ["Урок"], favorite: true },
        })
      ).ok(),
    ).toBe(true);
    const op = (
      operation: string,
      ids: string[],
      folder = "",
      request_id = randomUUID(),
    ) =>
      request.post("/api/library/operations", {
        headers,
        data: { operation, ids, folder, request_id },
      });
    expect((await op("copy", [id], target)).status()).toBe(404);
    expect((await op("trash", [id, foreign])).status()).toBe(404);
    expect((await op("copy", [id, foreign])).status()).toBe(404);
    expect(await catalog()).toMatchObject({
      count: 1,
      bytes: Buffer.byteLength(content),
    });
    const key = randomUUID();
    const [a, b] = await Promise.all([
      op("copy", [id], "", key),
      op("copy", [id], "", key),
    ]);
    expect(a.ok() && b.ok()).toBe(true);
    const result = await a.json();
    expect(await b.json()).toEqual(result);
    expect((await op("move", [id], "", key)).status()).toBe(409);
    const otherCopies = await Promise.all([op("copy", [id]), op("copy", [id])]);
    for (const response of otherCopies) expect(response.ok()).toBe(true);
    const copies = (
      await (
        await request.get("/api/library/files", {
          params: { q: "треугольника" },
        })
      ).json()
    ).items;
    expect(copies.map((f: { name: string }) => f.name).sort()).toEqual(
      [
        "План.txt",
        "План (копия).txt",
        "План (копия 2).txt",
        "План (копия 3).txt",
      ].sort(),
    );
    const copyId = result.ids[0] as string;
    expect(copies.find((f: { id: string }) => f.id === copyId)).toMatchObject({
      description: "Глава 1",
      tags: ["Урок"],
      favorite: false,
    });
    expect(
      (
        await request.patch(path + copyId, {
          headers,
          data: { name: "Задача.txt", tags: [] },
        })
      ).ok(),
    ).toBe(true);
    expect(
      (
        await (
          await request.get("/api/library/files", { params: { q: "Урок" } })
        ).json()
      ).total,
    ).toBe(3);
    expect((await other.get(path + copyId + "/content")).status()).toBe(404);
    for (const f of copies.filter((f: { id: string }) => f.id !== copyId)) {
      expect((await request.delete(path + f.id, { headers })).ok()).toBe(true);
      expect(
        (await request.delete(path + f.id + "?permanent=1", { headers })).ok(),
      ).toBe(true);
    }
    expect(await catalog()).toMatchObject({
      count: 1,
      bytes: Buffer.byteLength(content),
    });
    expect(await (await request.get(path + copyId + "/content")).text()).toBe(
      content,
    );
    expect((await op("trash", [copyId])).ok()).toBe(true);
    expect(await catalog()).toMatchObject({
      count: 0,
      bytes: Buffer.byteLength(content),
    });
    expect(
      (await request.delete(path + copyId + "?permanent=1", { headers })).ok(),
    ).toBe(true);
    expect(await catalog()).toMatchObject({ count: 0, bytes: 0 });
  } finally {
    await other.dispose();
  }
});

test("перетаскивание на папку переносит выделение, с Ctrl создаёт копию", async ({
  page,
}) => {
  await account(page.request);
  const folder = (
    await (
      await page.request.post("/api/library/folders", {
        headers,
        data: { name: "Разборы" },
      })
    ).json()
  ).id;
  const a = await uploadText(page.request, "а.txt"),
    b = await uploadText(page.request, "б.txt");
  await page.goto("/#all");
  const target = page
    .locator(".folder-grid")
    .getByRole("button", { name: "Разборы" });
  const file = page.getByRole("button", { name: "а.txt", exact: true });
  await page.getByLabel("Выбрать все файлы на странице").check();
  const completed = () =>
    page.waitForResponse(
      (r) =>
        r.url().endsWith("/library/operations") &&
        r.request().method() === "POST",
    );
  const moved = completed();
  await file.dragTo(target);
  expect((await moved).ok()).toBe(true);
  const contents = async () =>
    (
      await (
        await page.request.get("/api/library/files", { params: { folder } })
      ).json()
    ).items as { id: string; name: string }[];
  expect((await contents()).map((f) => f.id).sort()).toEqual([a, b].sort());
  await expect(
    page.getByRole("group", { name: "Выбранные файлы" }),
  ).toHaveCount(0);
  const copied = completed();
  await page.keyboard.down("Control");
  try {
    await file.dragTo(target);
  } finally {
    await page.keyboard.up("Control");
  }
  expect((await copied).ok()).toBe(true);
  expect((await contents()).map((f) => f.name)).toContain("а (копия).txt");
  const uploaded = page.waitForResponse(
    (r) =>
      r.url().endsWith("/library/files") && r.request().method() === "POST",
  );
  await target.evaluate((el) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(
      new File(["новый материал"], "заметка.txt", { type: "text/plain" }),
    );
    el.dispatchEvent(
      new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }),
    );
  });
  expect((await uploaded).ok()).toBe(true);
  expect((await contents()).map((f) => f.name)).toContain("заметка.txt");
});
