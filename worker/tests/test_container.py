"""The worker image can trust extra root certificates (an antivirus or proxy that re-signs HTTPS)."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_dockerfile_adds_certificates_from_the_certs_folder() -> None:
    text = (ROOT / "worker" / "Dockerfile").read_text(encoding="utf-8")
    assert "COPY certs/ /usr/local/share/ca-certificates/extra/" in text
    assert "update-ca-certificates" in text
    # Before the install: pip itself downloads over HTTPS.
    assert text.index("update-ca-certificates") < text.index("pip install")


def test_pip_and_the_http_libraries_use_the_system_certificates() -> None:
    text = (ROOT / "worker" / "Dockerfile").read_text(encoding="utf-8")
    bundle = "/etc/ssl/certs/ca-certificates.crt"
    for name in ("PIP_CERT", "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE"):
        assert f"{name}={bundle}" in text


def test_the_certs_folder_exists_in_a_fresh_clone() -> None:
    assert (ROOT / "certs" / ".gitkeep").is_file()


def test_certificate_files_are_never_committed() -> None:
    ignored = (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
    assert "certs/*.crt" in ignored
    assert "certs/*.pem" in ignored
