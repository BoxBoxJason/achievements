import * as assert from "node:assert";
import * as vscode from "vscode";
import * as path from "node:path";
import { db_model } from "../database/model/model";
import { db_lock } from "../database/lock";
import Progression from "../database/model/tables/Progression";
import Achievement, {
  StackingAchievementTemplate,
} from "../database/model/tables/Achievement";
import { DailySession } from "../database/model/tables/DailySession";
import { catalog } from "../database/model/catalog";
import { constants } from "../constants";
import { getMockContext, cleanupMockContext } from "./utils";

suite("Tables Test Suite", () => {
  let context: vscode.ExtensionContext;
  let dbPath: string;

  setup(async () => {
    context = getMockContext();
    dbPath = path.join(context.globalStorageUri.fsPath, "test.sqlite");
    db_lock._resetState();
    db_model._resetState();
    await db_model.activate(context, dbPath);
  });

  teardown(async () => {
    await db_model.deactivate();
    cleanupMockContext(context);
  });

  test("DailySession: should insert and retrieve", async () => {
    const today = new Date().toISOString().split("T")[0];
    await DailySession.getOrCreate(today, 100);

    const duration = (await DailySession.getOrCreate(today)).duration;
    assert.strictEqual(duration, 100);
  });

  test("Progression: should insert and retrieve", async () => {
    const p = new Progression({
      name: "test_progression",
      value: 10,
      type: "number",
    });
    await Progression.toDB([p]);

    const all = await Progression.getProgressions({});
    const found = all.find((x) => x.name === "test_progression");
    assert.ok(found);
    assert.strictEqual(found.value, 10);
    assert.strictEqual(found.type, "number");
  });

  test("Progression: should handle different types", async () => {
    const pString = new Progression({
      name: "p_string",
      value: "hello",
      type: "string",
    });
    const pBool = new Progression({
      name: "p_bool",
      value: true,
      type: "boolean",
    });
    const date = new Date();
    const pDate = new Progression({
      name: "p_date",
      value: date,
      type: "date",
    });

    await Progression.toDB([pString, pBool, pDate]);

    const all = await Progression.getProgressions({});

    const foundString = all.find((x) => x.name === "p_string");
    assert.strictEqual(foundString?.value, "hello");

    const foundBool = all.find((x) => x.name === "p_bool");
    assert.strictEqual(foundBool?.value, true);

    const foundDate = all.find((x) => x.name === "p_date");
    assert.ok(foundDate?.value instanceof Date);
    assert.strictEqual((foundDate?.value as Date).getTime(), date.getTime());
  });

  test("Achievement: should create from template", async () => {
    // Create the progression first
    const p = new Progression({
      name: "test_progression",
      value: 0,
      type: "number",
    });
    await Progression.toDB([p]);

    const template: StackingAchievementTemplate = {
      title: "Test Achievement %d",
      icon: "test-icon",
      category: "test-category",
      group: "test-group",
      labels: ["test-label"],
      criterias: ["test_progression"],
      criteriasFunctions: [(tier: number) => tier * 10],
      description: "Test Description",
      minTier: 1,
      maxTier: 3,
      expFunction: (tier: number) => tier * 100,
      hidden: false,
      requires: [],
    };

    catalog._addTemplate(template);

    const result = await Achievement.getAchievements({});
    const all = result.achievements;

    const myAchievements = all.filter((x: any) => x.group === "test-group");
    assert.strictEqual(myAchievements.length, 3);

    const tier1 = myAchievements.find((x: any) => x.tier === 1);
    assert.ok(tier1);
    assert.strictEqual(tier1.title, "Test Achievement 1");

    // criteria is a dictionary
    assert.strictEqual(tier1.criteria["test_progression"], 10);
  });

  /**
   * Creates a 3 tier chain ("Chain Test %d", requiring 10, 20 then 30) and
   * returns the ids of its tiers, lowest first
   */
  async function createTestChain(): Promise<number[]> {
    await Progression.toDB([new Progression({
      name: "chain_progression",
      value: 0,
      type: "number",
    })]);
    catalog._addTemplate({
      title: "Chain Test %d",
      icon: "test-icon",
      category: "chain-category",
      group: "chain-group",
      labels: ["chain-label"],
      criterias: ["chain_progression"],
      criteriasFunctions: [(tier: number) => tier * 10],
      description: "Reach chain_progression",
      minTier: 1,
      maxTier: 3,
      expFunction: (tier: number) => tier * 100,
      hidden: false,
      requires: [],
    });
    const tiers = await Achievement.getChainTiersRawFormat("Chain Test %d");
    return tiers.map((tier) => tier.id);
  }

  test("Achievement: getChainTiersRawFormat should return every tier of a chain in order", async () => {
    await createTestChain();
    const tiers = await Achievement.getChainTiersRawFormat("Chain Test %d");
    assert.deepStrictEqual(
      tiers.map((tier) => tier.title),
      ["Chain Test 1", "Chain Test 2", "Chain Test 3"],
    );
    for (const tier of tiers) {
      assert.strictEqual(tier.chain, "Chain Test %d");
      assert.deepStrictEqual(tier.labels, ["chain-label"]);
      assert.strictEqual(tier.criteria.length, 1);
    }
    // Tiers after the first require the previous one
    assert.deepStrictEqual(tiers[0].requirements, []);
    assert.deepStrictEqual(tiers[1].requirements, [tiers[0].id]);
  });

  test("Achievement: getAchievementChainsRawFormat should run every sort option", async () => {
    await createTestChain();
    // The options of the webview sort dropdown (SearchBar SORT_OPTIONS)
    for (const sortCriteria of ["achieved", "achievedAt", "tier", "title", "category", '"group"', "exp"]) {
      for (const sortDirection of ["ASC", "DESC"]) {
        const { chains } = await Achievement.getAchievementChainsRawFormat({
          category: "chain-category",
          sortCriteria,
          sortDirection,
        });
        assert.strictEqual(chains.length, 1, `${sortCriteria} ${sortDirection}`);
      }
    }
  });

  test("Achievement: getChainTiersRawFormat should apply the hidden filter", async () => {
    await createTestChain();
    assert.strictEqual(
      (await Achievement.getChainTiersRawFormat("Chain Test %d", true)).length,
      0,
    );
    assert.strictEqual(
      (await Achievement.getChainTiersRawFormat("Chain Test %d", false)).length,
      3,
    );
  });

  test("Progression: an increase should unlock exactly the tiers it completes", async () => {
    const ids = await createTestChain();
    const [progression] = await Progression.addValue(
      { name: "chain_progression" },
      25,
    );

    const unlocked = await Progression.achieveCompletedAchievements([
      progression.id,
    ]);
    // Tiers require 10, 20 then 30
    assert.deepStrictEqual(
      unlocked.map((achievement) => [achievement.id, achievement.title, achievement.exp]),
      [
        [ids[0], "Chain Test 1", 100],
        [ids[1], "Chain Test 2", 200],
      ],
    );
    assert.ok(unlocked.every((achievement) => achievement.achievedAt));
    assert.deepStrictEqual(
      await Progression.achieveCompletedAchievements([progression.id]),
      [],
      "Unlocked achievements are not unlocked again",
    );

    // Unlocks are written to the database right away, by title
    const db = await db_model.getDB();
    assert.deepStrictEqual(
      db
        .exec("SELECT title FROM achievements WHERE achieved = 1 ORDER BY title")[0]
        .values.map((row) => row[0]),
      ["Chain Test 1", "Chain Test 2"],
    );
  });

  test("Progression: an achievement should unlock when its last unmet criterion is met alone", async () => {
    await Progression.toDB([
      new Progression({ name: "multi_a", value: 10, type: "number" }),
      new Progression({ name: "multi_b", value: 0, type: "number" }),
    ]);
    catalog._addTemplate({
      title: "Multi Criteria %d",
      icon: "test-icon",
      category: "test-category",
      group: "multi-group",
      labels: [],
      criterias: ["multi_a", "multi_b"],
      criteriasFunctions: [() => 10, () => 5],
      description: "Multi criteria",
      minTier: 1,
      maxTier: 1,
      expFunction: () => 100,
      hidden: false,
      requires: [],
    });
    const [progressionA] = await Progression.addValue({ name: "multi_a" }, 0);
    assert.deepStrictEqual(
      await Progression.achieveCompletedAchievements([progressionA.id]),
      [],
    );

    const [progressionB] = await Progression.addValue({ name: "multi_b" }, 5);
    const achieved = await Progression.achieveCompletedAchievements([
      progressionB.id,
    ]);
    assert.deepStrictEqual(
      achieved.map((a) => a.title),
      ["Multi Criteria 1"],
    );
  });

  test("Progression: values should be written to the database on save", async () => {
    await Progression.addValue({ name: constants.criteria.LINES_OF_CODE }, 3);
    await Progression.updateValue(
      { name: constants.criteria.NUMBER_OF_SIMULTANEOUS_TABS },
      "4",
    );
    const db = await db_model.getDB();
    const stored = () =>
      db.exec(
        "SELECT name, value FROM progressions WHERE name IN (?, ?) ORDER BY name",
        [constants.criteria.LINES_OF_CODE, constants.criteria.NUMBER_OF_SIMULTANEOUS_TABS],
      )[0].values;
    assert.deepStrictEqual(stored(), [
      [constants.criteria.LINES_OF_CODE, "0"],
      [constants.criteria.NUMBER_OF_SIMULTANEOUS_TABS, "0"],
    ], "Counted in memory until the next save");

    await db_model.saveDB();
    assert.deepStrictEqual(stored(), [
      [constants.criteria.LINES_OF_CODE, "3"],
      [constants.criteria.NUMBER_OF_SIMULTANEOUS_TABS, "4"],
    ]);
  });

  test("Progression: an unchanged value should not schedule a save", async () => {
    const name = "unchanged_value_test";
    await Progression.toDB([new Progression({ name, type: "integer", value: 0 })]);
    const original = db_model.scheduleSave;
    let saves = 0;
    db_model.scheduleSave = () => {
      saves++;
    };
    try {
      assert.strictEqual((await Progression.updateValue({ name }, "4")).length, 1);
      assert.strictEqual(saves, 1);
      assert.strictEqual((await Progression.updateValue({ name }, "4")).length, 1);
      assert.strictEqual((await Progression.updateValue({ name }, "3", true)).length, 0);
      assert.strictEqual(saves, 1);
    } finally {
      db_model.scheduleSave = original;
    }
  });

  test("Progression: updates should keep the stored text semantics", async () => {
    const name = constants.criteria.MAX_CONNECTION_STREAK;
    // Integer progressions truncate their stored value before adding
    await Progression.updateValue({ name }, "3.7");
    await Progression.addValue({ name }, 2);
    assert.strictEqual((await Progression.getProgressionsRawFormat({ name }))[0].value, "5");

    // Text progressions cannot be increased, and are left untouched
    const dateName = constants.criteria.LAST_STREAK_DATE;
    await Progression.updateValue({ name: dateName }, "2025-01-01");
    await assert.rejects(Progression.addValue({ name: dateName }, 1));
    assert.strictEqual(
      (await Progression.getProgressionsRawFormat({ name: dateName }))[0].value,
      "2025-01-01",
    );
  });

  test("Progression: maximize should compare numeric progressions as numbers", async () => {
    const name = constants.criteria.MAX_CONNECTION_STREAK;
    const value = async () =>
      (await Progression.getProgressionsRawFormat({ name }))[0].value;
    await Progression.updateValue({ name }, "9");

    assert.strictEqual((await Progression.updateValue({ name }, "10", true)).length, 1);
    assert.strictEqual(await value(), "10");
    assert.strictEqual((await Progression.updateValue({ name }, "9", true)).length, 0);
    assert.strictEqual((await Progression.updateValue({ name }, "10", true)).length, 0);
    assert.strictEqual(await value(), "10");

    // Text progressions compare as text
    const dateName = constants.criteria.LAST_STREAK_DATE;
    await Progression.updateValue({ name: dateName }, "2025-01-09");
    assert.strictEqual(
      (await Progression.updateValue({ name: dateName }, "2025-01-10", true)).length,
      1,
    );
    assert.strictEqual(
      (await Progression.updateValue({ name: dateName }, "2024-12-31", true)).length,
      0,
    );
  });

  test("Achievement: catalog ids and titles should be unique, tiers chained", () => {
    const entries = catalog.all();
    assert.strictEqual(new Set(entries.map((entry) => entry.id)).size, entries.length);
    assert.strictEqual(new Set(entries.map((entry) => entry.title)).size, entries.length);
    entries.forEach((entry, index) => assert.strictEqual(entry.id, index + 1));
    for (const entry of entries) {
      const tiers = catalog.getChain(entry.chain);
      const position = tiers.indexOf(entry);
      assert.deepStrictEqual(
        entry.requirements,
        position > 0 ? [tiers[position - 1].id] : [],
        entry.title,
      );
    }
  });

  test("Achievement: getAchievementChainsRawFormat should return one entry per chain", async () => {
    const ids = await createTestChain();
    await Achievement.updateAchievedFromId(ids[0]);

    const { count, chains } = await Achievement.getAchievementChainsRawFormat({
      group: "chain-group",
      count: true,
    });
    assert.strictEqual(count, 1);
    assert.strictEqual(chains.length, 1);
    const [chain] = chains;
    assert.strictEqual(chain.chain, "Chain Test %d");
    assert.strictEqual(chain.tierCount, 3);
    assert.strictEqual(chain.achievedCount, 1);
    assert.ok(chain.lastAchievedAt);
    // The current tier is the lowest one not achieved yet
    assert.strictEqual(chain.current.title, "Chain Test 2");
    assert.deepStrictEqual(chain.current.labels, ["chain-label"]);
    assert.deepStrictEqual(chain.current.requirements, [ids[0]]);

    // Chains are counted once, not once per tier
    const all = await Achievement.getAchievementChainsRawFormat({ count: true });
    const stats = await Achievement.getAchievementStats();
    assert.ok(all.count !== null && all.count > 0);
    assert.ok(all.count < stats.totalAchievements);
    assert.strictEqual(new Set(all.chains.map((c) => c.chain)).size, all.chains.length);
  });

  test("Achievement: getAchievementChainsRawFormat should filter chains by status and title", async () => {
    const ids = await createTestChain();
    const countFor = async (
      filters: Parameters<typeof Achievement.getAchievementChainsRawFormat>[0],
    ) =>
      (
        await Achievement.getAchievementChainsRawFormat({
          group: "chain-group",
          count: true,
          ...filters,
        })
      ).count;

    assert.strictEqual(await countFor({ status: "unlocked" }), 0);
    assert.strictEqual(await countFor({ status: "remaining" }), 1);
    assert.strictEqual(await countFor({ status: "completed" }), 0);

    await Achievement.updateAchievedFromId(ids[0]);
    assert.strictEqual(await countFor({ status: "unlocked" }), 1);
    assert.strictEqual(await countFor({ status: "remaining" }), 1);

    await Achievement.updateAchievedFromId(ids[1]);
    await Achievement.updateAchievedFromId(ids[2]);
    assert.strictEqual(await countFor({ status: "remaining" }), 0);
    assert.strictEqual(await countFor({ status: "completed" }), 1);

    // Once completed, the current tier is the top one
    const { chains } = await Achievement.getAchievementChainsRawFormat({
      group: "chain-group",
    });
    assert.strictEqual(chains[0].current.title, "Chain Test 3");

    // A chain matches the title search when any of its tiers does, and is
    // still summarized by its current tier with every tier counted
    const byTitle = await Achievement.getAchievementChainsRawFormat({
      title: "chain test 1",
    });
    assert.strictEqual(byTitle.chains.length, 1);
    assert.strictEqual(byTitle.chains[0].tierCount, 3);
    assert.strictEqual(byTitle.chains[0].current.title, "Chain Test 3");

    await assert.rejects(
      Achievement.getAchievementChainsRawFormat({ sortCriteria: "invalid" }),
    );
  });

  test("Achievement: getAchievementChainsRawFormat should paginate chains", async () => {
    const first = await Achievement.getAchievementChainsRawFormat({
      limit: 5,
      offset: 0,
      sortCriteria: "title",
      sortDirection: "ASC",
    });
    const second = await Achievement.getAchievementChainsRawFormat({
      limit: 5,
      offset: 5,
      sortCriteria: "title",
      sortDirection: "ASC",
    });
    assert.strictEqual(first.chains.length, 5);
    assert.strictEqual(second.chains.length, 5);
    const firstKeys = new Set(first.chains.map((c) => c.chain));
    for (const chain of second.chains) {
      assert.ok(!firstKeys.has(chain.chain));
    }
  });

  test("DailySession: getStatsSummary should return correct stats", async () => {
    const today = new Date().toISOString().split("T")[0];
    const yesterday = new Date(Date.now() - 86400000)
      .toISOString()
      .split("T")[0];
    const lastMonth = new Date(Date.now() - 30 * 86400000)
      .toISOString()
      .split("T")[0];

    await DailySession.getOrCreate(today, 100);
    await DailySession.getOrCreate(yesterday, 50);
    await DailySession.getOrCreate(lastMonth, 200);

    const stats = await DailySession.getStatsSummary(
      today,
      yesterday, // twoWeeksAgo
      today, // monthStart (so yesterday is excluded from monthly)
      today // yearStart
    );

    assert.strictEqual(stats.daily, 100);
    assert.strictEqual(stats.twoWeeks, 150); // today + yesterday
    assert.strictEqual(stats.monthly, 100); // only today
    assert.strictEqual(stats.total, 350);
  });
});
