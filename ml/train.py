"""Train and evaluate the local MobileNetV2 civic image classifier."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from image_labels import CLASS_NAMES


ROOT = Path(__file__).resolve().parent
DATASET_ROOT = ROOT / "dataset"
MODEL_PATH = ROOT / "models" / "civic_mobilenetv2.keras"
IMAGE_SIZE = (224, 224)
SUPPORTED_IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".bmp"}


def validate_split(split_dir: Path) -> None:
    if not split_dir.is_dir():
        raise FileNotFoundError(
            f"Missing dataset folder: {split_dir}. See ml/README.md for the required layout."
        )

    absent = [name for name in CLASS_NAMES if not (split_dir / name).is_dir()]
    missing_images = []
    for class_name in CLASS_NAMES:
        class_dir = split_dir / class_name
        if class_dir.is_dir() and not any(
            path.is_file() and path.suffix.lower() in SUPPORTED_IMAGE_SUFFIXES
            for path in class_dir.rglob("*")
        ):
            missing_images.append(class_name)
    if absent or missing_images:
        invalid = sorted(set(absent + missing_images))
        raise ValueError(f"{split_dir} needs at least one supported image for every class: {invalid}")


def load_split(directory: Path, *, training: bool, batch_size: int, tf: Any) -> Any:
    return tf.keras.utils.image_dataset_from_directory(
        directory,
        class_names=list(CLASS_NAMES),
        labels="inferred",
        label_mode="categorical",
        image_size=IMAGE_SIZE,
        batch_size=batch_size,
        shuffle=training,
        seed=42,
    ).prefetch(tf.data.AUTOTUNE)


def create_model(weights: str, tf: Any) -> Any:
    augmentation = tf.keras.Sequential(
        [
            tf.keras.layers.RandomFlip("horizontal"),
            tf.keras.layers.RandomRotation(0.08),
            tf.keras.layers.RandomZoom(0.1),
            tf.keras.layers.RandomContrast(0.1),
        ],
        name="data_augmentation",
    )
    base_model = tf.keras.applications.MobileNetV2(
        input_shape=(*IMAGE_SIZE, 3),
        include_top=False,
        weights=None if weights == "none" else weights,
    )
    base_model.trainable = False

    inputs = tf.keras.Input(shape=(*IMAGE_SIZE, 3), name="image")
    values = augmentation(inputs)
    values = tf.keras.layers.Rescaling(1.0 / 127.5, offset=-1)(values)
    values = base_model(values, training=False)
    values = tf.keras.layers.GlobalAveragePooling2D()(values)
    values = tf.keras.layers.Dropout(0.25)(values)
    outputs = tf.keras.layers.Dense(len(CLASS_NAMES), activation="softmax", name="class_probabilities")(values)
    model = tf.keras.Model(inputs, outputs, name="nagarvani_mobilenetv2")
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=1e-3),
        loss="categorical_crossentropy",
        metrics=["accuracy"],
    )
    return model


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATASET_ROOT)
    parser.add_argument("--output", type=Path, default=MODEL_PATH)
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument(
        "--weights",
        choices=("imagenet", "none"),
        default="imagenet",
        help="Use public ImageNet MobileNetV2 weights or train the backbone from scratch.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.epochs < 1 or args.batch_size < 1:
        raise ValueError("--epochs and --batch-size must be positive integers.")

    train_dir = args.dataset / "train"
    validation_dir = args.dataset / "val"
    validate_split(train_dir)
    validate_split(validation_dir)

    try:
        import tensorflow as tf
    except ImportError as error:
        raise RuntimeError(
            "TensorFlow is required for training. Install ml/requirements.txt first."
        ) from error

    tf.keras.utils.set_random_seed(42)
    train_data = load_split(train_dir, training=True, batch_size=args.batch_size, tf=tf)
    validation_data = load_split(validation_dir, training=False, batch_size=args.batch_size, tf=tf)
    model = create_model(args.weights, tf)

    callbacks = [
        tf.keras.callbacks.EarlyStopping(
            monitor="val_loss",
            patience=4,
            restore_best_weights=True,
        ),
        tf.keras.callbacks.ReduceLROnPlateau(
            monitor="val_loss",
            factor=0.2,
            patience=2,
            min_lr=1e-6,
        ),
    ]
    model.fit(
        train_data,
        validation_data=validation_data,
        epochs=args.epochs,
        callbacks=callbacks,
    )

    results = model.evaluate(validation_data, return_dict=True, verbose=0)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    model.save(args.output)
    class_names_path = args.output.with_name("class_names.json")
    class_names_path.write_text(json.dumps(CLASS_NAMES, indent=2) + "\n", encoding="utf-8")

    print("Validation metrics (your supplied dataset only):")
    for metric, value in results.items():
        print(f"  {metric}: {value:.4f}")
    print(f"Saved trained model: {args.output}")
    print(f"Saved class order: {class_names_path}")
    print("These metrics are not a claim of real-world performance.")


if __name__ == "__main__":
    main()
