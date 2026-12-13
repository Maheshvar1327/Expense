"""Database-grounded conversational AI financial assistant."""

from collections import defaultdict
from datetime import date, timedelta
import json
import re
from typing import Any, Dict, List, Literal, Optional

from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.models import Expense
from app.schemas import EXPENSE_CATEGORIES
from app.services.analytics_service import _effective_amount_in_currency


class GeminiAssistantQueryPlanSchema(BaseModel):
    """No-default schema required by google-genai response_schema validator."""

    intent: Literal[
        "total_spend",
        "highest_category",
        "largest_transaction",
        "compare_months",
        "list_expenses",
        "review_status",
        "duplicates",
        "summary",
    ]
    date_scope: Literal["this_month", "last_month", "last_30_days", "custom", "all_time"]
    start_date: Optional[str]
    end_date: Optional[str]
    category_filter: Optional[str]
    merchant_or_keyword: Optional[str]
    min_amount: Optional[float]
    max_amount: Optional[float]
    validation_status_filter: Optional[str]
    sort_by: Literal["date_desc", "amount_desc", "amount_asc"]
    limit: int


class AssistantQueryPlan(BaseModel):
    """Structured database query plan derived from natural-language user question."""

    intent: Literal[
        "total_spend",
        "highest_category",
        "largest_transaction",
        "compare_months",
        "list_expenses",
        "review_status",
        "duplicates",
        "summary",
    ] = "summary"
    date_scope: Literal["this_month", "last_month", "last_30_days", "custom", "all_time"] = "all_time"
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    category_filter: Optional[str] = None
    merchant_or_keyword: Optional[str] = None
    min_amount: Optional[float] = None
    max_amount: Optional[float] = None
    validation_status_filter: Optional[str] = None
    sort_by: Literal["date_desc", "amount_desc", "amount_asc"] = "date_desc"
    limit: int = Field(default=25, ge=1, le=100)


def _month_bounds(ref_date: date, offset_months: int = 0) -> tuple[date, date]:
    year = ref_date.year
    month = ref_date.month + offset_months
    while month <= 0:
        month += 12
        year -= 1
    while month > 12:
        month -= 12
        year += 1
    first = date(year, month, 1)
    if month == 12:
        next_first = date(year + 1, 1, 1)
    else:
        next_first = date(year, month + 1, 1)
    return first, next_first - timedelta(days=1)


def _fallback_parse_question(question: str) -> AssistantQueryPlan:
    """Deterministic keyword-based query planner if Gemini is unavailable."""
    q = question.lower()
    plan = AssistantQueryPlan()

    if "compare" in q and ("month" in q or "last month" in q):
        plan.intent = "compare_months"
        plan.date_scope = "all_time"
    elif "duplicate" in q:
        plan.intent = "duplicates"
        plan.validation_status_filter = "Potential Duplicate"
    elif "need review" in q or "needs review" in q or "flagged" in q or "unreadable" in q or "missing receipt" in q:
        plan.intent = "review_status"
    elif "largest" in q or "biggest" in q or "highest transaction" in q or "most expensive" in q:
        plan.intent = "largest_transaction"
        plan.sort_by = "amount_desc"
        plan.limit = 5
    elif "which category" in q or "highest expenses" in q or "top category" in q:
        plan.intent = "highest_category"
    elif "how much" in q or "total" in q or "spend" in q or "spent" in q:
        plan.intent = "total_spend"
    elif "show" in q or "list" in q or "find" in q:
        plan.intent = "list_expenses"

    if "this month" in q:
        plan.date_scope = "this_month"
    elif "last month" in q and plan.intent != "compare_months":
        plan.date_scope = "last_month"
    elif "last 30 days" in q or "past 30 days" in q:
        plan.date_scope = "last_30_days"

    # Amount threshold detection: "above 1000", "over ₹1,000", "greater than 500"
    amt_match = re.search(
        r"(?:above|over|greater than|more than|>)\s*(?:₹|\$|€|£|inr|usd|eur|gbp|sgd|aed)?\s*([\d,]+(?:\.\d+)?)",
        q,
    )
    if amt_match:
        plan.min_amount = float(amt_match.group(1).replace(",", ""))
        plan.intent = "list_expenses"

    # Category / domain keyword detection
    keyword_to_category = {
        "restaurant": "Food & Dining",
        "food": "Food & Dining",
        "dining": "Food & Dining",
        "coffee": "Food & Dining",
        "transport": "Transportation",
        "uber": "Transportation",
        "taxi": "Transportation",
        "flight": "Lodging & Travel",
        "hotel": "Lodging & Travel",
        "travel": "Lodging & Travel",
        "office": "Office Supplies",
        "software": "Software & Subscriptions",
        "subscription": "Software & Subscriptions",
        "event": "Events & Marketing",
        "marketing": "Events & Marketing",
        "equipment": "Equipment & Hardware",
        "utility": "Utilities & Telecom",
        "utilities": "Utilities & Telecom",
        "health": "Healthcare",
    }
    for kw, cat in keyword_to_category.items():
        if kw in q:
            plan.category_filter = cat
            if kw in {"restaurant", "event", "coffee", "uber", "hotel"}:
                plan.merchant_or_keyword = kw
            break

    return plan


