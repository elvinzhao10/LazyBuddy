from __future__ import annotations

import errno
import fcntl
import hashlib
import json
import os
import re
import stat
import tempfile
from pathlib import Path
from typing import Callable, Final, NoReturn
from urllib.parse import urlsplit

PLUGIN_ROOT = Path(__file__).resolve().parent.parent
CONTRACT = PLUGIN_ROOT / "contracts" / "automatic-tooling-contract.v1.json"
SIDECAR = CONTRACT.with_suffix(CONTRACT.suffix + ".sha256")
KEYCHAIN_SERVICE_PREFIX = "com.lazyseries.lazybuddy.credential"
KEYCHAIN_ACCOUNT = "v1"
POLICY_NAME: Final = "provider-policy.lazybuddy.v1.json"
LEGACY_HOST_REFERENCE: Final = re.compile(
    r"keychain://com\.lazyseries\.(lazybuddy|lazyqoder|lazyzcode|lazykimi|lazydeepseek)"
    r"\.credential\.[A-Za-z0-9_.-]+/v1"
)
TRAE_REFERENCE: Final = re.compile(
    r"(?:keychain:[A-Za-z0-9._/-]+|env:[A-Za-z_][A-Za-z0-9_]*|encrypted:[A-Za-z0-9._-]+)"
)
ENCRYPTED_REFERENCE = re.compile(r"^aesgcm:v1:keychain://[A-Za-z0-9._/-]+:[A-Za-z0-9_-]+$")


class PolicyError(Exception):
    def __init__(self, code: str, message: str) -> None:
        self.code = code
        self.message = message
        super().__init__(message)


def fail(code: str, message: str) -> NoReturn:
    raise PolicyError(code, message)


def config_path() -> Path:
    root = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "lazyseries"
    preferred = root / POLICY_NAME
    if preferred.exists() or preferred.is_symlink():
        return preferred
    legacy = root / "config.yaml"
    contents = read_private_config(legacy)
    if contents is None or is_trae_config(contents) or is_peer_config(contents):
        return preferred
    validate(contents)
    return legacy


def is_trae_config(value: object) -> bool:
    if not isinstance(value, dict) or not value or not set(value) <= {"selection", "priority", "endpoints", "credential_refs"}:
        return False
    selection, priority = value.get("selection", {}), value.get("priority", [])
    endpoints, references = value.get("endpoints", {}), value.get("credential_refs", {})
    if not (
        isinstance(selection, dict)
        and isinstance(priority, list)
        and all(isinstance(item, str) for item in priority)
        and isinstance(endpoints, dict)
        and isinstance(references, dict)
    ):
        return False
    for endpoint in endpoints.values():
        if not isinstance(endpoint, str):
            return False
        try:
            parsed = urlsplit(endpoint)
            if parsed.scheme != "https" or not parsed.hostname or parsed.username is not None:
                return False
        except ValueError:
            return False
    return all(isinstance(ref, str) and TRAE_REFERENCE.fullmatch(ref) for ref in references.values())


def is_peer_config(value: object) -> bool:
    if not isinstance(value, dict) or set(value) != {"schema_version", "credentials", "approvals"}:
        return False
    credentials = value["credentials"]
    if not isinstance(credentials, dict):
        return False
    hosts = {
        match.group(1)
        for reference in credentials.values()
        if isinstance(reference, str) and (match := LEGACY_HOST_REFERENCE.fullmatch(reference))
    }
    if len(hosts) != 1 or f"com.lazyseries.{next(iter(hosts))}.credential" == KEYCHAIN_SERVICE_PREFIX:
        return False
    validate(value, lambda ref: valid_reference(ref) or LEGACY_HOST_REFERENCE.fullmatch(ref) is not None)
    return True


