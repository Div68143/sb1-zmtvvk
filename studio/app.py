"""Local multi-user app. Start with python app.py."""

import os, secrets, sqlite3, re, time, io, csv
from datetime import datetime
from pathlib import Path
from flask import (
    Flask,
    g,
    session,
    request,
    render_template,
    abort,
    redirect,
    flash,
    Response,
)
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__)
root = Path(__file__).parent
key = root / ".session-key"
if not key.exists():
    key.write_text(secrets.token_hex(32))
app.config.update(
    SECRET_KEY=key.read_text(),
    SESSION_COOKIE_SAMESITE="Lax",
    MAX_CONTENT_LENGTH=65000,
    DATABASE=root / "local.sqlite3",
)


def db():
    if "db" not in g:
        g.db = sqlite3.connect(app.config["DATABASE"], timeout=8)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys=ON")
    return g.db


@app.teardown_appcontext
def close(error):
    if "db" in g:
        g.db.close()


def init():
    with app.app_context():
        db().executescript(
            "CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,password TEXT,staff INTEGER);"
            + SCHEMA
        )


def query(sql, *args):
    return db().execute(sql, args)


def one(sql, *args):
    return query(sql, *args).fetchone()


def field(name, limit=100):
    value = request.form.get(name, "").strip()
    if not 0 < len(value) <= limit:
        abort(400)
    return value


def back(message, url="/"):
    flash(message)
    return redirect(url)


@app.before_request
def protect():
    if request.endpoint == "static":
        return
    g.token = session.setdefault("csrf", secrets.token_urlsafe())
    if request.method == "POST" and not secrets.compare_digest(
        request.form.get("csrf", "").encode(), g.token.encode()
    ):
        abort(403)
    g.user = one("SELECT id,name,staff FROM users WHERE id=?", session.get("id"))
    if not g.user and request.endpoint not in ("auth", "join"):
        return redirect("/login")


@app.route("/login", methods=["GET", "POST"])
def auth():
    if request.method == "GET":
        return render_template("login.html", title=TITLE)
    name = field("name", 32)
    password = request.form.get("password", "")
    if not re.fullmatch("[A-Za-z0-9._-]{3,32}", name):
        return back(
            "Use 3–32 letters, numbers, dots, underscores or hyphens.", "/login"
        )
    if request.form.get("mode") == "register":
        if not 8 <= len(password) <= 128:
            return back("Choose a password of 8–128 characters.", "/login")
        digest = generate_password_hash(password)
        try:
            with db():
                query(
                    "INSERT INTO users(name,password,staff) SELECT ?,?,NOT EXISTS(SELECT 1 FROM users)",
                    name,
                    digest,
                )
        except sqlite3.IntegrityError:
            return back("Username already in use.", "/login")
    user = one("SELECT * FROM users WHERE name=?", name)
    if not user or not check_password_hash(user["password"], password):
        return back("Check your username and password.", "/login")
    dest = session.get("dest", "/")
    session.clear()
    session["id"] = user["id"]
    return redirect(dest)


@app.post("/logout")
def logout():
    session.clear()
    return redirect("/login")


def export(rows):
    out = io.StringIO()
    writer = csv.writer(out)
    for row in rows:
        writer.writerow(
            [
                (
                    "'" + v
                    if isinstance(v, str) and v.startswith(("=", "+", "-", "@"))
                    else v
                )
                for v in row
            ]
        )
    return Response(
        out.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": 'attachment; filename="report.csv"'},
    )


TITLE = "Rollcall"
import qrcode

SCHEMA = """
CREATE TABLE IF NOT EXISTS lessons(id INTEGER PRIMARY KEY,title TEXT,opened INTEGER,closed INTEGER);
CREATE TABLE IF NOT EXISTS marks(lesson INTEGER REFERENCES lessons,student INTEGER REFERENCES users,stamp INTEGER,PRIMARY KEY(lesson,student));
"""


def teacher():
    if not g.user["staff"]:
        abort(403)


def pin(i, slot):
    import hmac

    return hmac.digest(app.secret_key.encode(), f"{i}/{slot}".encode(), "sha256").hex()[
        :10
    ]


def active(i):
    return one("SELECT * FROM lessons WHERE id=? AND closed IS NULL", i)


@app.get("/")
def home():
    if g.user["staff"]:
        lessons = query("SELECT * FROM lessons ORDER BY id DESC").fetchall()
        i = request.args.get("lesson", lessons[0]["id"] if lessons else 0)
        lesson = one("SELECT * FROM lessons WHERE id=?", i)
        slot = int(time.time()) // 60
        return render_template(
            "home.html",
            title=TITLE,
            lessons=lessons,
            lesson=lesson,
            code=pin(i, slot),
            marks=roster(i),
        )
    history = query(
        "SELECT title,datetime(stamp,'unixepoch') stamp FROM marks JOIN lessons ON lesson=lessons.id WHERE student=? ORDER BY stamp DESC",
        g.user["id"],
    ).fetchall()
    return render_template("home.html", title=TITLE, history=history)


def roster(i):
    return query(
        "SELECT name,datetime(stamp,'unixepoch') stamp FROM marks JOIN users ON student=users.id WHERE lesson=? ORDER BY stamp",
        i,
    ).fetchall()


@app.post("/start")
def start():
    teacher()
    with db():
        query(
            "INSERT INTO lessons(title,opened) VALUES(?,?)",
            field("title"),
            int(time.time()),
        )
    return redirect("/")


@app.post("/close/<int:i>")
def stop(i):
    teacher()
    with db():
        query(
            "UPDATE lessons SET closed=? WHERE id=? AND closed IS NULL",
            int(time.time()),
            i,
        )
    return redirect("/?lesson=" + str(i))


@app.get("/report/<int:i>")
def report(i):
    teacher()
    return export([["Student", "Checked in UTC"], *roster(i)])


@app.get("/code/<int:i>")
def code(i):
    teacher()
    if not active(i):
        abort(404)
    url = (
        os.getenv("PUBLIC_URL", request.host_url).rstrip("/")
        + f"/join/{i}/"
        + pin(i, int(time.time()) // 60)
    )
    buf = io.BytesIO()
    qrcode.make(url).save(buf, format="PNG")
    return Response(
        buf.getvalue(), mimetype="image/png", headers={"Cache-Control": "no-store"}
    )


@app.get("/join/<int:i>/<token>")
def join(i, token):
    if not g.user:
        session["dest"] = request.path
        return redirect("/login")
    return render_template("home.html", title=TITLE, invite=i, token=token)


@app.post("/check")
def check():
    if g.user["staff"]:
        abort(403)
    i = field("lesson")
    token = field("token", 10).lower()
    now = int(time.time())
    with db():
        query("BEGIN IMMEDIATE")
        if not active(i) or token not in (pin(i, now // 60), pin(i, now // 60 - 1)):
            return back("Session closed or code expired.")
        ok = query(
            "INSERT OR IGNORE INTO marks VALUES(?,?,?)", i, g.user["id"], now
        ).rowcount
    return back("Attendance recorded." if ok else "Already checked in.")


if __name__ == "__main__":
    init()
    app.run(host=os.getenv("HOST", "127.0.0.1"), port=5013)
