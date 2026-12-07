#!/usr/bin/env python3
"""Shared database connection with SQLite and PostgreSQL compatibility.

SQLite remains the zero-config development/test backend. Production selects
PostgreSQL by setting RASAD_DATABASE_URL.  The small compatibility wrapper lets
the existing data stores keep their parameterized SQL while the migration is
rolled out without a flag day rewrite.
"""

from __future__ import annotations

import os
import re
import sqlite3
from collections.abc import Mapping


DATABASE_URL = os.getenv('RASAD_DATABASE_URL', '').strip()


def _postgres_url() -> str:
    value = os.getenv('RASAD_DATABASE_URL', DATABASE_URL).strip()
    return value if value.startswith(('postgres://', 'postgresql://')) else ''


def is_postgres(connection=None) -> bool:
    if connection is not None:
        return bool(getattr(connection, 'is_postgres', False))
    return bool(_postgres_url())


def _translate_sql(sql: str) -> str:
    sql = re.sub(r'\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b', 'BIGSERIAL PRIMARY KEY', sql, flags=re.I)
    sql = re.sub(r'\bINSERT\s+OR\s+IGNORE\s+INTO\b', 'INSERT INTO', sql, flags=re.I)
    sql = re.sub(r'\bMAX\(last_seen\s*,\s*\?\)', 'GREATEST(last_seen, ?)', sql, flags=re.I)
    sql = re.sub(
        r'\bMAX\(([^,()]+),\s*(excluded\.[^)]+)\)',
        r'GREATEST(\1, \2)',
        sql,
        flags=re.I,
    )
    sql = sql.replace('?', '%s')
    if re.search(r'^\s*INSERT\s+INTO\s+fund_identity_change_log\b', sql, flags=re.I) and 'ON CONFLICT' not in sql.upper():
        sql = sql.rstrip().rstrip(';') + ' ON CONFLICT DO NOTHING'
    return sql


class CompatRow(Mapping):
    def __init__(self, columns, values):
        self._columns = tuple(columns)
        self._values = tuple(values)
        self._data = dict(zip(self._columns, self._values))

    def __getitem__(self, key):
        if isinstance(key, int):
            return self._values[key]
        return self._data[key]

    def __iter__(self):
        return iter(self._columns)

    def __len__(self):
        return len(self._columns)

    def keys(self):
        return self._data.keys()


class PostgresCursor:
    def __init__(self, cursor):
        self._cursor = cursor
        self.lastrowid = None

    @property
    def rowcount(self):
        return self._cursor.rowcount

    def _row(self, value):
        if value is None:
            return None
        columns = [item.name if hasattr(item, 'name') else item[0] for item in self._cursor.description]
        return CompatRow(columns, value)

    def fetchone(self):
        return self._row(self._cursor.fetchone())

    def fetchall(self):
        values = self._cursor.fetchall()
        if not self._cursor.description:
            return values
        columns = [item.name if hasattr(item, 'name') else item[0] for item in self._cursor.description]
        return [CompatRow(columns, value) for value in values]

    def __iter__(self):
        for value in self._cursor:
            yield self._row(value)


class PostgresConnection:
    is_postgres = True

    def __init__(self, connection):
        self._connection = connection
        self.row_factory = None

    def execute(self, sql, params=()):
        pragma = re.match(r'^\s*PRAGMA\s+table_info\(([^)]+)\)', sql, flags=re.I)
        if pragma:
            table = pragma.group(1).strip(' \"\'')
            cursor = self._connection.cursor()
            cursor.execute('''
              SELECT ordinal_position - 1 AS cid, column_name AS name,
                     data_type AS type, CASE WHEN is_nullable='NO' THEN 1 ELSE 0 END AS notnull,
                     column_default AS dflt_value, 0 AS pk
              FROM information_schema.columns
              WHERE table_schema='public' AND table_name=%s
              ORDER BY ordinal_position
            ''', (table,))
            return PostgresCursor(cursor)
        if re.match(r'^\s*PRAGMA\b', sql, flags=re.I):
            cursor = self._connection.cursor()
            cursor.execute('SELECT 1 WHERE FALSE')
            return PostgresCursor(cursor)
        cursor = self._connection.cursor()
        cursor.execute(_translate_sql(sql), tuple(params or ()))
        return PostgresCursor(cursor)

    def executescript(self, script):
        cursor = self._connection.cursor()
        statements = [item.strip() for item in script.split(';') if item.strip()]
        for statement in statements:
            if re.match(r'^PRAGMA\b', statement, flags=re.I):
                continue
            cursor.execute(_translate_sql(statement))
        return PostgresCursor(cursor)

    def executemany(self, sql, parameters):
        cursor = self._connection.cursor()
        cursor.executemany(_translate_sql(sql), parameters)
        return PostgresCursor(cursor)

    def commit(self):
        self._connection.commit()

    def rollback(self):
        self._connection.rollback()

    def close(self):
        self._connection.close()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback):
        if exc_type is None:
            self.commit()
        else:
            self.rollback()
        self.close()


def connect(path=None, timeout=30):
    url = _postgres_url()
    if url:
        try:
            import psycopg2
        except ImportError as exc:
            raise RuntimeError('PostgreSQL selected but psycopg2 is not installed') from exc
        connection = psycopg2.connect(url, connect_timeout=max(1, int(timeout)))
        # Read-only API requests must not linger as ``idle in transaction``.
        # Writers already use explicit statements/upserts, so statement-level
        # autocommit is the safer production default for this compatibility
        # layer and prevents avoidable relation-lock pileups under concurrency.
        connection.autocommit = True
        return PostgresConnection(connection)
    database_path = path or os.getenv('RASAD_DB_PATH', '/var/lib/rasad/leads.db')
    connection = sqlite3.connect(database_path, timeout=timeout)
    connection.row_factory = sqlite3.Row
    connection.execute('PRAGMA journal_mode=WAL')
    connection.execute('PRAGMA busy_timeout=30000')
    return connection


def insert_returning_id(connection, sql, params=()):
    if is_postgres(connection):
        row = connection.execute(sql.rstrip().rstrip(';') + ' RETURNING id', params).fetchone()
        return row['id']
    return connection.execute(sql, params).lastrowid
