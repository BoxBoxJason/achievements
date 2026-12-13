import * as assert from "node:assert";
import * as path from "node:path";
import * as vscode from "vscode";
import * as celebration from "../views/celebration";
import { getMockContext, cleanupMockContext } from "./utils";

suite("Celebration Test Suite", () => {
  const sprite = "data:image/svg+xml;base64,AAAA";

  test("buildCardSvg should escape the title", () => {
    const { svg } = celebration.buildCardSvg(
      { title: `Night Owl & <Early> "Bird"`, exp: 5 },
      sprite,
      1,
    );
    assert.ok(svg.includes("Night Owl &amp; &lt;Early&gt; &quot;Bird&quot;"));
    assert.ok(!svg.includes("<Early>"));
    assert.ok(svg.includes("+5 exp"));
    assert.ok(svg.includes(`href="${sprite}"`));
  });

  test("buildCardSvg should truncate long titles", () => {
    const title = "x".repeat(celebration.MAX_TITLE_LENGTH + 10);
    const { svg } = celebration.buildCardSvg({ title, exp: 1 }, sprite, 1);
    const truncated = `${"x".repeat(celebration.MAX_TITLE_LENGTH - 1)}…`;
    assert.ok(svg.includes(`>${truncated}<`));
  });

  test("buildCardSvg should widen the card for long titles", () => {
    const short = celebration.buildCardSvg({ title: "A", exp: 1 }, sprite, 1);
    const long = celebration.buildCardSvg(
      { title: "A".repeat(celebration.MAX_TITLE_LENGTH), exp: 1 },
      sprite,
      1,
    );
    assert.ok(long.width > short.width);
    assert.ok(long.svg.includes(`width="${long.width}"`));
  });

  test("buildCardSvg should produce a distinct image per id", () => {
    const achievement = { title: "Same", exp: 1 };
    assert.notStrictEqual(
      celebration.buildCardSvg(achievement, sprite, 1).svg,
      celebration.buildCardSvg(achievement, sprite, 2).svg,
    );
  });

  test("cardCss should float the card above or below the anchor", () => {
    const card = { svg: "<svg/>", width: 200, height: 84 };
    const above = celebration.cardCss(card, true);
    const below = celebration.cardCss(card, false);

    assert.ok(above.startsWith("none; position: absolute"));
    assert.ok(above.includes("bottom: 100%"));
    assert.ok(below.includes("top: 100%"));
    assert.ok(above.includes("width: 200px"));
    assert.ok(above.includes("height: 84px"));
    assert.ok(
      above.includes(
        `data:image/svg+xml;base64,${Buffer.from(card.svg).toString("base64")}`,
      ),
    );
  });

  test("the mascot sprite should be packaged", async () => {
    const context = getMockContext();
    try {
      const spritePath = path.join(
        context.extensionPath,
        "assets",
        ...celebration.MASCOT_SPRITE,
      );
      await vscode.workspace.fs.stat(vscode.Uri.file(spritePath));
    } finally {
      cleanupMockContext(context);
    }
  });

  test("celebrate should decline when the sprite cannot be loaded", () => {
    const context = getMockContext();
    try {
      celebration.activate({
        ...context,
        extensionPath: path.join(context.extensionPath, "missing"),
      } as vscode.ExtensionContext);
      let fellBack = false;
      assert.strictEqual(
        celebration.celebrate({ title: "A", exp: 1 }, () => {
          fellBack = true;
        }),
        false,
      );
      assert.strictEqual(fellBack, false);
    } finally {
      celebration.activate(context);
      cleanupMockContext(context);
    }
  });
});
