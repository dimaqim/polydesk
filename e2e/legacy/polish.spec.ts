import { test, expect } from "@playwright/test";
import { ru } from "../../src/lib/locale";

for (const theme of ["light", "dark"]) {
  test(`ambient background and summary cards share the ${theme} theme`, async ({
    page,
  }) => {
    await page.addInitScript(
      (theme) => localStorage.setItem("theme", theme),
      theme,
    );
    await page.goto("/wallets");
    const background = page.locator(".site-background canvas");
    await expect(background).toHaveAttribute("data-shader-state", "ready");
    await expect(background).toHaveAttribute("data-shader-theme", theme);
    expect(
      await background.evaluate((canvas) => {
        (canvas as HTMLCanvasElement).dataset.persistenceCheck = "same-canvas";
        return (
          (canvas as HTMLCanvasElement).width *
          (canvas as HTMLCanvasElement).height
        );
      }),
    ).toBeLessThan(242000);
    for (const path of ["wallets", "orders", "positions", "funding"]) {
      await page
        .locator(".desktop-nav")
        .getByRole("link", {
          name: ru(path[0].toUpperCase() + path.slice(1)),
          exact: true,
        })
        .click();
      await expect(page.locator(".summary-card").first()).toBeVisible();
      await expect(background).toHaveAttribute(
        "data-persistence-check",
        "same-canvas",
      );
      const cards = await page.locator(".summary-card").evaluateAll((cards) =>
        cards.map((card) => {
          const bounds = card.getBoundingClientRect();
          const digits = card.querySelector("strong .counter-digits")!;
          return {
            top: bounds.top,
            bottom: bounds.bottom,
            font: getComputedStyle(digits).fontSize,
            expected: getComputedStyle(card.querySelector("strong")!).fontSize,
          };
        }),
      );
      expect(new Set(cards.map((c) => c.top)).size).toBe(1);
      expect(new Set(cards.map((c) => c.bottom)).size).toBe(1);
      expect(cards.every((c) => c.font === c.expected)).toBe(true);
    }
    await page
      .getByRole("button", { name: ru("Toggle theme"), exact: true })
      .click();
    await expect(background).toHaveAttribute(
      "data-shader-theme",
      theme === "dark" ? "light" : "dark",
    );
    await expect(background).toHaveAttribute("data-shader-state", "ready");
    await expect(page.locator(".site-background")).toHaveCSS(
      "pointer-events",
      "none",
    );
  });
}

test("overview follows every wallet and cross-tab financial changes", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const rows = page.locator(".wallet-performance tbody tr");
  await expect(rows.first()).toBeVisible();
  const count = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("polydesk.workspace.v1")!).wallets.length,
  );
  await expect(rows).toHaveCount(count);
  const equity = page.locator(".capital-total .rolling-number").first();
  const before = Number(await equity.getAttribute("data-value"));
  const other = await context.newPage();
  await other.goto("/wallets");
  await other
    .getByRole("button", { name: ru("Add demo wallet"), exact: true })
    .click();
  await expect(rows).toHaveCount(count + 1);
  await other.evaluate(() => {
    const key = "polydesk.workspace.v1";
    const state = JSON.parse(localStorage.getItem(key)!);
    state.wallets[0].cash += 125;
    state.wallets[0].name = "Обновлённый кошелёк";
    localStorage.setItem(key, JSON.stringify(state));
  });
  await expect(rows.first().locator(".wallet-cell")).toBeVisible();
  await expect(equity).toHaveAttribute(
    "data-value",
    String(Number((before + 125).toFixed(2))),
  );
  // The current chart headline must match current portfolio equity, not an old snapshot.
  await expect(
    page.locator(".performance-context .rolling-number").first(),
  ).toHaveAttribute("data-value", String(Number((before + 125).toFixed(2))));
  await expect(
    page.locator(".currency-unit,.wallet-performance .table-foot"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: ru("Manage wallets"), exact: true }),
  ).toHaveClass(/primary/);
  await page.goto("/activity");
  await expect(
    page.getByRole("button", { name: ru("Export CSV"), exact: true }),
  ).toHaveCount(0);
  await other.close();
});

