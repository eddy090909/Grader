// Regenerates supabase/seed.sql from seed/assignment.json.
import { readFileSync, writeFileSync } from "node:fs";
const a = JSON.parse(readFileSync("seed/assignment.json", "utf8"));
const q = (s) => "$seed$" + s + "$seed$";
writeFileSync(
  "supabase/seed.sql",
  `-- Generated from seed/assignment.json by \`npm run seed:sql\`.
insert into public.assignments (id, title, instructions, entry_filename, rubric_items, tests, rules)
values (${q(a.id)}, ${q(a.title)}, ${q(a.instructions)}, ${q(a.entry_filename)}, ${q(JSON.stringify(a.rubric_items))}::jsonb, ${q(JSON.stringify(a.tests))}::jsonb, ${q(JSON.stringify(a.rules))}::jsonb)
on conflict (id) do update set title = excluded.title, instructions = excluded.instructions, entry_filename = excluded.entry_filename,
  rubric_items = excluded.rubric_items, tests = excluded.tests, rules = excluded.rules, updated_at = now();
`,
);
console.log("Wrote supabase/seed.sql");
