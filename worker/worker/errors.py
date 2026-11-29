"""Failures the user is shown. Each message is safe to show: no paths, keys or traces."""

MAX_BYTES = 50 * 1024 * 1024
MAX_FILES = 2000

NOT_FOUND = "Repository not found or private."
TOO_LARGE = "This project is larger than 50 MB."
TOO_MANY_FILES = "This project has more than 2,000 files."
UNSAFE = "This archive contains unsafe paths and was rejected."
DOWNLOAD_FAILED = "Couldn't download the project. Try again later."
UNREADABLE = "This archive couldn't be read."
INVALID_URL = "This isn't a valid GitHub repository URL."
UNEXPECTED = "Something went wrong. Try again later."


class IngestError(Exception):
    """An ingest failure whose message is shown to the user as it is."""

    def __init__(self, user_message: str) -> None:
        super().__init__(user_message)
        self.user_message = user_message
