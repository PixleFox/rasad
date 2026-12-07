"""Unit redenominations are not subscriptions. Never infer a confirmed action.

Each reviewed ledger entry requires fundId (instrument identity), effectiveDate,
factor (new units per old unit), source (official notice URL), status=confirmed.
Raw facts remain untouched; derived flows use comparable units. Suspicious,
unconfirmed discontinuities are unavailable, not fabricated zero flows.
"""
import json
import math
from pathlib import Path
from functools import lru_cache


def positive(value):
    try:
        value = float(value)
        return value if math.isfinite(value) and value > 0 else None
    except (TypeError, ValueError):
        return None


@lru_cache(maxsize=1)
def actions():
    return json.loads(Path(__file__).with_name('fund_unit_actions.json').read_text())['actions']


def adjustment_factor(fund_id, start, end, ledger=None):
    factor = 1.0
    for action in actions() if ledger is None else ledger:
        if (action.get('fundId') == fund_id and action.get('status') == 'confirmed'
                and str(action.get('source') or '').startswith('https://')
                and start and end and start < action.get('effectiveDate', '') <= end):
            value = positive(action.get('factor'))
            if value is None:
                raise ValueError('invalid confirmed unit adjustment')
            factor *= value
    return factor


def suspected_unit_action(units_start, units_end, nav_start, nav_end):
    values = [positive(v) for v in (units_start, units_end, nav_start, nav_end)]
    if any(v is None for v in values):
        return False
    us, ue, ns, ne = values
    unit_ratio, price_ratio = ue / us, ne / ns
    return ((unit_ratio >= 1.25 and price_ratio <= 0.8)
            or (unit_ratio <= 0.8 and price_ratio >= 1.25)) and abs(unit_ratio * price_ratio - 1) <= 0.15


def comparable_flow(fund_id, prior, current, start=None, end=None, ledger=None):
    if not prior:
        return None, 'missing_baseline'
    factor = adjustment_factor(fund_id, start, end, ledger)
    if factor == 1 and suspected_unit_action(prior['units'], current['units'], prior['nav'], current['nav']):
        return None, 'unit_action_unverified'
    return (current['units'] - prior['units'] * factor) * current['nav'], ('unit_action_adjusted' if factor != 1 else 'stored')


def comparable_return(start, end):
    """Never divide an adjusted index by a raw NAV or raw market price."""
    if start.get('_rasadReturnSource') != end.get('_rasadReturnSource'):
        return None
    basis_start, basis_end = start.get('_rasadReturnBasis'), end.get('_rasadReturnBasis')
    if basis_start != basis_end:
        return None
    sv = positive(start.get('_rasadReturnValue') or start.get('cancelNav'))
    ev = positive(end.get('_rasadReturnValue') or end.get('cancelNav'))
    if not sv or not ev:
        return None
    if basis_end == 'adjusted-index':
        return (ev / sv - 1) * 100
    if basis_end == 'raw-price':
        return None
    fund_id = end.get('_rasadIdentityKey') or ('ins:' + str(end['insCode']) if end.get('insCode') else '')
    factor = adjustment_factor(fund_id, str(start.get('_rasadReturnDate') or start.get('date') or '')[:10],
                               str(end.get('_rasadReturnDate') or end.get('date') or '')[:10])
    if factor == 1 and suspected_unit_action(start.get('investedUnits'), end.get('investedUnits'), sv, ev):
        return None
    return (ev * factor / sv - 1) * 100
