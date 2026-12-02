#!/usr/bin/env python3
"""Export a consistent snapshot of one existing Orbit Desktop account for the web importer."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
import uuid

# Keep the export restricted to user-facing records. Browser/session/runtime state
# and pending provider or credit operations must never cross into the web worker.
COLUMNS = {
    "user_profile": "id name school graduation_year academic_standing_json field fields_json resume_text profile_json intro_text email_exemplar_json style_instructions venture_json",
    "campaigns": "id name goal_json mission_text target_count successful_count status first_draft_reviewed created_at",
    "prospects": "id campaign_id name company title location linkedin_url email email_status qualification_score qualification_reason email_subject email_body status status_detail created_at sent_at replied_at reply_kind reply_checked_at gmail_draft_saved_at gmail_draft_id gmail_message_id gmail_thread_id",
    "saved_prompts": "id label text created_at outreach_json",
    "outreach_suppressions": "email reason source_prospect_id created_at",
    "activity": "id campaign_id timestamp kind message prospect_name",
    "campaign_outcomes": "id campaign_id event_type event_key created_at",
    "prospect_transitions": "id prospect_id campaign_id dimension from_state to_state source reason created_at",
}
PAGE_BYTES = 384 * 1024
MAX_PAGES = 2048


def compact(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def export(db_path):
    path = db_path.expanduser().resolve(strict=True)
    if path.name != "recruiting-agent.sqlite":
        raise ValueError("Choose the account's recruiting-agent.sqlite file.")
    directory = path.parent
    if directory.parent.name == "accounts":
        namespace, root = directory.name, directory.parent.parent
    else:
        namespace, root = (directory / "legacy-workspace-owner").read_text().strip(), directory
    if not re.fullmatch("[a-f0-9]{64}", namespace):
        raise ValueError("Choose an account-owned workspace. Sign in on Desktop to verify its owner.")
    install = str(uuid.UUID((root / "install-id").read_text().strip()))
    pages, counts = [], {}

    def flush(table, rows):
        page = compact({"table": table, "rows": rows})
        if len(page.encode()) > PAGE_BYTES or len(pages) >= MAX_PAGES:
            raise ValueError("Export exceeds this importer’s size limit. The source remains available.")
        pages.append(page)

    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    try:
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError("SQLite integrity check failed.")
        schema = db.execute("PRAGMA user_version").fetchone()[0]
        if not 0 <= schema <= 21:
            raise ValueError("The Desktop schema is newer than this export tool.")
        tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {"user_profile", "campaigns", "prospects"} <= tables:
            raise ValueError("Unrecognized Orbit database.")
        for table, fields in COLUMNS.items():
            counts[table] = 0
            if table not in tables:
                continue
            available = {row[1] for row in db.execute(f'PRAGMA table_info("{table}")')}
            columns = [field for field in fields.split() if field in available]
            key = "email" if table == "outreach_suppressions" else "id"
            if key not in columns:
                raise ValueError(f"Unrecognized identity column in {table}.")
            rows, size = [], 64
            for values in db.execute(f'SELECT {",".join(columns)} FROM "{table}" ORDER BY {key}'):
                row = dict(zip(columns, values))
                row_size = len(compact(row).encode()) + 1
                if rows and (size + row_size > PAGE_BYTES or len(rows) == 200):
                    flush(table, rows)
                    rows, size = [], 64
                rows.append(row)
                size += row_size
                counts[table] += 1
            if rows:
                flush(table, rows)
    finally:
        db.close()
    return {"manifest": {"format": 1, "schema": schema, "owner": namespace,
                         "installation": install, "counts": counts,
                         "hashes": [digest(page) for page in pages]}, "pages": pages}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("output", type=Path, help="New private JSON export file")
    args = parser.parse_args()
    bundle = export(args.database)
    # Never overwrite an earlier backup; publish only a completely written file.
    output = args.output.expanduser().absolute()
    handle = tempfile.NamedTemporaryFile(dir=output.parent, mode="w", encoding="utf8", delete=False)
    try:
        with handle:
            json.dump(bundle, handle, ensure_ascii=False, separators=(",", ":"))
            handle.flush()
            os.fsync(handle.fileno())
        os.link(handle.name, output)
    finally:
        os.unlink(handle.name)
    print(f"Exported {sum(bundle['manifest']['counts'].values())} records in {len(bundle['pages'])} pages.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, sqlite3.Error) as error:
        sys.exit(f"Export failed: {error}")
