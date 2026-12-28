"""Where originals, tables and releases live: a local folder or an S3-compatible bucket.

Keys never change meaning once written. Originals and tables are named after their
content, so an unchanged file is never stored twice and any release can be rebuilt.
"""
import json
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class LocalStore:
    def __init__(self, root):
        self.root = Path(root)

    def exists(self, key):
        return (self.root / key).exists()

    def put(self, key, path):
        target = self.root / key
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_name(target.name + ".part")
        shutil.copyfile(path, temporary)
        os.replace(temporary, target)

    def get(self, key, path):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(self.root / key, path)


class S3Store:
    """Cloudflare R2, MinIO or any other S3-compatible service."""

    def __init__(self, bucket, endpoint):
        import boto3

        self.bucket = bucket
        self.client = boto3.client("s3", endpoint_url=endpoint, region_name="auto")

    def exists(self, key):
        from botocore.exceptions import ClientError

        try:
            self.client.head_object(Bucket=self.bucket, Key=key)
            return True
        except ClientError as error:
            if error.response["Error"]["Code"] in ("404", "NoSuchKey", "NotFound"):
                return False
            raise

    def put(self, key, path):
        self.client.upload_file(str(path), self.bucket, key)

    def get(self, key, path):
        target = Path(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_name(target.name + ".part")
        self.client.download_file(self.bucket, key, str(temporary))
        os.replace(temporary, target)


def open_store():
    bucket = os.environ.get("ATLAS_BUCKET")
    if bucket:
        return S3Store(bucket, os.environ["ATLAS_BUCKET_ENDPOINT"])
    return LocalStore(os.environ.get("ATLAS_STORE", ROOT / ".data-store"))


def work_dir():
    path = Path(os.environ.get("ATLAS_WORK", ROOT / ".data-work"))
    path.mkdir(parents=True, exist_ok=True)
    return path


def read_json(store, key, default=None):
    if not store.exists(key):
        return default
    path = work_dir() / "json" / key.replace("/", "_")
    store.get(key, path)
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(store, key, data):
    path = work_dir() / "json" / key.replace("/", "_")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    store.put(key, path)
