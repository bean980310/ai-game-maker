import { expect, test } from "@playwright/test";

test.describe("welcome screen", () => {
  test("validates the name and explains browser limitations", async ({ page }) => {
    await page.goto("/?welcome");

    await expect(
      page.getByRole("heading", { name: "게임을 만들 프로젝트를 선택하세요" }),
    ).toBeVisible();
    await expect(page.locator(".recent-list")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /프로젝트 가져오기/ })).toBeVisible();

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

test.describe("TCG card editor", () => {
  test("creates and renames a project card", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("button", { name: /카드 편집/ }).click();
    await expect(page.locator(".balance-summary")).toBeVisible();
    await expect(page.locator(".balance-badge")).toHaveCount(4);

    await page.locator(".card-editor-actions input[type=checkbox]").first().check();
    await expect(page.locator(".bulk-bar")).toContainText("1개 선택");
    await page.locator(".card-editor-actions input[type=checkbox]").first().uncheck();
    await expect(page.locator(".bulk-bar")).toHaveCount(0);

    await page.getByRole("button", { name: /덱 편집/ }).click();
    await expect(page.locator(".deck-stats")).toContainText("avg cost");
    await expect(page.locator(".deck-legality")).toContainText("덱 합법");
    await expect(page.getByLabel("덱 코드", { exact: true })).toBeVisible();

    await expect(page.locator(".mana-curve")).toBeVisible();

    await page.getByPlaceholder("프리셋 이름").fill("테스트 덱");
    await page.getByRole("button", { name: "프리셋 저장", exact: true }).click();
    await expect(page.locator(".preset-list")).toContainText("테스트 덱");
    await page
      .locator(".preset-list")
      .getByRole("button", { name: "적용", exact: true })
      .click();

    const rows = page.locator(".card-editor-row");
    const before = await rows.count();
    await page.getByRole("button", { name: "새 카드", exact: true }).click();
    await expect(rows).toHaveCount(before + 1);

    const customRow = page.locator(".card-editor-row").filter({ hasText: "커스텀" });
    const name = customRow.locator(".card-name-input");
    await name.fill("테스트 카드");
    await name.blur();
    await expect(name).toHaveValue("테스트 카드");
    await page.getByLabel("테스트 카드 종류").selectOption("spell");
    await expect(customRow.getByLabel("효과")).toBeVisible();
    await customRow.getByLabel("효과").selectOption("heal");

    await expect(page.locator(".project-chip-button")).not.toContainText("unsaved", {
      timeout: 5000,
    });
  });
});

test.describe("TCG sideboard", () => {
  test("adds a card to the sideboard and moves it back", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("button", { name: /덱 편집/ }).click();

    const sideboard = page.locator(".sideboard-editor");
    await expect(sideboard).toContainText("사이드보드");
    await sideboard.getByRole("button", { name: "추가", exact: true }).click();
    await expect(sideboard.locator(".sideboard-list li")).toHaveCount(1);
    await sideboard.getByRole("button", { name: "덱으로", exact: true }).click();
    await expect(sideboard.locator(".sideboard-list li")).toHaveCount(0);
  });
});

