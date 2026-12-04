from __future__ import annotations

from datetime import date, timedelta

import pytest

from app.recurring import MAX_CATCH_UP, add_periods, due_dates
from app.store import store


class TestSchedule:
    def test_monthly_clamps_to_month_end_and_returns_to_the_anchor_day(self):
        anchor = date(2026, 1, 31)
        assert add_periods(anchor, 1, "monthly") == date(2026, 2, 28)
        assert add_periods(anchor, 2, "monthly") == date(2026, 3, 31)
        assert add_periods(anchor, 13, "monthly") == date(2027, 2, 28)

    def test_yearly_handles_leap_day(self):
        assert add_periods(date(2024, 2, 29), 1, "yearly") == date(2025, 2, 28)
        assert add_periods(date(2024, 2, 29), 4, "yearly") == date(2028, 2, 29)

    def test_weekly(self):
        assert add_periods(date(2026, 5, 1), 3, "weekly") == date(2026, 5, 22)

    def test_catch_up_is_capped_to_the_newest_occurrences(self):
        dates, done = due_dates(date(2020, 1, 1), "monthly", 0, date(2026, 6, 15), None)
        assert len(dates) == MAX_CATCH_UP
        assert dates[-1] == date(2026, 6, 1)
        assert done == 78  # every missed period counts as done, generated or not

    def test_end_date_stops_generation(self):
        dates, done = due_dates(date(2026, 1, 1), "monthly", 0, date(2026, 12, 31), date(2026, 3, 15))
        assert dates == [date(2026, 1, 1), date(2026, 2, 1), date(2026, 3, 1)]
        assert done == 3


def _body(g, **overrides):
    body = {
        "description": "Rent",
        "amountCents": 90000,
        "payerId": g["alice_member"]["id"],
        "date": (date.today() - timedelta(days=70)).isoformat(),
        "splitMethod": "equal",
        "splitInput": {"method": "equal", "memberIds": [g["alice_member"]["id"], g["bob_member"]["id"]]},
        "category": "Housing",
        "frequency": "monthly",
    }
    body.update(overrides)
    return body


def _expenses(client, g):
    return client.get(f"/api/groups/{g['group']['id']}/expenses", headers=g["alice_headers"]).json()


class TestCreate:
    def test_backdated_template_generates_the_occurrences_that_are_due(self, client, group_with_members):
        g = group_with_members
        r = client.post(f"/api/groups/{g['group']['id']}/recurring", json=_body(g), headers=g["alice_headers"])
        assert r.status_code == 201, r.text
        generated = _expenses(client, g)
        assert len(generated) >= 3
        assert all(e["recurringId"] == r.json()["id"] for e in generated)
        assert all(sum(s["amountCents"] for s in e["splits"]) == 90000 for e in generated)
        assert r.json()["nextDue"] > date.today().isoformat()

    def test_running_the_generator_again_creates_nothing(self, client, group_with_members):
        g = group_with_members
        client.post(f"/api/groups/{g['group']['id']}/recurring", json=_body(g), headers=g["alice_headers"])
        before = len(_expenses(client, g))
        assert store.generate_due_expenses(date.today()) == 0
        assert len(_expenses(client, g)) == before

    def test_future_start_generates_nothing_yet(self, client, group_with_members):
        g = group_with_members
        future = (date.today() + timedelta(days=10)).isoformat()
        r = client.post(
            f"/api/groups/{g['group']['id']}/recurring", json=_body(g, date=future), headers=g["alice_headers"]
        )
        assert r.status_code == 201
        assert _expenses(client, g) == []
        assert r.json()["nextDue"] == future

    def test_rejects_unknown_member_bad_split_and_end_before_start(self, client, group_with_members):
        g = group_with_members
        url = f"/api/groups/{g['group']['id']}/recurring"
        assert client.post(url, json=_body(g, payerId="nobody"), headers=g["alice_headers"]).status_code == 400
        bad = _body(g, splitInput={"method": "exact", "amounts": [{"memberId": g["alice_member"]["id"], "amountCents": 1}]})
        assert client.post(url, json=bad, headers=g["alice_headers"]).status_code == 400
        past = (date.today() - timedelta(days=100)).isoformat()
        assert client.post(url, json=_body(g, endDate=past), headers=g["alice_headers"]).status_code == 400


class TestFromExpense:
    def _expense(self, client, g, day=None):
        r = client.post(
            f"/api/groups/{g['group']['id']}/expenses",
            json={
                "description": "Netflix",
                "amountCents": 1599,
                "payerId": g["alice_member"]["id"],
                "date": day or (date.today() - timedelta(days=40)).isoformat(),
                "splitMethod": "equal",
                "splitInput": {"method": "equal", "memberIds": [g["alice_member"]["id"], g["bob_member"]["id"]]},
            },
            headers=g["alice_headers"],
        )
        return r.json()

    def test_original_stays_as_occurrence_zero(self, client, group_with_members):
        g = group_with_members
        exp = self._expense(client, g)
        r = client.post(
            f"/api/groups/{g['group']['id']}/expenses/{exp['id']}/recurring",
            json={"frequency": "monthly"},
            headers=g["alice_headers"],
        )
        assert r.status_code == 201, r.text
        tid = r.json()["id"]
        expenses = _expenses(client, g)
        assert sum(1 for e in expenses if e["id"] == exp["id"]) == 1
        assert {e["recurringId"] for e in expenses} == {tid}
        assert len({e["date"] for e in expenses}) == len(expenses)  # no duplicate dates

    def test_cannot_make_it_recurring_twice_or_for_someone_elses(self, client, group_with_members):
        g = group_with_members
        exp = self._expense(client, g)
        url = f"/api/groups/{g['group']['id']}/expenses/{exp['id']}/recurring"
        assert client.post(url, json={"frequency": "weekly"}, headers=g["bob_headers"]).status_code == 403
        assert client.post(url, json={"frequency": "weekly"}, headers=g["alice_headers"]).status_code == 201
        assert client.post(url, json={"frequency": "weekly"}, headers=g["alice_headers"]).status_code == 409


