"""Read-only JSONL exporter used by import-staging.mjs.

The SQLite connection uses mode=ro and only SELECT/PRAGMA metadata operations.
No SQLite schema or rows are modified.
"""

import json
import sqlite3
import sys
from pathlib import Path


TABLES = [
    "users",
    "libraries",
    "subscriptions",
    "library_subscription_orders",  # May not exist in the older live DB file.
    "students",
    "attendance",
    "notices",
    "refresh_tokens",
    "pin_resets",
    "fee_payments",
    "expenses",
    "push_devices",
    "user_alerts",
    "privacy_consents",
    "data_deletion_requests",
    "fee_payment_submissions",
]
OPTIONAL_TABLES = {"library_subscription_orders"}


def quote_identifier(value):
    return '"' + value.replace('"', '""') + '"'


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/sqlite_to_postgres_export.py <sqlite-file>")
    source = Path(sys.argv[1]).resolve(strict=True)
    uri = f"{source.as_uri()}?mode=ro"
    connection = sqlite3.connect(uri, uri=True)
    connection.row_factory = sqlite3.Row
    try:
        available = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
            )
        }
        for table in TABLES:
            if table not in available:
                if table in OPTIONAL_TABLES:
                    print(json.dumps({"kind": "missing_optional", "table": table}), flush=True)
                    continue
                raise RuntimeError(f"Required SQLite table is missing: {table}")

            quoted = quote_identifier(table)
            columns = [row[1] for row in connection.execute(f"PRAGMA table_info({quoted})")]
            print(json.dumps({"kind": "table", "table": table, "columns": columns}), flush=True)
            cursor = connection.execute(f"SELECT rowid AS __sqlite_rowid, * FROM {quoted}")
            for row in cursor:
                print(
                    json.dumps(
                        {"kind": "row", "table": table, "row": dict(row)},
                        separators=(",", ":"),
                    ),
                    flush=True,
                )
    finally:
        connection.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"SQLite export failed: {error}", file=sys.stderr)
        raise
