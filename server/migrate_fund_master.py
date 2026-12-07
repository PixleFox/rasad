#!/usr/bin/env python3
"""Create/upgrade the permanent fund identity catalog and print QA results."""

import json

from fipiran_store import connect
from fund_master_store import bootstrap, catalog_health


def main():
    with connect() as db:
        bootstrap(db)
        db.commit()
        health = catalog_health(db)
        health['duplicateInsCodes'] = db.execute('''
          SELECT COUNT(*) AS count FROM (
            SELECT ins_code FROM fund_master
            WHERE status='active' AND ins_code IS NOT NULL AND ins_code != ''
            GROUP BY ins_code HAVING COUNT(*) > 1
          )
        ''').fetchone()['count']
        health['orphanSourceKeys'] = db.execute('''
          SELECT COUNT(*) AS count
          FROM fund_source_identity s
          LEFT JOIN fund_master f ON f.fund_id=s.fund_id
          WHERE f.fund_id IS NULL
        ''').fetchone()['count']
    print(json.dumps(health, ensure_ascii=False, sort_keys=True))


if __name__ == '__main__':
    main()
