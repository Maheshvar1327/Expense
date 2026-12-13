"""End-to-end API tests for ExpenseMate AI backend."""

from tests.conftest import make_test_pdf, make_test_png


def test_health_and_settings(client):
    res = client.get("/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert "INR" in data["supported_currencies"]

    s_res = client.get("/settings")
    assert s_res.status_code == 200
    assert s_res.json()["reporting_currency"] == "INR"

    upd = client.put("/settings", json={"reporting_currency": "USD", "name": "Demo Team"})
    assert upd.status_code == 200
    assert upd.json()["reporting_currency"] == "USD"
    assert upd.json()["name"] == "Demo Team"


def test_receipt_upload_validation_and_private_serving(client):
    # Invalid extension
    bad = client.post(
        "/receipts/upload",
        files=[("files", ("script.exe", b"MZ123456", "application/octet-stream"))],
    )
    assert bad.status_code == 400

    # Corrupted PNG disguised with .png extension
    corrupt = client.post(
        "/receipts/upload",
        files=[("files", ("fake.png", b"not_really_a_png_file", "image/png"))],
    )
    assert corrupt.status_code == 400

    # Valid PNG + Valid PDF multi-upload
    png_bytes = make_test_png(sharp=True)
    pdf_bytes = make_test_pdf()
    ok = client.post(
        "/receipts/upload",
        files=[
            ("files", ("receipt1.png", png_bytes, "image/png")),
            ("files", ("invoice.pdf", pdf_bytes, "application/pdf")),
        ],
    )
    assert ok.status_code == 201
    records = ok.json()
    assert len(records) == 2
    r1_id = records[0]["id"]

    # Private endpoint serves the file
    file_res = client.get(f"/receipts/{r1_id}/file")
    assert file_res.status_code == 200
    assert file_res.content == png_bytes


def test_expense_crud_validation_duplicates_and_reports(client):
    # 1. Create verified INR expense
    e1 = client.post(
        "/expenses",
        json={
            "merchant": "Blue Tokai Coffee",
            "transaction_date": "2026-12-05",
            "receipt_number": "BT-101",
            "subtotal": 400.0,
            "tax": 20.0,
            "discount": 0.0,
            "total": 420.0,
            "original_currency": "INR",
            "reporting_currency": "INR",
            "category": "Food & Dining",
            "payment_method": "UPI",
            "items": [{"description": "Cold Brew", "quantity": 2, "unit_price": 200, "total": 400}],
        },
    )
    assert e1.status_code == 201
    e1_data = e1.json()
    assert e1_data["validation_status"] == "Verified"
    assert e1_data["converted_amount"] == 420.0

    # 2. Duplicate detection by merchant + date + total + currency
    e2 = client.post(
        "/expenses",
        json={
            "merchant": "Blue Tokai Coffee",
            "transaction_date": "2026-12-05",
            "subtotal": 400.0,
            "tax": 20.0,
            "total": 420.0,
            "original_currency": "INR",
            "reporting_currency": "INR",
            "category": "Food & Dining",
        },
    )
    assert e2.status_code == 201
    e2_data = e2.json()
    assert e2_data["validation_status"] == "Potential Duplicate"
    assert any(a["alert_type"] == "potential_duplicate" for a in e2_data["alerts"])

    # 3. Financial inconsistency detection (subtotal + tax != total)
    e3 = client.post(
        "/expenses",
        json={
            "merchant": "Metro Cab",
            "transaction_date": "2026-12-06",
            "subtotal": 250.0,
            "tax": 25.0,
            "total": 350.0,
            "original_currency": "INR",
            "reporting_currency": "INR",
            "category": "Transportation",
        },
    )
    assert e3.status_code == 201
    e3_data = e3.json()
    assert e3_data["validation_status"] == "Needs Review"
    assert any(a["alert_type"] == "financial_inconsistency" for a in e3_data["alerts"])

    # 4. Missing receipt detection
    e4 = client.post(
        "/expenses",
        json={
            "merchant": "Office Mart",
            "transaction_date": "2026-12-07",
            "total": 1500.0,
            "tax": 150.0,
            "original_currency": "INR",
            "reporting_currency": "INR",
            "category": "Office Supplies",
            "has_missing_receipt": True,
        },
    )
    assert e4.status_code == 201
    assert e4.json()["validation_status"] == "Missing Receipt"

    # 5. Search & filter
    filtered = client.get("/expenses", params={"category": "Transportation"})
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1
    assert filtered.json()[0]["merchant"] == "Metro Cab"

    # 6. Analytics reflects real totals (420 + 420 + 350 + 1500 = 2690)
    ana = client.get("/analytics", params={"reporting_currency": "INR"})
    assert ana.status_code == 200
    summary = ana.json()["summary"]
    assert summary["number_of_receipts"] == 4
    assert summary["total_expenditure"] == 2690.0
    assert summary["possible_duplicates"] == 1
    assert summary["missing_receipts"] == 1

    # 7. Assistant query grounded in database
    ask = client.post(
        "/assistant/query",
        json={"question": "Show all expenses above 1000", "reporting_currency": "INR"},
    )
    assert ask.status_code == 200
    ask_data = ask.json()
    assert ask_data["matched_count"] == 1
    assert ask_data["total_matched_amount"] == 1500.0
    assert ask_data["supporting_expenses"][0]["merchant"] == "Office Mart"

    # 8. Reports CSV & PDF
    csv_res = client.get("/reports/csv", params={"report_type": "custom", "reporting_currency": "INR"})
    assert csv_res.status_code == 200
    assert "Blue Tokai Coffee" in csv_res.text
    assert "Office Mart" in csv_res.text

    pdf_res = client.get("/reports/pdf", params={"report_type": "custom", "reporting_currency": "INR"})
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF-")

    # 9. Review alerts list & resolve
    alerts_res = client.get("/review/alerts", params={"status": "open"})
    assert alerts_res.status_code == 200
    alerts = alerts_res.json()
    assert len(alerts) >= 3

    first_alert_id = alerts[0]["id"]
    resolve_res = client.put(
        f"/review/alerts/{first_alert_id}",
        json={"status": "resolved"},
    )
    assert resolve_res.status_code == 200
    assert resolve_res.json()["status"] == "resolved"


def test_blurry_receipt_offline_conversion_and_unusual_expense(client, monkeypatch):
    from datetime import date
    from app.services import currency_service

    # 1. Blurry/blank receipt image produces low blur_score (< 35) and triggers blurry_receipt alert
    blank_png = make_test_png(sharp=False)
    up = client.post(
        "/receipts/upload",
        files=[("files", ("blurry.png", blank_png, "image/png"))],
    )
    assert up.status_code == 201
    rec = up.json()[0]
    assert rec["blur_score"] < 35.0

    exp_blur = client.post(
        "/expenses",
        json={
            "receipt_id": rec["id"],
            "merchant": "Blurry Cafe",
            "transaction_date": date.today().isoformat(),
            "total": 200.0,
            "tax": 10.0,
            "original_currency": "INR",
            "reporting_currency": "INR",
            "category": "Food & Dining",
        },
    )
    assert exp_blur.status_code == 201
    assert exp_blur.json()["validation_status"] == "Needs Review"
    assert any(a["alert_type"] == "blurry_receipt" for a in exp_blur.json()["alerts"])

    # 2. Offline exchange-rate API marks conversion_status='pending' without hardcoding rates
    monkeypatch.setattr(
        currency_service,
        "fetch_live_exchange_rate",
        lambda db, base, target: (None, None, "service_unavailable"),
    )
    usd_exp = client.post(
        "/expenses",
        json={
            "merchant": "Cloud Hosting",
            "transaction_date": date.today().isoformat(),
            "total": 25.0,
            "tax": 0.0,
            "original_currency": "USD",
            "reporting_currency": "INR",
            "category": "Software & Subscriptions",
        },
    )
    assert usd_exp.status_code == 201
    usd_data = usd_exp.json()
    assert usd_data["conversion_status"] == "pending"
    assert usd_data["converted_amount"] is None
    assert usd_data["exchange_rate"] is None

    # 3. Unusual expense spike alert (> 3x baseline average across >= 3 prior converted records)
    for idx in range(3):
        client.post(
            "/expenses",
            json={
                "merchant": f"Small Meal {idx}",
                "transaction_date": date.today().isoformat(),
                "total": 100.0 + idx,
                "tax": 0.0,
                "original_currency": "INR",
                "reporting_currency": "INR",
                "category": "Food & Dining",
            },
        )
    spike = client.post(
        "/expenses",
        json={
            "merchant": "VIP Banquet",
            "transaction_date": date.today().isoformat(),
            "total": 5000.0,
            "tax": 0.0,
            "original_currency": "INR",
            "reporting_currency": "INR",
            "category": "Food & Dining",
        },
    )
    assert spike.status_code == 201
    assert any(a["alert_type"] == "unusual_expense" for a in spike.json()["alerts"])

    # 4. Month-over-month comparison via AI assistant
    cmp_res = client.post(
        "/assistant/query",
        json={"question": "Compare this month with last month", "reporting_currency": "INR"},
    )
    assert cmp_res.status_code == 200
    cmp_data = cmp_res.json()
    assert cmp_data["includes_incomplete_or_pending"] is True
    assert "This Month" in cmp_data["answer"]

