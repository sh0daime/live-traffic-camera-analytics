"""Parse HK traffic camera metadata from Traffic_Camera_Locations_En.xml-style files."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any


def _elem_text(elem: ET.Element | None) -> str:
    if elem is None or elem.text is None:
        return ""
    return elem.text.strip()


def _optional_float(s: str) -> float | None:
    s = (s or "").strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def load_camera_rows_from_xml(xml_path: Path) -> list[dict[str, Any]]:
    """
    Parse <image-list>/<image> entries into dicts aligned with DB + poller configs.

    Skips rows without key or url. Empty region/district become "".
    """
    try:
        tree = ET.parse(xml_path)
    except ET.ParseError as e:
        raise ValueError(f"invalid XML in {xml_path}: {e}") from e

    root = tree.getroot()
    images = root.findall("image") if root.tag == "image-list" else root.findall(".//image")
    rows: list[dict[str, Any]] = []

    for image in images:
        key = _elem_text(image.find("key"))
        url = _elem_text(image.find("url"))
        if not key or not url:
            continue

        region = _elem_text(image.find("region"))
        district = _elem_text(image.find("district"))
        description = _elem_text(image.find("description"))

        easting_n = _optional_float(_elem_text(image.find("easting")))
        northing_n = _optional_float(_elem_text(image.find("northing")))
        latitude = _optional_float(_elem_text(image.find("latitude")))
        longitude = _optional_float(_elem_text(image.find("longitude")))

        rows.append(
            {
                "camera_id": key,
                "region": region,
                "district": district,
                "description": description or key,
                "easting": easting_n,
                "northing": northing_n,
                "latitude": latitude,
                "longitude": longitude,
                "image_url": url,
            }
        )

    if not rows:
        raise ValueError(
            f"no valid <image> entries with key and url found in {xml_path}"
        )

    return rows
