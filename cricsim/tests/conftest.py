import time

import pytest


@pytest.fixture(autouse=True)
def _no_published_last_xis():
    """Auto's last-resort XIs come from the site; tests never read the site (a test that wants them sets its own)."""
    from cricsim import last_xis
    saved = dict(last_xis._cache)
    last_xis._cache.update(t=time.time(), xis={})
    yield
    last_xis._cache.clear()
    last_xis._cache.update(saved)
