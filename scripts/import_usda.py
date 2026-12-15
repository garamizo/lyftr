"""Rebuild the local USDA FoodData Central SR Legacy search data.

Download the April 2018 SR Legacy CSV ZIP from
https://fdc.nal.usda.gov/download-datasets/ and pass its path as the argument.
USDA FoodData Central data are public domain (CC0). Values per 100 g.
"""

import csv
import hashlib
import io
import json
import math
from pathlib import Path
import sys
import zipfile

ARCHIVE = "b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0"
OUTPUT = Path(__file__).resolve().parents[1] / "packages/shared/src/usda.json"
NUTRIENTS = ("1008", "1003", "1005", "1004", "1079")  # kcal, protein, carbs, fat, fiber


def rows(archive, table):
    with archive.open(f"FoodData_Central_sr_legacy_food_csv_2018-04/{table}.csv") as file:
        yield from csv.DictReader(io.TextIOWrapper(file, encoding="utf-8-sig"))


def main(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != ARCHIVE:
        raise ValueError("Unexpected USDA archive. Verify source and schema before replacing the snapshot.")
    values = {}
    with zipfile.ZipFile(path) as archive:
        for row in rows(archive, "food_nutrient"):
            key = row["nutrient_id"]
            if key in NUTRIENTS and row["amount"]:
                amount = float(row["amount"])
                if math.isfinite(amount) and amount >= 0:
                    values.setdefault(row["fdc_id"], {})[key] = int(amount) if amount.is_integer() else amount
        foods = []
        for row in rows(archive, "food"):
            key = row["fdc_id"]
            name = " ".join(row["description"].split())
            label = values.get(key, {})
            # Diary validation caps the name at 200 bytes. Never zero-fill missing data.
            if name and len(name.encode()) <= 200 and all(n in label for n in NUTRIENTS):
                foods.append([int(key), name, *(label[n] for n in NUTRIENTS)])
        # Keep explicit single-unit portions. The user chooses the matching
        # preparation or size, never assume that every cup or item weighs alike.
        portions = {}
        included = {food[0] for food in foods}
        for row in rows(archive, "food_portion"):
            food = int(row["fdc_id"])
            label = row["modifier"].strip()
            if food not in included or not label or float(row["amount"] or 0) != 1:
                continue
            grams = float(row["gram_weight"] or 0)
            if math.isfinite(grams) and grams > 0:
                portions.setdefault(food, []).append([label, grams])
    OUTPUT.with_name("usdaPortions.json").write_text(
        "{\n" + ",\n".join(f'  "{key}": {json.dumps(portions[key])}' for key in sorted(portions)) + "\n}\n"
    )
    foods.sort(key=lambda row: (len(row[1]), row[1], row[0]))
    OUTPUT.write_text("[\n" + ",\n".join(json.dumps(row, ensure_ascii=False) for row in foods) + "\n]\n")
    print(f"{len(foods)} foods")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
