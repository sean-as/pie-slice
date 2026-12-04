"""
Schedule arithmetic for recurring expenses. Pure functions; the store does
the generation (see Store.generate_due_expenses).
"""

from __future__ import annotations

import calendar
from datetime import date, timedelta

#: A template left unattended (or a long outage) generates at most this many
#: occurrences in one run; older missed ones are skipped, not back-filled.
MAX_CATCH_UP = 12


def add_periods(anchor: date, n: int, frequency: str) -> date:
    """
    The n-th occurrence after `anchor`. Month and year steps are always
    taken from the anchor, so a template anchored on the 31st lands on the
    last day of short months and returns to the 31st afterwards.
    """
    try:
        return _add_periods(anchor, n, frequency)
    except (OverflowError, ValueError):
        if frequency not in ("weekly", "monthly", "yearly"):
            raise
        return date.max  # past year 9999: effectively never due


def _add_periods(anchor: date, n: int, frequency: str) -> date:
    if frequency == "weekly":
        return anchor + timedelta(days=7 * n)
    if frequency == "monthly":
        months = anchor.year * 12 + (anchor.month - 1) + n
        year, month = divmod(months, 12)
        month += 1
    elif frequency == "yearly":
        year, month = anchor.year + n, anchor.month
    else:
        raise ValueError(f"unknown frequency {frequency!r}")
    return date(year, month, min(anchor.day, calendar.monthrange(year, month)[1]))


def due_dates(
    start: date, frequency: str, periods_done: int, today: date, end: date | None
) -> tuple[list[date], int]:
    """
    Occurrences from `periods_done` onward that fall on or before `today`
    (and `end`), capped to the newest MAX_CATCH_UP, plus the new
    `periods_done` (which counts the skipped ones too).
    """
    n = periods_done
    found: list[date] = []
    while True:
        due = add_periods(start, n, frequency)
        if due > today or (end is not None and due > end):
            break
        found.append(due)
        n += 1
    return found[-MAX_CATCH_UP:], n
