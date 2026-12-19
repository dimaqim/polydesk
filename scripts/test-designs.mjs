import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
fs.mkdirSync("qa", { recursive: true });
try {
  for (const concept of process.argv.slice(2).length
    ? process.argv.slice(2)
    : ["forma", "dock", "pulse", "index", "moss"]) {
    const context = await browser.newContext({
        viewport: { width: 1512, height: 900 },
      }),
      page = await context.newPage(),
      errors = [],
      external = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (new URL(r.url()).hostname !== "localhost") external.push(r.url());
    });
    const saved = () =>
      page.evaluate(
        (id) => JSON.parse(localStorage.getItem(`polydesk-design-${id}`)),
        concept,
      );
    await page.goto(`http://localhost:4310/${concept}/trade`);
    await page.locator("#amount").fill("3");
    await page.reload();
    assert.equal(await page.locator("#amount").inputValue(), "3");
    await page.locator("[data-action=review]").click();
    await page.locator("#dialog [data-action=confirm]").click();
    assert.equal((await saved()).orders.length, 5);
    await page.locator("[data-action=cancel-order]").first().click();
    await page.locator("#dialog [data-action=confirm]").click();
    assert.equal(
      (await saved()).orders.filter((o) => o.status === "cancelled").length,
      1,
    );
    await page.getByRole("radio", { name: "Мои ставки", exact: true }).click();
    await page.locator("[data-action=sell]").first().click();
    await page.locator('[data-action=sell-percent][data-value="25"]').click();
    await page.locator("#dialog [data-action=confirm]").click();
    assert.equal((await saved()).positions.find((p) => p.id === "p0").qty, 48);
    // New queue: partial fill does not advance; full fill while paused does not post the next account.
    await page.getByRole("radio", { name: "По очереди", exact: true }).click();
    await page.locator("[data-action=review]").click();
    await page.locator("#dialog [data-action=confirm]").click();
    let state = await saved(),
      first = state.queue.order,
      count = state.orders.length;
    await page
      .locator(`[data-action=partial-order][data-id="${first}"]`)
      .click();
    assert.equal((await saved()).queue.cursor, 0);
    await page.locator("[data-action=queue-pause]").click();
    await page.locator(`[data-action=fill-order][data-id="${first}"]`).click();
    state = await saved();
    assert.equal(state.queue.cursor, 1);
    assert.equal(state.orders.length, count);
    await page.reload();
    await page.locator("[data-action=queue-resume]").click();
    state = await saved();
    assert.equal(state.orders.length, count + 1);
    assert.notEqual(state.queue.order, first);
    await page.locator("[data-action=queue-stop]").click();
    assert.equal((await saved()).queue.status, "stopped");
    await page.getByRole("radio", { name: "Вручную", exact: true }).click();
    await page
      .getByRole("spinbutton", { name: "Сумма Main", exact: true })
      .fill("4");
    await page
      .getByRole("spinbutton", { name: "Сумма Боба", exact: true })
      .fill("5");
    assert.equal(await page.locator("#amount").inputValue(), "9");
    await page.getByRole("radio", { name: "Каждому", exact: true }).click();
    await page.getByRole("radio", { name: "Рыночная", exact: true }).click();
    const beforeBuy = (await saved()).wallets[0].cash;
    await page.locator("[data-action=review]").click();
    await page.locator("#dialog [data-action=confirm]").click();
    assert.ok((await saved()).wallets[0].cash < beforeBuy);
    await page.getByRole("radio", { name: "Лимитная", exact: true }).click();
    // Keyboard-operated custom menus and real local transfer accounting.
    await page.locator('nav a[href$="/funding"]').click();
    await page.locator("#funding-amount").fill("25");
    await page.locator("[data-action=network]").click();
    const menuAudit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    assert.deepEqual(
      menuAudit.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
      [],
    );
    await page.getByRole("option").first().press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.locator("[data-action=review-transfer]").click();
    await page.locator("#dialog [data-action=confirm]").click();
    state = await saved();
    assert.equal(state.transfers.length, 1);
    assert.equal(state.wallets[0].metamask, 325);
    await page.locator("#funding-amount").fill("999999");
    await page.locator("[data-action=review-transfer]").click();
    await page.locator("#dialog [data-action=confirm]").click();
    assert.match(
      await page.locator(".dialog-error").innerText(),
      /Недостаточно/,
    );
    const dialogAudit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    assert.deepEqual(
      dialogAudit.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
      [],
    );
    await page.keyboard.press("Escape");
    await page.locator("#funding-amount").fill("0");
    await page.locator('nav a[href$="/wallets"]').click();
    await page.getByRole("radio", { name: "Адреса", exact: true }).click();
    assert.equal(await page.locator(".account-card").count(), 4);
    await page
      .locator(".account-card [data-action=wallet-detail]")
      .first()
      .click();
    await page.locator("#wallet-name").fill("Main test");
    await page.locator("#dialog [data-action=confirm]").click();
    assert.equal((await saved()).wallets[0].name, "Main test");
    for (const route of [
      "trade",
      "wallets",
      "deals",
      "overview",
      "funding",
      "settings",
    ]) {
      await page.goto(`http://localhost:4310/${concept}/${route}`);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() =>
        Promise.all(
          document.getAnimations().map((a) => a.finished.catch(() => {})),
        ),
      );
      for (const width of [1512, 1280, 1024]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          `${concept}/${route} overflows at ${width}`,
        );
      }
      await page.setViewportSize({ width: 1512, height: 900 });
      if (route === "trade") {
        for (const width of [1512, 1280, 1024]) {
          await page.setViewportSize({ width, height: 693 });
          const bounds = await page.locator(".ticket").evaluate((n) => {
            const panel = n.getBoundingClientRect(),
              action = n
                .querySelector("[data-action=review]")
                .getBoundingClientRect();
            return {
              panel: panel.bottom,
              action: action.bottom,
              scroll: n.scrollHeight,
              client: n.clientHeight,
            };
          });
          assert.ok(
            bounds.action <= Math.min(bounds.panel, 693),
            `${concept} ${width} clips the order button`,
          );
          assert.ok(
            bounds.scroll <= bounds.client + 1,
            `${concept} ${width} requires order-form scrolling`,
          );
        }
        await page.setViewportSize({ width: 1512, height: 900 });
      }
      const audit = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      results.push({
        concept,
        route,
        violations: audit.violations.map((v) => ({
          id: v.id,
          nodes: v.nodes.map((n) => ({
            target: n.target,
            summary: n.failureSummary,
          })),
        })),
      });
      if (route === "trade")
        await page.screenshot({
          path: `qa/design-${concept}.png`,
          animations: "disabled",
        });
    }
    assert.deepEqual(errors, [], `${concept} runtime errors`);
    assert.deepEqual(external, [], `${concept} external requests`);
    await context.close();
    console.log(
      `${concept}: functional flows, persistence, menus and desktop layout passed`,
    );
  }
  fs.writeFileSync("qa/design-audit.json", JSON.stringify(results, null, 2));
  const failed = results.filter((r) => r.violations.length);
  console.log(
    JSON.stringify(
      failed.map((r) => ({
        concept: r.concept,
        route: r.route,
        issues: r.violations.map((v) => ({
          id: v.id,
          count: v.nodes.length,
          sample: v.nodes[0],
        })),
      })),
      null,
      2,
    ),
  );
  assert.equal(failed.length, 0, "Accessibility audit must pass");
} finally {
  await browser.close();
}
