"""Account storage for tests never touches the installation's actual accounts."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))


@pytest.fixture(scope="session", autouse=True)
def isolated_accounts(tmp_path_factory):
    import server
    from auth import AuthStore
    original = server.AUTH_STORE
    server.AUTH_STORE = AuthStore(tmp_path_factory.mktemp("chrona-accounts") / "accounts.sqlite3")
    yield
    server.AUTH_STORE = original
