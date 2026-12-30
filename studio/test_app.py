import unittest, tempfile, re
from pathlib import Path
from app import app, init, one


class Flow(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        app.config.update(TESTING=True, DATABASE=Path(self.temp.name) / "test.db")
        init()
        self.a = app.test_client()
        self.b = app.test_client()
        for client, name in [(self.a, "host"), (self.b, "guest")]:
            client.get("/login")
            self.post(
                client, "/login", mode="register", name=name, password="sample-only"
            )

    def post(self, c, path, **data):
        with c.session_transaction() as s:
            data["csrf"] = s["csrf"]
        return c.post(path, data=data, follow_redirects=True)

    def test_csrf(self):
        self.assertEqual(self.a.post("/logout").status_code, 403)

    def test_flow(self):
        a, b = self.a, self.b
        from app import pin, time

        self.assertEqual(self.post(b, "/start").status_code, 403)
        self.post(a, "/start", title="CSE")
        self.assertEqual(a.get("/code/1").mimetype, "image/png")
        token = pin(1, int(time.time()) // 60)
        self.assertIn(
            b"expired", self.post(b, "/check", lesson=1, token="invalid").data
        )
        self.assertIn(b"recorded", self.post(b, "/check", lesson=1, token=token).data)
        self.assertIn(b"Already", self.post(b, "/check", lesson=1, token=token).data)
        self.assertIn(b"guest", a.get("/report/1").data)
        self.post(a, "/close/1")
        self.assertIn(b"closed", self.post(b, "/check", lesson=1, token=token).data)
