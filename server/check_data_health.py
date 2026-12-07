#!/usr/bin/env python3
"""Emit a durable alert when a production data contract is violated."""

import json
import logging
import os
import urllib.request
from pathlib import Path

from data_pipeline import health_payload
from db import connect


ALERT_PATH = Path(os.getenv('RASAD_DATA_ALERT_PATH', '/var/lib/rasad/data-health-alert.json'))


def main():
    with connect() as db:
        payload = health_payload(db)
    ALERT_PATH.parent.mkdir(parents=True, exist_ok=True)
    ALERT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf-8')
    if payload['status'] == 'healthy':
        return
    message = json.dumps({
        'event': 'rasad_data_pipeline_degraded',
        'checkedAt': payload['checkedAt'],
        'datasets': payload['unhealthyDatasets'],
    }, ensure_ascii=False)
    logging.critical(message)
    webhook = os.getenv('RASAD_ALERT_WEBHOOK', '').strip()
    if webhook:
        request = urllib.request.Request(webhook, data=message.encode(), headers={'Content-Type': 'application/json'})
        urllib.request.urlopen(request, timeout=10).read()
    raise SystemExit(2)


if __name__ == '__main__':
    main()
