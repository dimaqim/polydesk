import { ru } from "../../src/lib/locale";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const sections = [
  "",
  "wallets",
  "trade",
  "orders",
  "positions",
  "funding",
  "activity",
  "settings",
];
for (const theme of ["dark", "light"])
  for (const width of [
    320, 360, 375, 390, 428, 768, 1024, 1280, 1440, 1600, 1920,
  ]) {
    test(`${theme} layout at ${width}px across all eight sections`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      for (const section of sections) {
        await page.goto(`/${section}`);
        await expect(page.locator(".page-content")).toBeVisible();
        await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const overflow = await page.evaluate(() => ({
          width: innerWidth,
          scroll: document.documentElement.scrollWidth,
          body: document.body.scrollWidth,
        }));
        expect(
          overflow.scroll,
          `${section || "overview"} document overflow`,
        ).toBeLessThanOrEqual(width + 1);
        expect(
          overflow.body,
          `${section || "overview"} body overflow`,
        ).toBeLessThanOrEqual(width + 1);
        if ([390, 1440].includes(width)) {
          if (section === "" || section === "trade")
            await expect(
              page.locator(".financial-chart canvas").first(),
            ).toBeVisible();
          // Capture the settled result after the digit-entry animation.
          await page.waitForTimeout(500);
          await page.screenshot({
            path: `qa/${section || "overview"}-${theme}-${width}.png`,
            fullPage: true,
          });
          const a11y = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
            .analyze();
          expect(
            a11y.violations.map((v) => ({
              id: v.id,
              impact: v.impact,
              description: v.description,
              nodes: v.nodes.map((n) => n.target),
            })),
            `Accessibility ${section} ${theme} ${width}`,
          ).toEqual([]);
        }
      }
      expect(errors).toEqual([]);
    });
  }
test("keyboard dialog focus, dismissal and reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".page-content")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: ru("Skip to content") }),
  ).toBeFocused();
  await page.goto("/trade");
  await page
    .getByRole("button", { name: /Удалить рынок/ })
    .first()
    .focus();
  await page.keyboard.press("Enter");
  const d = page.getByRole("dialog");
  await expect(d).toBeVisible();
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press("Tab");
    expect(
      await d.evaluate((el) => el.contains(document.activeElement)),
    ).toBeTruthy();
  }
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  await page.getByRole("button", { name: ru("Toggle theme") }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
