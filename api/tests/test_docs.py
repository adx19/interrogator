import pytest
from fastapi.testclient import TestClient

from api.main import app


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_public_docs_are_off(path: str) -> None:
    response = TestClient(app).get(path)

    assert response.status_code == 404