test.describe("TCG online", () => {
  test("shows the online room panel", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("button", { name: "온라인", exact: true }).click();
    await expect(page.locator(".online-panel")).toContainText("온라인 대전");
    await expect(page.getByLabel("방 코드")).toBeVisible();
    await expect(page.getByRole("button", { name: "방 만들기", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "관전", exact: true })).toBeVisible();
    await expect(page.getByLabel("리액션 사운드")).toBeVisible();
    const volume = page.getByLabel("리액션 볼륨");
    await expect(volume).toBeVisible();
    await expect(volume).toHaveValue("0.6");
    await volume.fill("0.25");
    await expect(volume).toHaveValue("0.25");
    await expect(page.locator(".online-panel")).toContainText("25%");

    const reactionSet = page.getByLabel("리액션 이모지 세트");
    await expect(reactionSet).toHaveValue("classic");
    await reactionSet.selectOption("battle");
    await expect(page.locator(".online-panel")).toContainText("⚔️ 🛡️ 💥 🔥 👊");
    expect(await page.evaluate(() => localStorage.getItem("aigm.tcg.reaction-set.v1"))).toBe(
      "battle",
    );

    await page.getByLabel("사용자 세트 이름").fill("동물");
    await page.getByLabel("사용자 세트 이모지").fill("🐱 🐶 🐼");
    await page.getByRole("button", { name: "세트 저장", exact: true }).click();
    await expect(page.locator(".online-panel")).toContainText("🐱 🐶 🐼");
    await expect(page.locator(".online-panel")).toContainText("세트 저장됨 · 동물");
    await page.getByRole("button", { name: "세트 편집", exact: true }).click();
    await expect(page.getByLabel("사용자 세트 이름")).toHaveValue("동물");
    await page.getByLabel("사용자 세트 이름").fill("동물원");
    await page.getByLabel("사용자 세트 이모지").fill("🐯 🦁");
    await page.getByRole("button", { name: "세트 수정", exact: true }).click();
    await expect(page.locator(".online-panel")).toContainText("🐯 🦁");
    await expect(page.locator(".online-panel")).toContainText("세트 수정됨 · 동물원");
    await page.getByRole("button", { name: "세트 삭제", exact: true }).click();
    await expect(page.locator(".online-panel")).toContainText("👍 👏 😮 🔥 😂");
  });
});

test.describe("TCG match history", () => {
  test("shows an empty match history", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("button", { name: /매치 기록/ }).click();
    await expect(page.locator(".match-history")).toContainText("아직 완료된 매치가 없습니다");
  });
});

test.describe("TCG card sets", () => {
  test("assigns a card to a collection set and filters by it", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("button", { name: /카드 편집/ }).click();
    await page.getByRole("button", { name: "새 카드", exact: true }).click();

    const setInput = page.getByLabel("새 카드 세트");
    await setInput.fill("별빛");
    await setInput.blur();

    await page.getByLabel("카드 세트", { exact: true }).selectOption("별빛");
    await expect(page.locator(".card-editor-row")).toHaveCount(1);
    await expect(page.locator(".card-editor-row .card-name-input")).toHaveValue("새 카드");
  });
});

test.describe("TRPG campaign", () => {
  test("adds a campaign scene", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("tab", { name: "TRPG", exact: true }).click();
    await page.getByRole("button", { name: "캠페인 편집" }).click();

    const scenes = page.locator(".campaign-column").first();
    const before = await scenes.locator(".campaign-card").count();
    await page.getByRole("button", { name: "새 장면", exact: true }).click();
    await expect(scenes.locator(".campaign-card")).toHaveCount(before + 1);

    const name = scenes.locator(".campaign-card input").last();
    await name.fill("폐허의 탑");
    await name.blur();
    await expect(name).toHaveValue("폐허의 탑");
  });
});

