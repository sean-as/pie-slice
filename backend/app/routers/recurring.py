from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status

from app.auth import get_current_user, require_group_membership, require_members
from app.domain import SplitValidationError, resolve_splits
from app.models import (
    Group,
    RecurringCreateInput,
    RecurringExpense,
    RecurringUpdateInput,
    Split,
)
from app.store import StoredUser, new_id, store

router = APIRouter(prefix="/groups/{group_id}/recurring", tags=["recurring"])


def _splits_or_400(group: Group, payer_id: str, amount_cents: int, split_input) -> list[Split]:
    require_members(group, [payer_id])
    try:
        splits = resolve_splits(amount_cents, split_input)
    except SplitValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    require_members(group, [s.member_id for s in splits])
    return splits


def _find_or_404(group_id: str, recurring_id: str) -> RecurringExpense:
    found = store.find_recurring(group_id, recurring_id)
    if found is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recurring expense not found.")
    return found


def _require_creator(template: RecurringExpense, user: StoredUser) -> None:
    if template.created_by_user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the person who set this up can change it.",
        )


def _check_end(start: date, end: date | None) -> None:
    if end is not None and end < start:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The end date is before the start date.")


@router.get("", response_model=list[RecurringExpense])
def list_recurring(group: Group = Depends(require_group_membership)) -> list[RecurringExpense]:
    return store.list_recurring(group.id)


@router.post("", response_model=RecurringExpense, status_code=status.HTTP_201_CREATED)
def create_recurring(
    body: RecurringCreateInput,
    group: Group = Depends(require_group_membership),
    current_user: StoredUser = Depends(get_current_user),
) -> RecurringExpense:
    _check_end(body.date, body.end_date)
    splits = _splits_or_400(group, body.payer_id, body.amount_cents, body.split_input)
    template = RecurringExpense(
        id=new_id(),
        group_id=group.id,
        description=body.description.strip() or "Expense",
        amount_cents=body.amount_cents,
        payer_id=body.payer_id,
        split_method=body.split_method,
        splits=splits,
        category=(body.category or "").strip() or None,
        frequency=body.frequency,
        start_date=body.date,
        end_date=body.end_date,
        active=True,
        needs_attention=False,
        created_by_user_id=current_user.id,
    )
    store.add_recurring(template, start_date=body.date)
    store.generate_due_expenses(date.today(), group_id=group.id)  # the first occurrence may be due now
    return _find_or_404(group.id, template.id)


@router.put("/{recurring_id}", response_model=RecurringExpense)
def update_recurring(
    recurring_id: str,
    body: RecurringUpdateInput,
    group: Group = Depends(require_group_membership),
    current_user: StoredUser = Depends(get_current_user),
) -> RecurringExpense:
    existing = _find_or_404(group.id, recurring_id)
    _require_creator(existing, current_user)
    _check_end(existing.start_date, body.end_date)
    splits = _splits_or_400(group, body.payer_id, body.amount_cents, body.split_input)
    updated = existing.model_copy(
        update={
            "description": body.description.strip() or "Expense",
            "amount_cents": body.amount_cents,
            "payer_id": body.payer_id,
            "split_method": body.split_method,
            "splits": splits,
            "category": (body.category or "").strip() or None,
            "frequency": body.frequency,
            "end_date": body.end_date,
            "active": body.active,
        }
    )
    store.update_recurring(group.id, recurring_id, updated, today=date.today())
    store.generate_due_expenses(date.today(), group_id=group.id)
    return _find_or_404(group.id, recurring_id)


@router.delete("/{recurring_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recurring(
    recurring_id: str,
    group: Group = Depends(require_group_membership),
    current_user: StoredUser = Depends(get_current_user),
) -> None:
    existing = _find_or_404(group.id, recurring_id)
    _require_creator(existing, current_user)
    store.delete_recurring(group.id, recurring_id)
