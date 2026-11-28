import { expect, type Locator } from "@playwright/test";
export async function choose(trigger: Locator, value: string) {
  await trigger.click();
  await trigger
    .page()
    .locator(`.styled-select-option[data-value=${JSON.stringify(value)}]`)
    .click();
  await expect(trigger).toHaveAttribute("data-state", "closed");
}
