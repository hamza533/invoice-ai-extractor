"""Original files, behind one interface with three backends (SPEC section 4):
local volume (development), Postgres bytea (free demo host without a disk), Azure Blob (production).
"""

from pathlib import Path
from typing import Protocol

from sqlalchemy import delete, select, text

from app.config import Settings, get_settings
from app.db import session_scope
from app.models import StoredFile


class Storage(Protocol):
    name: str

    def put(self, key: str, data: bytes, content_type: str) -> None: ...
    def get(self, key: str) -> bytes: ...
    def delete(self, key: str) -> None: ...
    def check(self) -> None: ...


class LocalStorage:
    name = "local"

    def __init__(self, root: str) -> None:
        self.root = Path(root)

    def _path(self, key: str) -> Path:
        path = (self.root / key).resolve()
        if self.root.resolve() not in path.parents:
            raise ValueError("invalid storage key")
        return path

    def put(self, key: str, data: bytes, content_type: str) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def get(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)

    def check(self) -> None:
        self.root.mkdir(parents=True, exist_ok=True)


class PostgresStorage:
    name = "postgres"

    def put(self, key: str, data: bytes, content_type: str) -> None:
        with session_scope() as session:
            session.merge(StoredFile(key=key, data=data))

    def get(self, key: str) -> bytes:
        with session_scope() as session:
            data = session.scalar(select(StoredFile.data).where(StoredFile.key == key))
        if data is None:
            raise FileNotFoundError(key)
        return bytes(data)

    def delete(self, key: str) -> None:
        with session_scope() as session:
            session.execute(delete(StoredFile).where(StoredFile.key == key))

    def check(self) -> None:
        with session_scope() as session:
            session.execute(text("SELECT 1"))


class AzureBlobStorage:
    name = "azure_blob"

    def __init__(self, settings: Settings) -> None:
        from azure.storage.blob import BlobServiceClient

        if settings.azure_blob_connection_string:
            service = BlobServiceClient.from_connection_string(
                settings.azure_blob_connection_string
            )
        else:
            # Production: managed identity, no secret in app settings.
            from azure.identity import DefaultAzureCredential

            service = BlobServiceClient(
                settings.azure_blob_account_url, credential=DefaultAzureCredential()
            )
        self.container = service.get_container_client(settings.azure_blob_container)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        from azure.storage.blob import ContentSettings

        self.container.upload_blob(
            key, data, overwrite=True, content_settings=ContentSettings(content_type=content_type)
        )

    def get(self, key: str) -> bytes:
        return bytes(self.container.download_blob(key).readall())

    def delete(self, key: str) -> None:
        self.container.delete_blob(key, delete_snapshots="include")

    def check(self) -> None:
        self.container.get_container_properties()


_instances: dict[str, Storage] = {}


def get_storage(backend: str | None = None) -> Storage:
    settings = get_settings()
    backend = backend or settings.storage_backend
    if backend not in _instances:
        if backend == "local":
            _instances[backend] = LocalStorage(settings.local_storage_dir)
        elif backend == "postgres":
            _instances[backend] = PostgresStorage()
        elif backend == "azure_blob":
            _instances[backend] = AzureBlobStorage(settings)
        else:
            raise ValueError(f"unknown storage backend {backend}")
    return _instances[backend]