test.describe("project search", () => {
  test("finds and opens an entity", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "검색", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "프로젝트 검색" })).toBeVisible();
    await page.getByPlaceholder("엔티티, 플로우, 에셋 검색…").fill("리나");
    const result = page.locator(".search-result").filter({ hasText: "리나" }).first();
    await expect(result).toBeVisible();
    await expect(page.locator("mark.search-hit").first()).toHaveText("리나");
    await page.getByLabel("검색 정렬").selectOption("name");
    await expect(result).toBeVisible();
    await result.click();
    await expect(page.locator(".inspector")).toContainText("리나");

    await page.getByRole("button", { name: "검색", exact: true }).click();
    await expect(page.locator(".search-recent-label")).toBeVisible();
    await expect(
      page.locator(".search-result").filter({ hasText: "리나" }).first(),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("finds dialogue nodes", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "검색", exact: true }).click();
    await page.getByPlaceholder("엔티티, 플로우, 에셋 검색…").fill("편지");
    const dialogue = page.locator(".search-result").filter({ hasText: "대사" }).first();
    await expect(dialogue).toBeVisible();
    await dialogue.click();
    await expect(page.getByRole("dialog", { name: "프로젝트 검색" })).toHaveCount(0);
  });

  test("filters results by scope", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "검색", exact: true }).click();
    await page.getByRole("button", { name: "에셋", exact: true }).click();
    await page.getByPlaceholder("엔티티, 플로우, 에셋 검색…").fill("rooftop");
    const results = page.locator(".search-result");
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText("에셋");
  });

  test("imports a template from a share link", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "검색", exact: true }).click();
    const linkInput = page.getByLabel("템플릿 공유 링크");
    const link =
      "aigm-template:v1:eyJmb3JtYXQiOiJhaWdtLXRlbXBsYXRlIiwidmVyc2lvbiI6MSwidGVtcGxhdGVzIjpbeyJpZCI6ImUyZS10ZW1wbGF0ZSIsIm5hbWUiOiJFMkUg6rO17JygIiwiYm9keSI6IiMge3txdWVyeX19In1dfQ";
    await linkInput.fill(link);
    await expect(linkInput).toHaveValue(link);
    await page.getByRole("button", { name: "링크 가져오기", exact: true }).click();
    await expect(page.getByLabel("템플릿 이름")).toHaveValue("E2E 공유");
    await expect(page.getByLabel("사용자 템플릿")).toHaveValue("# {{query}}");
  });
});

test.describe("TCG balance simulation", () => {
  test("runs a deterministic report", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("button", { name: "밸런스", exact: true }).click();
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.locator(".sim-stats")).toBeVisible({ timeout: 15000 });
    await expect(page.locator(".sim-stats")).toContainText("평균 턴");
  });
});

test.describe("TRPG sessions", () => {
  test("saves and lists a session", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("tab", { name: "TRPG", exact: true }).click();
    await page.getByRole("button", { name: "세션 저장", exact: true }).click();
    const list = page.locator(".session-list");
    await expect(list).toBeVisible();
    await expect(list.locator("li")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /불러오기 \(1\)/ })).toBeVisible();
    await list.getByRole("button", { name: "불러오기", exact: true }).click();
    await expect(list).toHaveCount(0);
  });
});

test.describe("preferences", () => {
  test("applies and persists accent and motion", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "시스템", exact: true }).click();

    await page.getByLabel("강조 색").selectOption("blue");
    await expect(page.locator("html")).toHaveAttribute("data-accent", "blue");

    await page.getByLabel("모션 줄이기").check();
    await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "true");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "blue");
    await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "true");
  });
});

test.describe("RPG balance simulation", () => {
  test("runs a deterministic battle report", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("tab", { name: "RPG", exact: true }).click();
    await page.getByRole("button", { name: "밸런스", exact: true }).click();
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.locator(".sim-panel .sim-stats")).toBeVisible({
      timeout: 15000,
    });
    await expect(page.locator(".sim-panel .sim-stats")).toContainText("승률");
  });
});

test.describe("RPG sessions", () => {
  test("saves and restores a battle", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("tab", { name: "RPG", exact: true }).click();
    await page.getByRole("button", { name: "세션 저장", exact: true }).click();
    const list = page.locator(".session-list");
    await expect(list).toBeVisible();
    await expect(list.locator("li")).toHaveCount(1);
    await list.getByRole("button", { name: "불러오기", exact: true }).click();
    await expect(list).toHaveCount(0);
    await expect(page.locator(".sheet-panel")).toContainText("RPG");
  });
});

