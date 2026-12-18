"""A small Turso (hosted SQLite) client that behaves like Python's sqlite3, for the deployed site.

Turso speaks SQLite, so every query in the app stays exactly the same. This module talks to it over
HTTPS (the "Hrana over HTTP" protocol, /v2/pipeline) with httpx, which the app already depends on,
and copies the parts of sqlite3 the app uses: execute / executemany / executescript, fetchone /
fetchall / iteration, lastrowid / rowcount, rows readable by name (row["title"]) and by position,
and transactions that are only saved by commit() (a request that fails half-way saves nothing).

Used only when TURSO_DATABASE_URL is set (see db.py); locally the app keeps its SQLite file.
"""
from __future__ import annotations

import base64
import re

import httpx


class Error(Exception):
    pass


class IntegrityError(Error):
    pass


class OperationalError(Error):
    pass


_http = httpx.Client(timeout=httpx.Timeout(30.0, connect=10.0))  # one client: connections are reused
_WRITE = re.compile(r"^\s*(insert|update|delete|replace)\b", re.I)


def _encode(v) -> dict:
    if v is None:
        return {"type": "null"}
    if isinstance(v, bool):
        return {"type": "integer", "value": str(int(v))}
    if isinstance(v, int):
        return {"type": "integer", "value": str(v)}
    if isinstance(v, float):
        return {"type": "float", "value": v}
    if isinstance(v, (bytes, bytearray, memoryview)):
        return {"type": "blob", "base64": base64.b64encode(bytes(v)).decode()}
    return {"type": "text", "value": str(v)}


def _decode(v: dict):
    t = v.get("type")
    if t == "integer":
        return int(v["value"])
    if t == "float":
        return float(v["value"])
    if t == "text":
        return v["value"]
    if t == "blob":
        return base64.b64decode(v.get("base64", ""))
    return None


class Row(tuple):
    """A result row: row[0], row["name"], dict(row) and `a, b = row` all work, like sqlite3.Row."""

    def __new__(cls, values, index: dict[str, int]):
        row = super().__new__(cls, values)
        row._index = index
        return row

    def __getitem__(self, key):
        if isinstance(key, str):
            try:
                return tuple.__getitem__(self, self._index[key])
            except KeyError:
                raise IndexError(f"No item with that key: {key}") from None
        return tuple.__getitem__(self, key)

    def keys(self) -> list[str]:
        return list(self._index)


class Cursor:
    def __init__(self, result: dict | None = None):
        result = result or {}
        names = [c.get("name") or "" for c in result.get("cols", [])]
        index = {}
        for i, n in enumerate(names):
            index.setdefault(n, i)
        self._rows = [Row([_decode(v) for v in r], index) for r in result.get("rows", [])]
        self._pos = 0
        self.description = tuple((n, None, None, None, None, None, None) for n in names) or None
        self.rowcount = result.get("affected_row_count", -1) if result else -1
        rid = result.get("last_insert_rowid")
        self.lastrowid = int(rid) if rid is not None else None

    def fetchone(self):
        if self._pos >= len(self._rows):
            return None
        self._pos += 1
        return self._rows[self._pos - 1]

    def fetchall(self) -> list:
        rest = self._rows[self._pos:]
        self._pos = len(self._rows)
        return rest

    def fetchmany(self, size: int = 1) -> list:
        part = self._rows[self._pos:self._pos + size]
        self._pos += len(part)
        return part

    def __iter__(self):
        while (row := self.fetchone()) is not None:
            yield row


class Connection:
    """One Turso stream. Like sqlite3: a write opens a transaction that commit() saves; close() without
    commit() throws the changes away."""

    def __init__(self, url: str, token: str = ""):
        url = url.strip()
        if url.startswith("libsql://"):
            url = "https://" + url[len("libsql://"):]
        self._base = url.rstrip("/")
        self._headers = {"Authorization": f"Bearer {token}"} if token else {}
        self._baton: str | None = None
        self._pending: list[dict] = []  # sent together with the next request, saves a round trip
        self.in_transaction = False

    # ---- protocol ----
    def _pipeline(self, requests: list[dict]) -> list[dict]:
        reqs = self._pending + requests
        soft = len(self._pending)  # queued settings: an error there must not break the real query
        self._pending = []
        try:
            r = _http.post(f"{self._base}/v2/pipeline", headers=self._headers,
                           json={"baton": self._baton, "requests": reqs})
        except httpx.HTTPError as e:
            raise OperationalError(f"Turso is unreachable: {e}") from e
        if r.status_code != 200:
            raise OperationalError(f"Turso answered HTTP {r.status_code}: {r.text[:300]}")
        data = r.json()
        self._baton = data.get("baton")
        if data.get("base_url"):
            self._base = data["base_url"].rstrip("/")
        out = []
        for i, res in enumerate(data.get("results", [])):
            if res.get("type") == "error" and i < soft:
                out.append({})
                continue
            if res.get("type") == "error":
                msg = res.get("error", {}).get("message", "unknown error")
                code = res.get("error", {}).get("code", "") or ""
                if "CONSTRAINT" in code.upper() or "constraint failed" in msg.lower():
                    raise IntegrityError(msg)
                raise OperationalError(msg)
            out.append(res.get("response") or {})
        return out[soft:]

    @staticmethod
    def _stmt(sql: str, params=()) -> dict:
        if isinstance(params, dict):
            args = {"named_args": [{"name": (k if k[:1] in ":@$" else ":" + k), "value": _encode(v)}
                                   for k, v in params.items()]}
        else:
            args = {"args": [_encode(v) for v in params]}
        return {"type": "execute", "stmt": {"sql": sql, "want_rows": True, **args}}

    def _begin_if_write(self, sql: str) -> list[dict]:
        if _WRITE.match(sql) and not self.in_transaction:
            self.in_transaction = True
            return [self._stmt("BEGIN")]
        return []

    # ---- sqlite3-like API ----
    def queue(self, sql: str) -> None:
        """Run `sql` together with the next statement (used for PRAGMA foreign_keys)."""
        self._pending.append(self._stmt(sql))

    def execute(self, sql: str, params=()) -> Cursor:
        reqs = self._begin_if_write(sql) + [self._stmt(sql, params)]
        res = self._pipeline(reqs)[-1]
        return Cursor(res.get("result"))

    def executemany(self, sql: str, seq_of_params) -> Cursor:
        stmts = [self._stmt(sql, p) for p in seq_of_params]
        if not stmts:
            return Cursor()
        res = self._pipeline(self._begin_if_write(sql) + stmts)
        total = sum(r.get("result", {}).get("affected_row_count", 0) for r in res if r.get("type") == "execute")
        cur = Cursor()
        cur.rowcount = total
        return cur

    def executescript(self, script: str) -> Cursor:
        self.commit()  # sqlite3 also commits before running a script
        self._pipeline([{"type": "sequence", "sql": script}])
        return Cursor()

    def commit(self) -> None:
        if self.in_transaction:
            self._pipeline([self._stmt("COMMIT")])
            self.in_transaction = False

    def rollback(self) -> None:
        if self.in_transaction:
            self._pipeline([self._stmt("ROLLBACK")])
            self.in_transaction = False

    def close(self) -> None:
        if self._baton is not None:  # closing the stream also drops an uncommitted transaction
            try:
                self._pending = []
                self._pipeline([{"type": "close"}])
            except Error:
                pass
        self._baton = None
        self.in_transaction = False


def connect(url: str, token: str = "") -> Connection:
    return Connection(url, token)
