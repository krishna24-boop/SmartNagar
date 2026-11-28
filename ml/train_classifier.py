"""Train and evaluate an illustrative local civic-complaint text model."""

from __future__ import annotations

import csv
from pathlib import Path

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline


ROOT = Path(__file__).resolve().parent
DATASET = ROOT / "illustrative_training_data.csv"
MODEL_PATH = ROOT / "artifacts" / "complaint_classifier.joblib"
LABELS = (
    "road_pothole",
    "garbage_sanitation",
    "drainage_waterlogging",
    "electricity_streetlights",
)


def load_dataset() -> tuple[list[str], list[str]]:
    with DATASET.open(encoding="utf-8", newline="") as dataset_file:
        rows = list(csv.DictReader(dataset_file))

    texts = [row["text"].strip() for row in rows]
    labels = [row["category"].strip() for row in rows]
    if not texts or set(labels) != set(LABELS):
        raise ValueError("The illustrative dataset must include examples from all four categories.")
    return texts, labels


def create_pipeline() -> Pipeline:
    return Pipeline(
        steps=[
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), lowercase=True)),
            ("classifier", LogisticRegression(max_iter=1000, random_state=42)),
        ]
    )


def main() -> None:
    texts, labels = load_dataset()
    train_texts, test_texts, train_labels, test_labels = train_test_split(
        texts,
        labels,
        test_size=0.25,
        random_state=42,
        stratify=labels,
    )

    evaluation_model = create_pipeline()
    evaluation_model.fit(train_texts, train_labels)
    predictions = evaluation_model.predict(test_texts)
    print("Illustrative holdout accuracy:", round(accuracy_score(test_labels, predictions), 3))
    print(
        classification_report(
            test_labels,
            predictions,
            labels=LABELS,
            zero_division=0,
        )
    )

    final_model = create_pipeline()
    final_model.fit(texts, labels)
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(final_model, MODEL_PATH)
    print(f"Saved locally trained illustrative model to: {MODEL_PATH}")
    print("This tiny illustrative dataset is not real-world training data.")


if __name__ == "__main__":
    main()
