import { test, expect } from "@playwright/test";

test("reviewed shell stays compact and funding controls share geometry", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".capital-portrait")).toBeVisible();
  for (const name of [
    "Меню рабочего пространства",
    "Уведомления",
    "Поиск по рабочему пространству",
  ])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );
  await expect(page.locator(".workspace-bar,.header-date")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Новая сделка", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Настройки", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Период портфеля" }),
  ).toContainText("24 ч");
  const header = await page.locator(".topbar").boundingBox(),
    title = await page
      .getByRole("heading", { name: "Обзор", exact: true })
      .boundingBox();
  expect(title!.y - header!.y - header!.height).toBeLessThan(40);
  await page.goto("/funding");
  const typography = await page
    .locator(".summary-card > strong")
    .first()
    .evaluate((el) => ({
      metric: getComputedStyle(el).fontSize,
      digits: getComputedStyle(el.querySelector(".counter-digits")!).fontSize,
    }));
  expect(typography.digits).toBe(typography.metric);
  for (const width of [1512, 1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 827 });
    await page.goto("/funding");
    const input = await page
      .getByRole("spinbutton", { name: "Сумма перевода", exact: true })
      .boundingBox();
    const select = await page
      .getByRole("combobox", {
        name: "Способ распределения перевода",
        exact: true,
      })
      .boundingBox();
    expect(Math.abs(input!.height - select!.height)).toBeLessThanOrEqual(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
  }
});

test("financial digits animate on entry and updates while inputs remain editable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    document.addEventListener(
      "animationsstart",
      (event) => {
        if ((event.target as Element)?.closest?.(".capital-total"))
          performance.mark("capital-counter-start");
      },
      true,
    );
  });
  await page.goto("/");
  const digits = page.locator(".capital-total .counter-digits").first();
  await expect(digits).toBeVisible();
  const running = () =>
    digits.evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .some((a) => a.playState === "running"),
    );
  await expect
    .poll(() =>
      page.evaluate(
        () => performance.getEntriesByName("capital-counter-start").length,
      ),
    )
    .toBeGreaterThan(0);
  await expect.poll(running).toBe(false);
  await page.goto("/funding");
  await page
    .getByRole("spinbutton", { name: "Сумма перевода", exact: true })
    .fill("70");
  await expect(page.locator(".funding-total .rolling-number")).toHaveAttribute(
    "data-value",
    "350",
  );
  await expect(
    page.getByRole("spinbutton", { name: "Сумма перевода", exact: true }),
  ).toHaveValue("70");
});

test("shader is ready without compiling WebGL on the page thread", async ({
  page,
}) => {
  await page.addInitScript(
    `const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(...args){if(String(args[0]).includes('webgl'))throw new Error('WebGL must run in worker');return Reflect.apply(original,this,args)};`,
  );
  await page.goto("/");
  await expect(page.locator(".capital-light canvas")).toHaveAttribute(
    "data-shader-state",
    "ready",
  );
  expect(
    await page
      .locator(".capital-portrait")
      .evaluate((el) => getComputedStyle(el).backgroundImage),
  ).toContain("radial-gradient");
});
