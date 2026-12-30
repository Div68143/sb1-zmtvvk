// Account identity is a digest of a random 256-bit recovery key scoped to one app.
const random = () => crypto.randomUUID().replaceAll("-", "");
async function hash(s) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  ]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("");
}
function check(ok, message = "Invalid input") {
  if (!ok) throw new Error("user:" + message);
}
function text(v, n, required = true) {
  check(typeof v === "string" && (!required || v.trim()) && v.length <= n);
  return v.trim();
}
async function handle(b, db) {
  const { kind, op, id, key } = b;
  check(
    ["tasks", "events", "seats", "class"].includes(kind) &&
      /^[a-f0-9]{64}$/.test(key),
  );
  const actor = await hash(kind + ":" + key),
    now = Date.now(),
    slot = Math.floor(now / 60000);
  const stmt = (sql, ...args) => db.prepare(sql).bind(...args);
  async function project(row) {
    const owner = row.owner === actor,
      d = JSON.parse(row.data);
    const out = {
      id: row.id,
      owner,
      title: d.title,
      details: d.details,
      start: d.start,
      place: d.place,
      cap: d.cap,
      done: d.done,
      closed: d.closed,
    };
    const members = d.members || {};
    out.count = Object.keys(members).length;
    out.mine = members[actor] || null;
    if (kind === "seats")
      out.taken = Object.values(members).flatMap((m) => m.seats);
    if (owner) {
      out.people = Object.values(members);
      if (kind === "class" && !d.closed)
        out.code = (await hash(d.secret + slot)).slice(0, 10);
    }
    return out;
  }
  if (op === "list") {
    const rows = await stmt(
      "SELECT * FROM docs WHERE kind=? AND (owner=? OR id IN (SELECT doc FROM access WHERE actor=?)) ORDER BY updated DESC LIMIT 100",
      kind,
      actor,
      actor,
    ).all();
    return Promise.all(rows.results.map(project));
  }
  const fields = () => {
    const d = {
      title: text(b.title, 90),
      details: text(b.details || "", 1500, false),
      place: text(b.place || "", 100, false),
      start: text(b.start || "", 40, false),
      cap: kind === "seats" ? 100 : kind === "events" ? Number(b.cap) : 300,
    };
    check(Number.isInteger(d.cap) && d.cap >= 1 && d.cap <= 500);
    if (["events", "seats"].includes(kind))
      check(
        Date.parse(d.start) > now && d.place,
        "Enter a venue and future time.",
      );
    return d;
  };
  if (op === "new") {
    const item = {
      ...fields(),
      done: false,
      closed: false,
      secret: random(),
      members: {},
    };
    const doc = random().slice(0, 16);
    const created = await stmt(
      "INSERT INTO docs SELECT ?,?,?,?,1,? WHERE (SELECT count(*) FROM docs WHERE owner=?)<100",
      doc,
      kind,
      actor,
      JSON.stringify(item),
      now,
      actor,
    ).run();
    check(created.meta.changes, "Workspace full. Remove an older item.");
    return { id: doc };
  }
  check(/^[0-9a-f]{16}$/.test(id), "Check the invitation code.");
  const row = await stmt(
    "SELECT * FROM docs WHERE kind=? AND id=?",
    kind,
    id,
  ).first();
  check(row && (kind !== "tasks" || row.owner === actor), "Item unavailable.");
  const d = JSON.parse(row.data),
    owner = row.owner === actor;
  if (op === "read") return project(row);
  if (op === "delete") {
    check(owner);
    await db.batch([
      stmt("DELETE FROM docs WHERE id=? AND owner=?", id, actor),
      stmt("DELETE FROM access WHERE doc=?", id),
    ]);
    return {};
  }
  if (op === "edit") {
    check(owner && ["tasks", "events"].includes(kind));
    Object.assign(d, fields());
    check(
      d.cap >= Object.keys(d.members).length,
      "Capacity below registration count.",
    );
  } else if (op === "toggle") {
    check(owner && kind === "tasks");
    d.done = !d.done;
  } else if (op === "close") {
    check(owner && kind === "class");
    d.closed = true;
  } else if (op === "join") {
    check(kind !== "tasks" && !d.closed, "Session closed.");
    check(!d.members[actor], "Already registered.");
    check(Object.keys(d.members).length < d.cap, "At capacity.");
    if (kind === "class") {
      check(!owner, "Use a student workspace to check in.");
      check(
        b.code === (await hash(d.secret + slot)).slice(0, 10) ||
          b.code === (await hash(d.secret + (slot - 1))).slice(0, 10),
        "Code expired. Scan again.",
      );
    } else check(Date.parse(d.start) > now, "Registration closed.");
    const name = text(b.name, 42);
    check(
      /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(name),
      "Use letters or numbers for your name.",
    );
    const entry = { name, stamp: now, receipt: random().slice(0, 10) };
    if (kind === "seats") {
      const seats = b.seats;
      check(
        Array.isArray(seats) &&
          seats.length > 0 &&
          seats.length <= 6 &&
          new Set(seats).size === seats.length &&
          seats.every(
            (s) => typeof s === "string" && /^[A-J](10|[1-9])$/.test(s),
          ),
        "Choose 1–6 seats.",
      );
      const taken = Object.values(d.members).flatMap((m) => m.seats);
      check(
        !seats.some((s) => taken.includes(s)),
        "Seat taken. Refresh and choose again.",
      );
      entry.seats = seats;
    }
    d.members[actor] = entry;
  } else if (op === "leave") {
    check(
      ["seats", "events"].includes(kind) &&
        Date.parse(d.start) > now &&
        d.members[actor],
    );
    delete d.members[actor];
  } else check(false);
  const write = stmt(
    "UPDATE docs SET data=?,rev=rev+1,updated=? WHERE id=? AND rev=?",
    JSON.stringify(d),
    now,
    id,
    row.rev,
  );
  const ops = [write];
  if (op === "join")
    ops.push(
      stmt(
        "INSERT OR IGNORE INTO access SELECT ?,?,? WHERE changes()=1",
        actor + id,
        actor,
        id,
      ),
    );
  if (op === "leave")
    ops.push(stmt("DELETE FROM access WHERE id=? AND changes()=1", actor + id));
  const result = await db.batch(ops);
  check(
    result[0].meta.changes,
    "Someone else updated this item. Refresh and try again.",
  );
  return {};
}
export async function api(req, db) {
  const h = {
    "Access-Control-Allow-Origin": "https://div68143.github.io",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Cache-Control": "no-store",
  };
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST")
    return Response.json(
      { service: "Campus projects", ready: !!db },
      { headers: h },
    );
  try {
    const body = await req.text();
    check(body.length < 6000);
    return Response.json(
      { data: await handle(JSON.parse(body), db) },
      { headers: h },
    );
  } catch (e) {
    const error = e.message.startsWith("user:")
      ? e.message.slice(5)
      : "Unable to complete request.";
    return Response.json({ error }, { status: 400, headers: h });
  }
}
