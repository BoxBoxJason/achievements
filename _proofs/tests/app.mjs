/** Activates the database of a fresh bundle of the extension. */
import { context, load, stubVscode } from "../harness.mjs";

export async function app(extra = {}, vscode = stubVscode(), storage = context()) {
  const m = await load(
    {
      model: "src/database/model/model",
      progression: "src/database/model/tables/Progression",
      achievement: "src/database/model/tables/Achievement",
      session: "src/database/model/tables/DailySession",
      controller: "src/database/controller/progressions",
      timespent: "src/database/controller/timespent",
      ...extra,
    },
    vscode,
  );
  await m.model.db_model.activate(storage);
  const value = async (name) =>
    (await m.progression.default.getProgressions({ name }))[0].value;
  return { ...m, context: storage, value, close: () => m.model.db_model.deactivate() };
}

export const settle = () => new Promise((resolve) => setImmediate(resolve));
