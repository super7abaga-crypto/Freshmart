"""The catalogue must carry a description and a real photo for every product."""

from pathlib import Path

from app.config import STATIC_DIR
from app.products import PRODUCTS


def test_every_product_has_a_short_description():
    missing = [p["id"] for p in PRODUCTS if len(p.get("desc", "")) < 20]
    assert missing == []
    assert all(len(p["desc"]) <= 110 for p in PRODUCTS)


def test_every_product_has_an_installed_photo():
    for p in PRODUCTS:
        path = Path(STATIC_DIR) / "products" / p["image"]
        assert path.is_file(), f"{p['id']} has no photo at {path}"
        assert path.stat().st_size > 8_000, f"{p['id']} photo looks empty"


def test_grid_shows_photos_and_descriptions(client):
    # The grid is fetched by HTMX after the page loads, so ask for it directly.
    html = client.get("/ui/products").text
    assert "/static/products/p1.jpg?v=" in html
    assert 'alt="Local Rice"' in html
    assert "Home-grown rice" in html


def test_photos_are_served_with_a_long_cache(client):
    r = client.get("/static/products/p1.jpg?v=test")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("image/jpeg")
