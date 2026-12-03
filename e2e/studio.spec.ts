import { expect, test } from "@playwright/test";

test.describe("welcome screen", () => {
  test("validates the name and explains browser limitations", async ({ page }) => {
    await page.goto("/?welcome");

    await expect(
      page.getByRole("heading", { name: "게임을 만들 프로젝트를 선택하세요" }),
    ).toBeVisible();
    await expect(page.locator(".recent-list")).toHaveCount(0);

    await page.getByRole("button", { name: "새 프로젝트 만들기" }).click();
    await expect(page.locator(".generation-error")).toHaveText("프로젝트 이름을 입력하세요.");

    await page.getByPlaceholder("예: 별빛 우주선").fill("E2E 프로젝트");
    await page.getByRole("button", { name: "새 프로젝트 만들기" }).click();
    await expect(page.locator(".generation-error")).toContainText("데스크탑 앱에서만");
  });
});

test.describe("demo project", () => {
  test("loads the editor and exposes every view", async ({ page }) => {
    await page.goto("/");

    await expect(page.locator(".project-chip-button")).toContainText("별빛 우체국");
    await expect(page.locator(".story-table")).toBeVisible();

    await page.getByRole("button", { name: "시스템", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Project schema" })).toBeVisible();
    await expect(page.locator(".detail-row", { hasText: "schemaVersion" })).toContainText("2");

    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await expect(page.locator(".editor-main")).toBeVisible();
  });

  test("opens the project lifecycle menu", async ({ page }) => {
    await page.goto("/");
    await page.locator(".project-chip-button").click();

    await expect(page.getByRole("menuitem", { name: /프로젝트 열기/ })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /다른 이름으로 저장/ })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /프로젝트 닫기/ })).toBeVisible();

    await page.getByRole("menuitem", { name: /프로젝트 닫기/ }).click();
    await expect(
      page.getByRole("heading", { name: "게임을 만들 프로젝트를 선택하세요" }),
    ).toBeVisible();
  });

  test("autosaves edits and undo restores the line", async ({ page }) => {
    await page.goto("/");

    const input = page.locator('.story-table input[placeholder="대사"]').first();
    await expect(input).toBeVisible();
    const original = await input.inputValue();

    await input.fill("E2E 자동 저장 대사");
    await expect(page.locator(".project-chip-button")).not.toContainText("unsaved", {
      timeout: 5000,
    });

    await page.getByTitle("실행 취소 (⌘Z)").click();
    await expect(input).toHaveValue(original);
  });
});
