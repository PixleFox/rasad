def ensure_schema(db):
    db.executescript('''
      CREATE TABLE IF NOT EXISTS inflation_rates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference_month TEXT NOT NULL,
        point_to_point REAL NOT NULL,
        annual_average REAL,
        source_name TEXT NOT NULL,
        source_url TEXT NOT NULL,
        published_at TEXT,
        fetched_at TEXT NOT NULL,
        UNIQUE(reference_month, source_name)
      );
      CREATE INDEX IF NOT EXISTS inflation_rates_latest_idx
        ON inflation_rates(fetched_at DESC);
    ''')


def latest_payload(db):
    ensure_schema(db)
    row = db.execute('''
      SELECT reference_month, point_to_point, annual_average, source_name,
             source_url, published_at, fetched_at
      FROM inflation_rates ORDER BY fetched_at DESC LIMIT 1
    ''').fetchone()
    return dict(row) if row else None