test("rapid counter updates settle on the latest amount without queued animations", async ({
  page,
}) => {
  await page.goto("/funding");
  const input = page.getByRole("spinbutton", {
    name: "Сумма перевода",
    exact: true,
  });
  await expect(input).toBeVisible();
  const selected = await page
    .locator(".funding-total .rolling-number")
    .getAttribute("data-value");
  expect(Number(selected)).toBeGreaterThanOrEqual(0);
  for (let value = 31; value <= 50; value++) await input.fill(String(value));
  await expect(input).toHaveValue("50");
  const total = page.locator(".funding-total .counter-digits");
  await expect(total).toBeVisible();
  await expect
    .poll(() =>
      total.evaluate(
        (el) =>
          el
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === "running").length,
      ),
    )
    .toBe(0);
  const final = Number(
    await page
      .locator(".funding-total .rolling-number")
      .getAttribute("data-value"),
  );
  expect(final).toBe(250);
  const announced = await page.locator(".funding-total").ariaSnapshot();
  expect(announced).toContain("250");
});

for (const theme of ["light", "dark"]) {
  test(`metric cards and wallet panel stay aligned at responsive widths in ${theme}`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.addInitScript(
      (theme) => localStorage.setItem("theme", theme),
      theme,
    );
    for (const width of [1440, 1280, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const section of ["wallets", "orders", "positions", "funding", ""]) {
        await page.goto(`/${section}`);
        await expect(page.locator(".page-content")).toBeVisible();
        await page.waitForTimeout(350);
        const geometry = await page
          .locator(".summary-card")
          .evaluateAll((cards) =>
            cards.map((card) => {
              const box = card.getBoundingClientRect();
              return {
                top: box.top,
                bottom: box.bottom,
                width: box.width,
                scroll: card.scrollWidth,
                client: card.clientWidth,
              };
            }),
          );
        for (const card of geometry) {
          expect(card.scroll).toBeLessThanOrEqual(card.client + 1);
          expect(
            geometry
              .filter((other) => other.top === card.top)
              .every((other) => other.bottom === card.bottom),
          ).toBe(true);
        }
        if (section === "" && width >= 768) {
          const overlaps = await page
            .locator(".wallet-performance tbody tr")
            .evaluateAll((rows) =>
              rows.map((row) => {
                const allocation = row
                  .querySelector("td:nth-child(4) > small")!
                  .getBoundingClientRect();
                const result = row
                  .querySelector("td:nth-child(5) .counter-text")!
                  .getBoundingClientRect();
                return allocation.right > result.left - 4;
              }),
            );
          expect(overlaps).not.toContain(true);
        }
        await page.screenshot({
          path: `qa/polish-${section || "overview"}-${theme}-${width}.png`,
          fullPage: true,
        });
      }
    }
  });
}

test("site background is static for reduced motion and has a usable WebGL fallback", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const background = page.locator(".site-background");
  await expect(background.locator("canvas")).toHaveAttribute(
    "data-shader-state",
    "ready",
  );
  // A negative-z background screenshot also captures foreground siblings; hide them
  // without changing layout so chart loading cannot masquerade as shader motion.
  await page.addStyleTag({
    content:
      "body * { visibility: hidden !important; } .site-background, .site-background * { visibility: visible !important; }",
  });
  const before = await background.screenshot();
  await page.waitForTimeout(180);
  expect((await background.screenshot()).equals(before)).toBe(true);
  await page.addInitScript(() =>
    Object.defineProperty(window, "Worker", { value: undefined }),
  );
  await page.reload();
  await expect(background.locator("canvas")).toHaveAttribute(
    "data-shader-state",
    "fallback",
  );
  await expect(page.locator(".capital-light canvas")).toHaveAttribute(
    "data-shader-state",
    "fallback",
  );
  expect(
    await background.evaluate(
      (element) => getComputedStyle(element).backgroundImage,
    ),
  ).toContain("radial-gradient");
  await page
    .getByRole("link", { name: ru("Manage wallets"), exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Кошельки", exact: true }),
  ).toBeVisible();
});

test("page navigation stays within the layout-work budget during number entry", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".financial-chart canvas").first()).toBeVisible();
  await page.waitForTimeout(300);
  const client = await page.context().newCDPSession(page);
  await client.send("Performance.enable");
  for (const name of ["Кошельки", "Заявки", "Позиции", "Переводы", "Обзор"]) {
    const before = (await client.send("Performance.getMetrics")).metrics.find(
      (metric) => metric.name === "LayoutCount",
    )!.value;
    await page
      .locator(".desktop-nav")
      .getByRole("link", { name, exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await page.waitForTimeout(350);
    const after = (await client.send("Performance.getMetrics")).metrics.find(
      (metric) => metric.name === "LayoutCount",
    )!.value;
    // The old per-digit implementation performed 74–417 layouts per transition.
    // Allow headroom above the measured 3–12 without allowing that regression.
    expect(after - before, name).toBeLessThan(80);
  }
  await client.detach();
});