test.describe("RPG enemies", () => {
  test("creates an enemy and starts a battle", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("tab", { name: "RPG", exact: true }).click();
    await page.getByRole("button", { name: /적 편집/ }).click();
    await page.getByRole("button", { name: "새 적", exact: true }).click();

    const row = page.locator(".enemy-row").first();
    await expect(row).toHaveCount(1);
    const name = row.locator(".enemy-name");
    await name.fill("테스트 골렘");
    await name.blur();
    await row.getByPlaceholder("그룹").fill("동굴");
    await row.getByPlaceholder("그룹").blur();
    await row.getByLabel("테스트 골렘 난이도").selectOption("boss");
    await expect(row.locator(".tier-boss")).toBeVisible();
    await page.getByRole("button", { name: "전체 시뮬레이션", exact: true }).click();
    await expect(page.locator(".batch-table")).toBeVisible({ timeout: 15000 });
    await expect(page.locator(".batch-table")).toContainText("테스트 골렘");
    await expect(page.locator(".batch-table")).toContainText("목표");
    await expect(page.locator(".difficulty-curve")).toBeVisible();
    await row.getByRole("button", { name: "제안", exact: true }).click();
    await expect(page.locator(".card-note").filter({ hasText: "추천" })).toBeVisible();
    await page.getByRole("button", { name: "전체 제안", exact: true }).click();
    await expect(page.locator(".card-note").filter({ hasText: "제안" })).toBeVisible();
    await page.getByRole("button", { name: "스탯 조정", exact: true }).click();
    await expect(page.locator(".card-note").filter({ hasText: "조정" })).toBeVisible();
    await row.getByRole("button", { name: "전투", exact: true }).click();
    await expect(page.locator(".sheet-panel")).toContainText("테스트 골렘");
  });

  test("edits difficulty target bands", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "킷 데모", exact: true }).click();
    await page.getByRole("tab", { name: "RPG", exact: true }).click();
    await page.getByRole("button", { name: /적 편집/ }).click();
    await page.getByRole("button", { name: "목표 구간", exact: true }).click();

    const easyMin = page.getByLabel("easy 최소 승률");
    await expect(easyMin).toHaveValue("80");
    await easyMin.fill("85");
    await easyMin.blur();
    await expect(easyMin).toHaveValue("85");

    await page.getByRole("button", { name: "기본값", exact: true }).click();
    await expect(easyMin).toHaveValue("80");
  });
});