def _gemini_parse_question(question: str, today: date) -> Optional[AssistantQueryPlan]:
    if not settings.GEMINI_API_KEY or settings.GEMINI_API_KEY == "your_gemini_api_key_here":
        return None
    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=20000),
    )
    prompt = f"""Today's date is {today.isoformat()}.
Convert the user's expense question into a structured database query plan.
Available expense categories: {', '.join(EXPENSE_CATEGORIES)}.
Available validation statuses: Verified, Needs Review, Potential Duplicate, Unreadable, Missing Receipt.

User question: "{question}"
"""
    for mdl in (settings.GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"):
        try:
            resp = client.models.generate_content(
                model=mdl,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=GeminiAssistantQueryPlanSchema,
                    temperature=0.0,
                ),
            )
            if resp.text:
                data = json.loads(resp.text)
                if "limit" in data:
                    data["limit"] = max(1, min(100, int(data["limit"] or 25)))
                return AssistantQueryPlan.model_validate(data)
        except Exception:
            continue
    return None


def _gemini_format_answer(
    question: str,
    reporting_currency: str,
    date_range_label: str,
    stats_payload: Dict[str, Any],
) -> Optional[str]:
    if not settings.GEMINI_API_KEY or settings.GEMINI_API_KEY == "your_gemini_api_key_here":
        return None
    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=20000),
    )
    prompt = f"""You are ExpenseMate AI Assistant, a strictly database-grounded financial analyst.
Answer the user's question concisely using ONLY the verified database calculations below.

STRICT RULES:
- Never invent numbers, merchants, dates, or transactions.
- Always mention the reporting currency ({reporting_currency}) and relevant date range ({date_range_label}).
- If `includes_incomplete_or_pending` is true, explicitly note that some matching records have pending currency conversion or missing amounts and are excluded from summed totals.
- Format currency numbers cleanly.

User Question: {question}

Computed Database Results (JSON):
{json.dumps(stats_payload, indent=2, default=str)}
"""
    for mdl in (settings.GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"):
        try:
            resp = client.models.generate_content(
                model=mdl,
                contents=prompt,
                config=types.GenerateContentConfig(temperature=0.2),
            )
            txt = (resp.text or "").strip()
            if txt:
                return txt
        except Exception:
            continue
    return None


def answer_expense_question(
    db: Session,
    question: str,
    reporting_currency: str,
) -> Dict[str, Any]:
    """Answer a financial question strictly grounded in actual SQLite expense records."""
    today = date.today()
    plan = _gemini_parse_question(question, today) or _fallback_parse_question(question)

    # Resolve date range
    start_d: Optional[date] = None
    end_d: Optional[date] = None
    date_label = "All recorded dates"

    if plan.date_scope == "this_month":
        start_d, end_d = _month_bounds(today, 0)
        date_label = f"{start_d.isoformat()} to {end_d.isoformat()} (This Month)"
    elif plan.date_scope == "last_month":
        start_d, end_d = _month_bounds(today, -1)
        date_label = f"{start_d.isoformat()} to {end_d.isoformat()} (Last Month)"
    elif plan.date_scope == "last_30_days":
        start_d = today - timedelta(days=30)
        end_d = today
        date_label = f"{start_d.isoformat()} to {end_d.isoformat()} (Last 30 Days)"
    elif plan.date_scope == "custom" and (plan.start_date or plan.end_date):
        try:
            start_d = date.fromisoformat(plan.start_date) if plan.start_date else None
            end_d = date.fromisoformat(plan.end_date) if plan.end_date else None
            date_label = f"{start_d.isoformat() if start_d else '...'} to {end_d.isoformat() if end_d else '...'}"
        except ValueError:
            pass

    all_expenses: List[Expense] = (
        db.query(Expense)
        .options(joinedload(Expense.items), joinedload(Expense.alerts), joinedload(Expense.receipt))
        .all()
    )

    # Special handling for month-over-month comparison
    if plan.intent == "compare_months":
        cur_start, cur_end = _month_bounds(today, 0)
        prev_start, prev_end = _month_bounds(today, -1)
        cur_exps = [e for e in all_expenses if e.transaction_date and cur_start <= e.transaction_date <= cur_end]
        prev_exps = [e for e in all_expenses if e.transaction_date and prev_start <= e.transaction_date <= prev_end]

        cur_total = 0.0
        prev_total = 0.0
        incomplete = False
        for e in cur_exps:
            amt = _effective_amount_in_currency(db, e, reporting_currency)
            if amt is None:
                incomplete = True
            else:
                cur_total += amt
        for e in prev_exps:
            amt = _effective_amount_in_currency(db, e, reporting_currency)
            if amt is None:
                incomplete = True
            else:
                prev_total += amt

        diff = cur_total - prev_total
        pct = ((diff / prev_total) * 100.0) if prev_total > 0 else None
        date_label = f"{prev_start.isoformat()} to {cur_end.isoformat()} (Last Month vs This Month)"
        supporting = sorted(
            cur_exps + prev_exps,
            key=lambda x: x.transaction_date or date.min,
            reverse=True,
        )[:25]

        stats_payload = {
            "this_month_range": f"{cur_start} to {cur_end}",
            "this_month_total": round(cur_total, 2),
            "this_month_count": len(cur_exps),
            "last_month_range": f"{prev_start} to {prev_end}",
            "last_month_total": round(prev_total, 2),
            "last_month_count": len(prev_exps),
            "difference": round(diff, 2),
            "percent_change": round(pct, 1) if pct is not None else None,
            "includes_incomplete_or_pending": incomplete,
        }
        answer = _gemini_format_answer(question, reporting_currency, date_label, stats_payload)
        if not answer:
            pct_str = f" ({pct:+.1f}%)" if pct is not None else ""
            answer = (
                f"Comparing **This Month** ({cur_start} to {cur_end}) vs **Last Month** ({prev_start} to {prev_end}) in **{reporting_currency}**:\n"
                f"- This Month: **{reporting_currency} {cur_total:,.2f}** across {len(cur_exps)} recorded expense(s)\n"
                f"- Last Month: **{reporting_currency} {prev_total:,.2f}** across {len(prev_exps)} recorded expense(s)\n"
                f"- Change: **{reporting_currency} {diff:+,.2f}**{pct_str}"
            )
            if incomplete:
                answer += "\n\n*Note: Some records have pending currency conversion or missing amounts and were excluded from the summed totals.*"

        return {
            "answer": answer,
            "date_range": date_label,
            "reporting_currency": reporting_currency,
            "total_matched_amount": round(cur_total, 2),
            "matched_count": len(cur_exps) + len(prev_exps),
            "includes_incomplete_or_pending": incomplete,
            "supporting_expenses": supporting,
            "query_summary": stats_payload,
            "ai_grounded": True,
        }

    # Standard filtered query
    matched: List[tuple[Expense, Optional[float]]] = []
    for e in all_expenses:
        if start_d and (not e.transaction_date or e.transaction_date < start_d):
            continue
        if end_d and (not e.transaction_date or e.transaction_date > end_d):
            continue

        if plan.intent == "review_status":
            if e.validation_status not in {"Needs Review", "Unreadable", "Potential Duplicate", "Missing Receipt"}:
                continue
        elif plan.intent == "duplicates":
            if e.validation_status != "Potential Duplicate":
                continue
        elif plan.validation_status_filter and e.validation_status != plan.validation_status_filter:
            continue

        if plan.category_filter and plan.merchant_or_keyword:
            cat_match = (e.category or "").lower() == plan.category_filter.lower()
            kw = plan.merchant_or_keyword.lower()
            text_blob = " ".join(
                filter(
                    None,
                    [
                        e.merchant,
                        e.notes,
                        e.category,
                        " ".join(it.description for it in (e.items or [])),
                    ],
                )
            ).lower()
            if not (cat_match or kw in text_blob):
                continue
        elif plan.category_filter:
            if (e.category or "").lower() != plan.category_filter.lower():
                continue
        elif plan.merchant_or_keyword:
            kw = plan.merchant_or_keyword.lower()
            text_blob = " ".join(
                filter(
                    None,
                    [
                        e.merchant,
                        e.notes,
                        e.category,
                        " ".join(it.description for it in (e.items or [])),
                    ],
                )
            ).lower()
            if kw not in text_blob:
                continue

        eff_amt = _effective_amount_in_currency(db, e, reporting_currency)
        if plan.min_amount is not None:
            if eff_amt is None or eff_amt < plan.min_amount:
                continue
        if plan.max_amount is not None:
            if eff_amt is None or eff_amt > plan.max_amount:
                continue

        matched.append((e, eff_amt))

    # Sort
    if plan.sort_by == "amount_desc" or plan.intent == "largest_transaction":
        matched.sort(key=lambda pair: pair[1] if pair[1] is not None else -1.0, reverse=True)
    elif plan.sort_by == "amount_asc":
        matched.sort(key=lambda pair: pair[1] if pair[1] is not None else float("inf"))
    else:
        matched.sort(key=lambda pair: pair[0].transaction_date or date.min, reverse=True)

    total_sum = 0.0
    converted_count = 0
    incomplete = False
    by_category: Dict[str, float] = defaultdict(float)

    for e, amt in matched:
        if amt is None:
            incomplete = True
        else:
            total_sum += amt
            converted_count += 1
            by_category[e.category or "Uncategorized"] += amt

    top_category = max(by_category.items(), key=lambda x: x[1])[0] if by_category else None
    top_category_amt = round(by_category[top_category], 2) if top_category else 0.0

    supporting = [e for e, _ in matched[: plan.limit]]
    records_preview = [
        {
            "id": e.id,
            "merchant": e.merchant,
            "date": e.transaction_date.isoformat() if e.transaction_date else None,
            "category": e.category,
            "original_amount": e.total,
            "original_currency": e.original_currency,
            "converted_amount": amt,
            "reporting_currency": reporting_currency,
            "validation_status": e.validation_status,
        }
        for e, amt in matched[:20]
    ]

    stats_payload = {
        "intent": plan.intent,
        "date_range": date_label,
        "reporting_currency": reporting_currency,
        "matched_count": len(matched),
        "converted_count": converted_count,
        "total_amount": round(total_sum, 2),
        "top_category": top_category,
        "top_category_amount": top_category_amt,
        "category_breakdown": {k: round(v, 2) for k, v in sorted(by_category.items(), key=lambda x: x[1], reverse=True)},
        "includes_incomplete_or_pending": incomplete,
        "records": records_preview,
    }

    answer = _gemini_format_answer(question, reporting_currency, date_label, stats_payload)
    if not answer:
        if not matched:
            answer = (
                f"No matching expense records were found for **{date_label}** "
                f"(reporting currency: **{reporting_currency}**)."
            )
        elif plan.intent == "highest_category" and top_category:
            answer = (
                f"For **{date_label}** ({reporting_currency}), your highest spending category is "
                f"**{top_category}** at **{reporting_currency} {top_category_amt:,.2f}** "
                f"(out of **{reporting_currency} {total_sum:,.2f}** across {len(matched)} transaction(s))."
            )
        elif plan.intent == "largest_transaction" and matched:
            top_e, top_amt = matched[0]
            amt_str = f"{reporting_currency} {top_amt:,.2f}" if top_amt is not None else "Pending conversion"
            answer = (
                f"Your largest recorded transaction ({date_label}) is **{top_e.merchant or 'Unknown Merchant'}** "
                f"on **{top_e.transaction_date or 'Unknown date'}** for **{amt_str}** "
                f"(Category: {top_e.category}, Status: {top_e.validation_status})."
            )
        else:
            answer = (
                f"Found **{len(matched)}** matching transaction(s) for **{date_label}** totaling "
                f"**{reporting_currency} {total_sum:,.2f}**."
            )
        if incomplete and matched:
            answer += "\n\n*Note: Some matching transactions have pending currency conversions or missing totals and are excluded from the summed total.*"

    return {
        "answer": answer,
        "date_range": date_label,
        "reporting_currency": reporting_currency,
        "total_matched_amount": round(total_sum, 2),
        "matched_count": len(matched),
        "includes_incomplete_or_pending": incomplete,
        "supporting_expenses": supporting,
        "query_summary": stats_payload,
        "ai_grounded": True,
    }
