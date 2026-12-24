"""Scientific tests use an explicit valid session; access tests use raw TestClient."""
from fastapi.testclient import TestClient


class AuthenticatedClient(TestClient):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        import server
        if server.EXAMPLE_DEMO:
            user = server.AUTH_STORE.demo_user("Carolina Muñoz")
        else:
            with server.AUTH_STORE.database() as db:
                row = db.execute("SELECT * FROM users WHERE id='scientific-test-user'").fetchone()
                if row is None:
                    # This fixture identity has no usable password. Only this test
                    # client can provision its session directly in the test store.
                    db.execute("INSERT INTO users VALUES (?, ?, ?, NULL, NULL, 'personal', 0)",
                               ("scientific-test-user", "science@example.test", "Revisión científica"))
                user = {"id": "scientific-test-user"}
        token, self.csrf = server.AUTH_STORE.create_session(user["id"])
        self.cookies.set("chrona_v9_demo_session" if server.EXAMPLE_DEMO else "chrona_v9_session", token)

    def request(self, method, url, **kwargs):
        if method.upper() not in {"GET", "HEAD", "OPTIONS"}:
            headers = dict(kwargs.pop("headers", None) or {})
            headers.setdefault("X-CSRF-Token", self.csrf)
            kwargs["headers"] = headers
        return super().request(method, url, **kwargs)
