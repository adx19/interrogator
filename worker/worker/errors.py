"""Failures the user is shown. Each message is safe to show: no paths, keys or traces."""

from core.queue import PermanentError

MAX_BYTES = 50 * 1024 * 1024
MAX_FILES = 2000

NOT_FOUND = "Repository not found or private."
TOO_LARGE = "This project is larger than 50 MB."
TOO_MANY_FILES = "This project has more than 2,000 files."
UNSAFE = "This archive contains unsafe paths and was rejected."
DOWNLOAD_FAILED = "Couldn't download the project. Try again later."
UNREADABLE = "This archive couldn't be read."
INVALID_URL = "This isn't a valid GitHub repository URL."
NO_SOURCE = "No Python, JavaScript or TypeScript files found."
TOO_MANY_CHUNKS = "This project is too large: over 3,000 code sections."
UNEXPECTED = "Something went wrong. Try again later."


# Failures retrying can't fix: the job fails at once instead of trying 3 times.
PERMANENT = {
    NOT_FOUND,
    TOO_LARGE,
    TOO_MANY_FILES,
    UNSAFE,
    INVALID_URL,
    UNREADABLE,
    NO_SOURCE,
    TOO_MANY_CHUNKS,
}


class IngestError(Exception):
    """An ingest failure whose message is shown to the user as it is."""

    def __init__(self, user_message: str) -> None:
        super().__init__(user_message)
        self.user_message = user_message


class PermanentIngestError(IngestError, PermanentError):
    """An ingest failure that retrying can't fix."""


def ingest_error(user_message: str) -> IngestError:
    """The error to raise for a message: permanent if it is in PERMANENT."""
    if user_message in PERMANENT:
        return PermanentIngestError(user_message)
    return IngestError(user_message)