class TestManage:
    def _template(self, client, g, **overrides):
        r = client.post(f"/api/groups/{g['group']['id']}/recurring", json=_body(g, **overrides), headers=g["alice_headers"])
        assert r.status_code == 201, r.text
        return r.json()

    def _update_body(self, g, **overrides):
        body = {
            "description": "Rent",
            "amountCents": 95000,
            "payerId": g["alice_member"]["id"],
            "splitMethod": "equal",
            "splitInput": {"method": "equal", "memberIds": [g["alice_member"]["id"], g["bob_member"]["id"]]},
            "frequency": "monthly",
            "active": True,
        }
        body.update(overrides)
        return body

    def test_edit_affects_future_occurrences_only(self, client, group_with_members):
        g = group_with_members
        t = self._template(client, g)
        existing = {e["id"]: e["amountCents"] for e in _expenses(client, g)}
        r = client.put(
            f"/api/groups/{g['group']['id']}/recurring/{t['id']}", json=self._update_body(g), headers=g["alice_headers"]
        )
        assert r.status_code == 200 and r.json()["amountCents"] == 95000
        assert {e["id"]: e["amountCents"] for e in _expenses(client, g)} == existing

    def test_only_the_creator_can_edit_or_delete(self, client, group_with_members):
        g = group_with_members
        t = self._template(client, g)
        url = f"/api/groups/{g['group']['id']}/recurring/{t['id']}"
        assert client.put(url, json=self._update_body(g), headers=g["bob_headers"]).status_code == 403
        assert client.delete(url, headers=g["bob_headers"]).status_code == 403
        assert len(client.get(f"/api/groups/{g['group']['id']}/recurring", headers=g["bob_headers"]).json()) == 1

    def test_delete_keeps_generated_expenses_detached(self, client, group_with_members):
        g = group_with_members
        t = self._template(client, g)
        count = len(_expenses(client, g))
        assert client.delete(
            f"/api/groups/{g['group']['id']}/recurring/{t['id']}", headers=g["alice_headers"]
        ).status_code == 204
        after = _expenses(client, g)
        assert len(after) == count and all(e["recurringId"] is None for e in after)

    def test_pause_stops_generation_and_resume_skips_what_was_missed(self, client, group_with_members):
        g = group_with_members
        start = (date.today() + timedelta(days=1)).isoformat()
        t = self._template(client, g, date=start, frequency="weekly")
        url = f"/api/groups/{g['group']['id']}/recurring/{t['id']}"
        client.put(url, json=self._update_body(g, frequency="weekly", active=False), headers=g["alice_headers"])
        # Time passes while paused.
        assert store.generate_due_expenses(date.today() + timedelta(days=60)) == 0
        r = client.put(url, json=self._update_body(g, frequency="weekly", active=True), headers=g["alice_headers"])
        assert r.json()["active"] is True
        assert _expenses(client, g) == []  # resuming did not back-fill; the first run is still ahead
        assert r.json()["nextDue"] >= date.today().isoformat()

    def test_template_ends_after_its_end_date(self, client, group_with_members):
        g = group_with_members
        start = date.today() - timedelta(days=75)
        t = self._template(client, g, date=start.isoformat(), endDate=(start + timedelta(days=35)).isoformat())
        assert t["active"] is False and t["nextDue"] is None
        assert len(_expenses(client, g)) == 2  # start and start+1 month


class TestRemovedMember:
    def test_member_named_by_a_template_cannot_be_removed(self, client, group_with_members):
        g = group_with_members
        future = (date.today() + timedelta(days=10)).isoformat()
        client.post(
            f"/api/groups/{g['group']['id']}/recurring",
            json=_body(
                g,
                date=future,
                splitInput={"method": "equal", "memberIds": [g["alice_member"]["id"], g["carol_member"]["id"]]},
            ),
            headers=g["alice_headers"],
        )
        r = client.delete(
            f"/api/groups/{g['group']['id']}/members/{g['carol_member']['id']}", headers=g["alice_headers"]
        )
        assert r.status_code == 409


class TestRobustness:
    def test_overflowing_schedules_are_never_due_instead_of_crashing(self):
        assert add_periods(date(2200, 12, 31), 10**7, "yearly") == date.max
        assert add_periods(date(2200, 12, 31), 10**9, "weekly") == date.max

    def test_unreasonable_dates_are_rejected(self, client, group_with_members):
        g = group_with_members
        url = f"/api/groups/{g['group']['id']}/recurring"
        assert client.post(url, json=_body(g, date="9999-12-31"), headers=g["alice_headers"]).status_code == 422
        assert client.post(url, json=_body(g, endDate="9999-12-31"), headers=g["alice_headers"]).status_code == 422

    def test_one_failing_template_does_not_block_the_others(self, client, group_with_members, monkeypatch):
        g = group_with_members
        for name in ("Rent", "Internet"):
            client.post(
                f"/api/groups/{g['group']['id']}/recurring",
                json=_body(g, description=name, date=(date.today() + timedelta(days=2)).isoformat()),
                headers=g["alice_headers"],
            )
        real = store._generate_one
        seen = []

        def flaky(template_id, today):
            seen.append(template_id)
            if len(seen) == 1:
                raise RuntimeError("boom")
            return real(template_id, today)

        monkeypatch.setattr(store, "_generate_one", flaky)
        assert store.generate_due_expenses(date.today() + timedelta(days=3)) == 1
        assert len(seen) == 2