test.describe("VN story tools", () => {
  test("lints the flow and adds a choice node", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "검사 0/0" }).click();
    await expect(page.locator(".vn-lint")).toContainText("문제가 없습니다");

    await page.getByLabel("추가할 노드 타입").selectOption("choice");
    await page.getByRole("button", { name: "+ 노드", exact: true }).click();
    await expect(page.locator(".story-table")).toContainText("choice");
    await expect(page.getByRole("button", { name: /검사/ })).not.toContainText("0/0");
  });

  test("saves a custom SFX preset", async ({ page }) => {
    await page.goto("/");
    await page.locator(".story-table tbody tr").first().click();
    await expect(page.locator(".inspector")).toContainText("SFX");
    await expect(page.getByLabel("프리셋 태그")).toHaveAttribute("list", "sfx-tag-suggestions");
    await expect(page.locator("#sfx-tag-suggestions option[value='공용']")).toHaveCount(1);

    await expect(page.getByLabel("SFX 정렬")).toHaveValue("name");
    await page.getByLabel("SFX 정렬").selectOption("category");
    await expect(page.getByLabel("SFX 정렬")).toHaveValue("category");
    await expect(page.locator(".sfx-category-chip").first()).toBeVisible();

    await page.getByPlaceholder("효과음 설명").fill("테스트 효과");
    await page.getByLabel("프리셋 카테고리").fill("테스트");
    await page.getByLabel("프리셋 태그").fill("전투, 보스");
    await page.getByRole("button", { name: "프리셋 저장", exact: true }).click();
    await expect(page.getByLabel("SFX 카테고리")).toHaveValue("테스트");
    await expect(page.locator(".sfx-preset-grid")).toContainText("테스트 효과");
    await page.getByLabel("카테고리 아이콘").selectOption("🔥");
    await expect(page.locator(".sfx-category-chip", { hasText: "테스트" })).toContainText("🔥");
    await expect(page.locator(".sfx-tag-chips")).toContainText("#보스");
    await expect(page.locator("#sfx-tag-suggestions option[value='보스']")).toHaveCount(1);
    await page.locator(".sfx-tag-chips").getByRole("button", { name: "#보스" }).click();
    await expect(page.locator(".sfx-preset-grid")).toContainText("테스트 효과");
    await page.locator(".sfx-tag-chips").getByRole("button", { name: "전체 태그" }).click();

    await page.getByLabel("일괄 선택 테스트 효과").check();
    await page.getByLabel("일괄 태그").fill("공용");
    await page.getByRole("button", { name: "태그 추가", exact: true }).click();
    await expect(page.locator(".sfx-tag-chips")).toContainText("#공용");
    await page.getByRole("button", { name: "태그 제거", exact: true }).click();
    await expect(page.locator(".sfx-tag-chips")).not.toContainText("#공용");
    await page.getByRole("button", { name: "태그 비우기", exact: true }).click();
    await expect(page.locator(".sfx-tag-chips")).toHaveCount(0);

    await page.getByLabel("사용자 프리셋").selectOption({ label: "테스트 효과" });
    await page.getByPlaceholder("효과음 설명").fill("수정된 효과");
    await page.getByLabel("프리셋 카테고리").fill("수정 카테고리");
    await page.getByLabel("프리셋 태그").fill("수정 태그");
    await page.getByRole("button", { name: "프리셋 저장", exact: true }).click();
    await expect(page.getByLabel("SFX 카테고리")).toHaveValue("수정 카테고리");
    await expect(page.locator(".sfx-preset-grid")).toContainText("수정된 효과");
    await expect(page.locator(".sfx-tag-chips")).toContainText("#수정 태그");

    await page.getByRole("button", { name: "삭제", exact: true }).click();
    await expect(page.locator(".sfx-preset-grid")).not.toContainText("수정된 효과");

    await page.getByRole("button", { name: "사용자 초기화", exact: true }).click();
    await expect(page.locator(".sfx-preset-grid")).not.toContainText("테스트 효과");
  });

  test("adjusts VN text speed", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "프리뷰", exact: true }).click();
    await expect(page.locator(".vn-canvas")).toBeVisible({ timeout: 15000 });

    const slider = page.locator(".vn-volume").nth(1).locator('input[type="range"]');
    await expect(slider).toHaveValue("40");
    await slider.evaluate((element) => {
      const input = element as HTMLInputElement;
      input.value = "80";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(slider).toHaveValue("80");
  });

  test("saves and loads named slots", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "프리뷰", exact: true }).click();
    await expect(page.locator(".vn-canvas")).toBeVisible({ timeout: 15000 });

    await page.getByRole("button", { name: /세이브 슬롯/ }).click();
    await page.getByPlaceholder("세이브 이름").fill("E2E 세이브");
    await page
      .locator(".vn-save-slots")
      .getByRole("button", { name: "저장", exact: true })
      .click();
    await expect(page.locator(".vn-save-slots")).toContainText("E2E 세이브");

    const node = page.locator(".vn-meta code").nth(1);
    const firstNode = await node.textContent();
    await page.getByRole("button", { name: /다음/ }).click();
    await expect(node).not.toHaveText(firstNode ?? "");

    await page
      .locator(".vn-save-slots")
      .getByRole("button", { name: "불러오기", exact: true })
      .click();
    await expect(node).toHaveText(firstNode ?? "");
  });

  test("backs up deleted save slots", async ({ page }) => {
    await page.goto("/");
    page.on("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "프리뷰", exact: true }).click();
    await expect(page.locator(".vn-canvas")).toBeVisible({ timeout: 15000 });

    await page.getByRole("button", { name: /세이브 슬롯/ }).click();
    await page.getByPlaceholder("세이브 이름").fill("백업 테스트");
    await page
      .locator(".vn-save-slots")
      .getByRole("button", { name: "저장", exact: true })
      .click();
    await expect(page.locator(".vn-save-slots")).toContainText("백업 테스트");

    await page
      .locator(".vn-save-slots")
      .getByRole("button", { name: "삭제", exact: true })
      .click();
    await expect(page.locator(".vn-save-slots")).not.toContainText("백업 테스트");

    await page.getByRole("button", { name: /백업 \(/ }).click();
    await expect(page.locator(".vn-save-backups")).toContainText("백업 테스트");
    await expect(page.locator(".vn-save-backups")).toContainText("KB");
    await page.getByLabel("백업 검색").fill("없는 이름");
    await expect(page.locator(".vn-save-backups")).toContainText(
      "조건에 맞는 백업이 없습니다.",
    );
    await page.getByLabel("백업 검색").fill("백업");
    await expect(page.locator(".vn-save-backups")).toContainText("백업 테스트");
    await page.getByLabel("백업 기간").selectOption("7");
    await expect(page.locator(".vn-save-backups")).toContainText("백업 테스트");
    await page.getByLabel("백업 시작일").fill("2099-01-01");
    await expect(page.locator(".vn-save-backups")).toContainText(
      "조건에 맞는 백업이 없습니다.",
    );
    await page.getByLabel("백업 시작일").fill("2000-01-01");
    await expect(page.locator(".vn-save-backups")).toContainText("백업 테스트");
    await page.getByLabel("백업 종료일").fill("2000-01-01");
    await expect(page.locator(".vn-save-backups")).toContainText(
      "조건에 맞는 백업이 없습니다.",
    );
    await page.getByLabel("백업 시작일").fill("2099-01-01");
    await expect(page.locator(".vn-save-backups")).toContainText(
      "시작일이 종료일보다 늦습니다.",
    );
    await page
      .locator(".vn-save-backups")
      .getByRole("button", { name: "필터 초기화", exact: true })
      .click();
    await expect(page.getByLabel("백업 검색")).toHaveValue("");
    await expect(page.getByLabel("백업 기간")).toHaveValue("all");
    await expect(page.getByLabel("백업 시작일")).toHaveValue("");
    await expect(page.getByLabel("백업 종료일")).toHaveValue("");
    await expect(
      page.locator(".vn-save-backups").getByRole("button", { name: "내보내기", exact: true }),
    ).toBeVisible();
    await expect(
      page.locator(".vn-save-backups").getByRole("button", { name: "정리", exact: true }),
    ).toBeVisible();
    await page
      .locator(".vn-save-backups")
      .getByRole("button", { name: "이름 변경", exact: true })
      .click();
    await page.getByLabel("백업 이름").fill("백업 이름 변경");
    await page
      .locator(".vn-save-backups")
      .getByRole("button", { name: "저장", exact: true })
      .click();
    await expect(page.locator(".vn-save-backups")).toContainText("백업 이름 변경");
    await page
      .locator(".vn-save-backups")
      .getByRole("button", { name: "복원", exact: true })
      .click();
    await expect(page.locator(".vn-save-slots")).toContainText("복원 · 백업 이름 변경");
  });
});

test.describe("production CSP", () => {
  test.use({ baseURL: "http://127.0.0.1:4174" });

  test("renders the VN preview without unsafe-eval", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto("/");
    await page.getByRole("button", { name: "프리뷰", exact: true }).click();
    await expect(page.locator(".vn-canvas")).toBeVisible({ timeout: 15000 });
    expect(errors.filter((message) => message.includes("unsafe-eval"))).toEqual([]);
  });
});