def contract_digest() -> str:
    try:
        actual = hashlib.sha256(CONTRACT.read_bytes()).hexdigest()
        expected = SIDECAR.read_text(encoding="utf-8").split()[0]
        contract = json.loads(CONTRACT.read_text(encoding="utf-8"))
    except (FileNotFoundError, IndexError, json.JSONDecodeError):
        fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "contract is unreadable")
    if actual != expected or not re.fullmatch(r"[0-9a-f]{64}", expected):
        fail("AUTOMATIC_TOOLING_CHECKSUM_MISMATCH", "contract digest mismatch")
    if contract.get("schema") != "lazy-series.automatic-tooling.contract" or contract.get("schema_version") != 1:
        fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "contract schema is unsupported")
    return os.environ.get("LAZYBUDDY_CONTRACT_DIGEST", actual)


def default_config() -> dict[str, object]:
    return {"schema_version": 1, "credentials": {}, "approvals": []}


def valid_reference(value: str) -> bool:
    keychain = rf"keychain://{re.escape(KEYCHAIN_SERVICE_PREFIX)}\.[A-Za-z0-9_.-]+/{KEYCHAIN_ACCOUNT}"
    environment = r"env://[A-Z][A-Z0-9_]*"
    return bool(re.fullmatch(keychain, value) or re.fullmatch(environment, value) or ENCRYPTED_REFERENCE.fullmatch(value))


def validate(value: object, check_reference: Callable[[str], bool] = valid_reference) -> None:
    if not isinstance(value, dict) or type(value.get("schema_version")) is not int or value["schema_version"] != 1:
        fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "user config schema is unsupported")
    credentials = value.get("credentials")
    approvals = value.get("approvals")
    if not isinstance(credentials, dict) or not isinstance(approvals, list):
        fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "user config is malformed")
    for provider, reference in credentials.items():
        if not isinstance(provider, str) or not isinstance(reference, str) or not check_reference(reference):
            fail("AUTOMATIC_TOOLING_PERMISSION_DENIED", "user config may contain only credential references")
    for entry in approvals:
        if not isinstance(entry, dict) or set(entry) != {"workspace", "capability", "provider", "decision", "scope", "digest"}:
            fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "approval ledger is malformed")
        if not all(isinstance(item, str) for item in entry.values()):
            fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "approval ledger contains invalid fields")
        if entry["decision"] not in ("allow", "deny") or entry["scope"] not in ("once", "workspace", "deny"):
            fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "approval ledger contains an invalid decision")


def read_private_config(path: Path) -> object:
    try:
        descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        return None
    except OSError as error:
        if error.errno == errno.ELOOP:
            fail("AUTOMATIC_TOOLING_PERMISSION_DENIED", "user config must be a non-symlink mode 0600 file")
        fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "user config is unreadable")
    with os.fdopen(descriptor, encoding="utf-8") as config_file:
        info = os.fstat(config_file.fileno())
        if not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) != 0o600:
            fail("AUTOMATIC_TOOLING_PERMISSION_DENIED", "user config must be a non-symlink mode 0600 file")
        try:
            value = json.load(config_file)
        except (OSError, ValueError, RecursionError):
            fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "user config is malformed")
        if not isinstance(value, dict):
            fail("AUTOMATIC_TOOLING_UNKNOWN_SCHEMA", "user config is malformed")
        return value


def read_config(path: Path) -> dict[str, object]:
    value = read_private_config(path)
    if value is None:
        return default_config()
    validate(value)
    return value

def write_config(path: Path, value: dict[str, object]) -> None:
    validate(value)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(path.parent, 0o700)
    lock_path = path.with_suffix(".lock")
    with open(lock_path, "a", encoding="utf-8") as lock:
        os.chmod(lock_path, 0o600)
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        descriptor, temporary = tempfile.mkstemp(prefix="config.", dir=path.parent)
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8") as output:
                json.dump(value, output, sort_keys=True, separators=(",", ":"))
                output.write("\n")
            os.chmod(temporary, 0o600)
            os.replace(temporary, path)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)


def workspace_id(raw: str) -> str:
    candidate = Path(raw)
    if not candidate.is_absolute() or not candidate.is_dir() or candidate.is_symlink():
        fail("AUTOMATIC_TOOLING_PERMISSION_DENIED", "workspace must be an existing absolute non-symlink directory")
    return hashlib.sha256(str(candidate.resolve()).encode("utf-8")).hexdigest()
