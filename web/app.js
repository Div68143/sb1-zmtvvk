const $ = (id) => document.getElementById(id);
const kind = document.body.dataset.app;
const tasks = kind === "tasks",
  roll = kind === "class",
  seats = kind === "seats",
  events = kind === "events";
const labels = {
  tasks: "task",
  class: "session",
  events: "event",
  seats: "show",
};
const label = labels[kind];
const store = "campus-v1-" + kind;
const fresh = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
let key = localStorage.getItem(store) || fresh();
localStorage.setItem(store, key);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let selected = new Set(),
  items = [],
  current,
  editing,
  serial = 0,
  timer,
  noticeTimer;
const date = (v) =>
  new Date(v).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const local = (v) =>
  new Date(v - Date.prototype.getTimezoneOffset.call(new Date(v)) * 60000)
    .toISOString()
    .slice(0, 16);
const today = () => local(Date.now()).slice(0, 10);
const params = () => new URLSearchParams(location.hash.slice(1));
const codes = Array.from(
  { length: 100 },
  (_, i) => "ABCDEFGHIJ"[Math.floor(i / 10)] + ((i % 10) + 1),
);
function notify(s) {
  $("notice").textContent = s;
  $("notice").hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("notice").hidden = true), 7000);
}
async function api(op, data = {}) {
  const res = await fetch("https://div-campus-service.successfulcroissant512.chatgpt.site/api/campus", {
    method: "POST",
    credentials: "omit",
    body: JSON.stringify({ ...data, kind, key, op }),
  });
  const result = await res.json();
  if (!res.ok || result.error) throw Error(result.error || "Please retry.");
  return result.data;
}
function handle(fn) {
  return async (e) => {
    try {
      await fn(e);
    } catch (err) {
      notify(
        err.message === "Failed to fetch"
          ? "Connection unavailable. Please refresh."
          : err.message,
      );
    }
  };
}
function button(action, title, extra = "", id = "") {
  return `<button type="button" data-action="${action}" data-id="${id}" class="${extra}">${title}</button>`;
}
function field(
  name,
  title,
  type = "text",
  value = "",
  attr = 'required maxlength="90"',
) {
  return `<label>${title}<input name="${name}" type="${type}" value="${esc(value)}" ${attr}></label>`;
}
function go(id = "") {
  history.pushState(null, "", location.pathname + (id ? "#id=" + id : ""));
  selected.clear();
  $("editor").hidden = true;
  return refresh();
}
$("account").onclick = () => {
  $("manage").hidden = !$("manage").hidden;
  $("manage").open = true;
};
$("copyKey").onclick = handle(async () => {
  await navigator.clipboard.writeText(key);
  notify("Private key copied. Store it securely.");
});
function swap(k) {
  if (confirm("Save your current private key before switching. Continue?")) {
    localStorage.setItem(store, k);
    location.reload();
  }
}
$("newAccount").onclick = () => swap(fresh());
$("restore").onsubmit = (e) => {
  e.preventDefault();
  swap(e.target.elements.key.value);
};
$("add").onclick = () => edit();
function edit(item = {}) {
  editing = item.id;
  $("editor").hidden = false;
  $("editor").innerHTML =
    `<h2>${editing ? "Edit" : "New"} ${label}</h2><form id="save">${field("title", roll ? "Course and section" : "Title", "text", item.title)}
 ${events || seats ? `<div class="grid">${field("place", "Venue", "text", item.place)}${field("start", "Starts in your time zone", "datetime-local", item.start ? local(Date.parse(item.start)) : local(Date.now() + 86400000))}</div>` : ""}
 ${events ? field("cap", "Capacity", "number", item.cap || 50, "required min=1 max=500") : ""}
 ${tasks ? field("start", "Due date", "date", item.start, "") : ""}
 ${tasks || events ? `<label>${tasks ? "Notes" : "Description"}<textarea name="details" maxlength="1500">${esc(item.details)}</textarea></label>` : ""}
 <button>${editing ? "Update" : roll ? "Start session" : "Save " + label}</button> ${button("dismiss", "Cancel", "ghost")}</form>`;
  $("editor").querySelector("input").focus();
}
function status(x) {
  if (tasks)
    return x.done
      ? "Completed"
      : x.start && x.start < today()
        ? "Overdue"
        : "Open";
  if (roll) return x.closed ? "Closed" : "Open";
  if (Date.parse(x.start) <= Date.now()) return "Ended";
  if (seats) return x.cap - x.count + " seats free";
  return x.count + " / " + x.cap + " going";
}
function summary(x) {
  return `<div class="row"><small>${tasks ? esc(x.start || "No deadline") : roll ? (x.owner ? "Instructor" : "Student") : esc(x.place) + " · " + date(x.start)}</small><span class="pill">${status(x)}</span></div><h2>${esc(x.title)}</h2><pre>${esc(x.details)}</pre>`;
}
function renderList() {
  const search = $("search").value.trim().toLowerCase();
  let shown = items.slice();
  if (events && search) {
    const terms = (s) => s.toLowerCase().match(/[a-z0-9]{2,}/g) || [];
    const docs = shown.map((x) =>
      terms(x.title + " " + x.details + " " + x.place),
    );
    const vector = (words) => {
      const freq = new Map();
      for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
      let len = 0;
      for (const [w, n] of freq) {
        let v =
          n *
          (1 +
            Math.log(
              (docs.length + 1) /
                (1 + docs.filter((d) => d.includes(w)).length),
            ));
        freq.set(w, v);
        len += v * v;
      }
      for (const [w, v] of freq) freq.set(w, v / Math.sqrt(len));
      return freq;
    };
    const q = vector(terms(search));
    shown = shown
      .map((x, i) => [
        x,
        [...vector(docs[i])].reduce((s, [w, v]) => s + v * (q.get(w) || 0), 0),
      ])
      .filter((a) => a[1] > 0)
      .sort((a, b) => b[1] - a[1])
      .map((a) => a[0]);
  } else
    shown = shown.filter((x) =>
      (x.title + " " + x.details + " " + x.place)
        .toLowerCase()
        .includes(search),
    );
  if (tasks)
    shown.sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        (a.start || "9999").localeCompare(b.start || "9999"),
    );
  $("content").innerHTML =
    (items.length
      ? `<p class="muted">${tasks ? items.filter((x) => x.done).length + " of " + items.length + " tasks completed" : shown.length + " in your workspace"}</p>`
      : "") +
    `<div class="grid">${shown.map((x) => `<article class="task ${x.done ? "done" : ""}">${summary(x)}<div class="row">${tasks ? button("toggle", x.done ? "Reopen" : "Complete", "", x.id) + button("edit", "Edit", "ghost", x.id) + button("delete", "Delete", "danger", x.id) : button("open", x.owner ? "Manage" : x.mine ? "View registration" : "Open", "", x.id)}</div></article>`).join("")}</div>`;
  if (!shown.length)
    $("content").innerHTML =
      `<article><h2>${items.length ? "No matches" : "Your first " + label}</h2><p>${items.length ? "Try a different search." : tasks ? "Add a task with notes and an optional deadline." : roll ? "Teachers can start a class. Students can scan a QR or enter a session ID above." : "Create a " + label + " and send its link to a friend, or open a shared invitation."}</p>${!items.length ? button("add", "Create " + label) : ""}</article>`;
}
function seatMap(x) {
  return `<div class="stage">STAGE</div><div class="map">${codes.map((c) => `<button type="button" data-seat="${c}" aria-pressed="${selected.has(c)}" ${x.taken.includes(c) ? "disabled" : ""}>${c}</button>`).join("")}</div><p id="selection">Choose 1–6 seats. Grey seats are taken.</p>${button("pair", "Find adjacent pair", "ghost")}`;
}
function detail(x) {
  const invite = location.origin + location.pathname + "#id=" + x.id;
  let open = !x.closed && (roll || Date.parse(x.start) > Date.now());
  const qr = roll && x.owner && open;
  let code = params().get("code") || "";
  $("content").innerHTML = `<article>${summary(x)}
 ${
   x.owner
     ? `<div class="row">${events ? button("edit", "Edit event", "ghost", x.id) : ""}${roll && open ? button("close", "Close session") : ""}${button("delete", "Delete " + label, "danger", x.id)}</div>
 <p>Share this ${label} ID · <b>${x.id}</b></p><input class="linkbox" aria-label="Invite link" readonly value="${esc(invite)}">${button("copy", "Copy invitation", "ghost")}`
     : ""
 }
 ${qr ? '<div class="qr"><div id="qr"></div><div class="badge">' + x.code + "</div><p>Scan with a phone or enter the ID and rotating code. This view refreshes automatically.</p></div>" : ""}
 ${x.mine ? `<section><h2>${roll ? "Checked in" : seats ? "Your ticket" : "Going"} · ${esc(x.mine.name)}</h2>${seats ? "<h2>" + x.mine.seats.join(", ") + "</h2>" : ""}Reference · ${x.mine.receipt} · ${date(x.mine.stamp)}</section>${!roll && open ? button("leave", seats ? "Cancel booking" : "Cancel RSVP", "danger") : ""} ${seats ? button("print", "Print ticket", "ghost") : ""}` : open && !(roll && x.owner) ? `<form id="join">${seats ? seatMap(x) : ""}${field("name", roll ? "Student alias" : "Display name", "text", "", "required maxlength=42")}${roll ? field("code", "Current class code", "text", code, "required maxlength=10") : ""}<button>${roll ? "Mark present" : seats ? "Book seats" : "RSVP"}</button></form>` : ""}
 </article>${
   x.owner
     ? `<article><div class="row"><h2>${x.people.length} ${roll ? "present" : "registrations"}</h2>${button("csv", "Export CSV", "ghost")}</div>
 ${events ? `<p>Staffing suggestion · ${Math.max(1, Math.ceil(x.count / 30))} check-in volunteer(s) for the current guest list.</p>` : ""}
 <div class="rows">${x.people.map((m) => `<div class="row"><b>${esc(m.name)} ${m.seats?.join(", ") || ""}</b><span class="stamp">${date(m.stamp)}</span></div>`).join("")}</div></article>`
     : ""
 }`;
  if (qr) {
    const q = qrcode(0, "M");
    q.addData(invite + "&code=" + x.code);
    q.make();
    $("qr").innerHTML = q.createSvgTag(5, 20);
  }
}
async function refresh() {
  clearTimeout(timer);
  const id = tasks ? null : params().get("id"),
    version = ++serial;
  $("tools").innerHTML = id
    ? button("back", "← My workspace", "ghost")
    : `<input type="search" id="search" placeholder="${events ? "Rank my events by interest" : "Search my " + label + "s"}">${tasks ? "" : '<form id="invite"><input name="id" required placeholder="Enter ' + label + ' ID"><button>Open</button></form>'}`;
  if (id) {
    const x = await api("read", { id });
    if (version !== serial) return;
    current = x;
    selected.clear();
    detail(x);
    if (roll && x.owner && !x.closed)
      timer = setTimeout(handle(refresh), 15000);
  } else {
    current = null;
    const list = await api("list");
    if (version !== serial) return;
    items = list;
    $("search").oninput = renderList;
    renderList();
  }
}
function pick() {
  document
    .querySelectorAll("[data-seat]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", selected.has(b.dataset.seat)),
    );
  $("selection").textContent = "Selected · " + [...selected].join(", ");
}
document.addEventListener(
  "click",
  handle(async (e) => {
    const { action, id, seat } = e.target.dataset;
    if (seat) {
      if (selected.has(seat)) selected.delete(seat);
      else if (selected.size < 6) selected.add(seat);
      else notify("Six seats maximum.");
      pick();
      return;
    }
    if (!action) return;
    switch (action) {
      case "add":
        return edit();
      case "dismiss":
        $("editor").hidden = true;
        return;
      case "open":
        return go(id);
      case "back":
        return go();
      case "edit":
        return edit(current || items.find((x) => x.id === id));
      case "copy":
        await navigator.clipboard.writeText(
          document.querySelector(".linkbox").value,
        );
        return notify("Invitation copied.");
      case "print":
        return window.print();
      case "pair":
        for (let r = 0; r < 100; r += 10)
          for (let c of [4, 3, 5, 2, 6, 1, 7, 0, 8]) {
            const pair = codes.slice(r + c, r + c + 2);
            if (pair.every((s) => !current.taken.includes(s))) {
              selected = new Set(pair);
              return pick();
            }
          }
        return notify("No adjacent seats available.");
      case "csv": {
        const csv = [
          "Name,UTC,Reference,Seats",
          ...current.people.map((m) =>
            [
              m.name,
              new Date(m.stamp).toISOString(),
              m.receipt,
              m.seats?.join(" ") || "",
            ].join(","),
          ),
        ].join("\r\n");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
        a.download = label + "-roster.csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        return;
      }
      case "delete":
        if (confirm("Delete this " + label + " and any linked records?")) {
          await api("delete", { id });
          await go();
        }
        return;
      case "toggle":
      case "close":
      case "leave":
        if (action !== "toggle" && !confirm("Confirm this change?")) return;
        await api(action, { id: id || current.id });
        return refresh();
    }
  }),
);
document.addEventListener(
  "submit",
  handle(async (e) => {
    e.preventDefault();
    const f = e.target,
      values = Object.fromEntries(new FormData(f));
    if (f.id === "restore") return;
    if (f.id === "invite")
      return go(values.id.trim().split("id=").pop().split("&")[0]);
    const btn = f.querySelector("button:not([type=button])");
    btn.disabled = true;
    try {
      if (f.id === "save") {
        if ((events || seats) && values.start)
          values.start = new Date(values.start).toISOString();
        const r = await api(editing ? "edit" : "new", {
          ...values,
          id: editing,
        });
        await go(tasks ? "" : editing || r.id);
      } else if (f.id === "join") {
        await api("join", { ...values, id: current.id, seats: [...selected] });
        await refresh();
      }
    } finally {
      btn.disabled = false;
    }
  }),
);
window.onhashchange = handle(refresh);
$("reload").onclick = handle(refresh);
handle(refresh)();
