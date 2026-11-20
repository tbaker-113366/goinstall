import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, errorCode, pool, seedCompany, type SeedCompany } from "./helpers";

let a: SeedCompany;
let b: SeedCompany;

beforeAll(async () => {
  a = await seedCompany("Tests");
  b = await seedCompany("Other tests");
});
afterAll(() => pool.end());

describe("tasks", () => {
  it("the office shares one list: anyone adds, sees, edits and ticks off tasks", async () => {
    const id = randomUUID();
    await asUser(a.users.office, (c) => c.query("insert into tasks (id, title, assigned_to, project_id, due_at, remind_at) values ($1, 'Call about scaffold', $2, $3, now() + interval '1 day', now())", [id, a.users.admin, a.projectId]), { commit: true });
    expect((await asUser(a.users.admin, (c) => c.query("select title from tasks"))).rows).toEqual([{ title: "Call about scaffold" }]);
    await asUser(a.users.admin, (c) => c.query("update tasks set done_at = now() where id = $1", [id]), { commit: true });
    expect((await asUser(a.users.office, (c) => c.query("select done_at is not null as done from tasks where id = $1", [id]))).rows).toEqual([{ done: true }]);
    await asUser(a.users.office, (c) => c.query("delete from tasks where id = $1", [id]), { commit: true });
    expect((await asUser(a.users.admin, (c) => c.query("select 1 from tasks where id = $1", [id]))).rowCount).toBe(0);
  });

  it("is hidden from installers, subcontractors and other companies", async () => {
    await asUser(a.users.office, (c) => c.query("insert into tasks (title, assigned_to) values ('Order kit', $1)", [a.users.office]), { commit: true });
    expect((await asUser(a.users.installer, (c) => c.query("select 1 from tasks"))).rowCount).toBe(0);
    expect((await asUser(a.users.subcontractor, (c) => c.query("select 1 from tasks"))).rowCount).toBe(0);
    expect(await errorCode(asUser(a.users.installer, (c) => c.query("insert into tasks (title, assigned_to) values ('x', $1)", [a.users.installer])))).toBe("42501");
    expect((await asUser(b.users.admin, (c) => c.query("select 1 from tasks"))).rowCount).toBe(0);
    // Another company's people and projects can't be named.
    expect(await errorCode(asUser(b.users.office, (c) => c.query("insert into tasks (title, assigned_to) values ('x', $1)", [a.users.office])))).toBe("23503");
    expect(await errorCode(asUser(b.users.office, (c) => c.query("insert into tasks (title, assigned_to, project_id) values ('x', $1, $2)", [b.users.office, a.projectId])))).toBe("23503");
  });

  it("needs a title", async () => {
    expect(await errorCode(asUser(a.users.office, (c) => c.query("insert into tasks (title, assigned_to) values ('  ', $1)", [a.users.office])))).toBe("23514");
  });

  it("keeps the reminder token out of reach", async () => {
    expect(await errorCode(asUser(a.users.admin, (c) => c.query("select value from private.app_settings")))).toBe("42501");
  });
});
