"""Run local image inference using the trained MobileNetV2 model."""

from __future__ import annotations

import argparse
import base64
import binascii
import json
import sys
from pathlib import Path
from typing import Any

from image_labels import CLASS_NAMES


ROOT = Path(__file__).resolve().parent
DEFAULT_MODEL = ROOT / "models" / "civic_mobilenetv2.keras"
DEFAULT_THRESHOLD = 0.65
MAX_IMAGE_BYTES = 4 * 1024 * 1024
MAX_REQUEST_BYTES = 6 * 1024 * 1024
ALLOWED_IMAGE_HEADERS = {
    "data:image/jpeg;base64",
    "data:image/png;base64",
    "data:image/webp;base64",
}
_MODEL_CACHE: dict[Path, tuple[Any, Any, Any]] = {}
_MODEL_FAILURES: dict[Path, str] = {}


def result(
    status: str,
    *,
    category: str | None = None,
    candidate_category: str | None = None,
    confidence: float = 0.0,
    reason_code: str | None = None,
    model_available: bool = False,
) -> dict[str, Any]:
    return {
        "status": status,
        "category": category,
        "candidateCategory": candidate_category,
        "confidence": round(confidence, 4),
        "threshold": DEFAULT_THRESHOLD,
        "modelAvailable": model_available,
        "reasonCode": reason_code,
    }


def decode_data_url(value: str) -> bytes:
    header, separator, encoded = value.partition(",")
    if not separator or header not in ALLOWED_IMAGE_HEADERS:
        raise ValueError("Expected a JPEG, PNG, or WebP base64 data URL.")
    try:
        image_bytes = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as error:
        raise ValueError("The image base64 data is invalid.") from error
    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("The decoded image must be between 1 byte and 4 MB.")
    return image_bytes


def load_prediction_resources(
    model_path: Path,
) -> tuple[tuple[Any, Any, Any] | None, str | None]:
    model_path = model_path.resolve()
    if model_path in _MODEL_CACHE:
        return _MODEL_CACHE[model_path], None
    if model_path in _MODEL_FAILURES:
        return None, _MODEL_FAILURES[model_path]
    if not model_path.is_file():
        _MODEL_FAILURES[model_path] = "model_not_found"
        return None, "model_not_found"

    try:
        import cv2
        import numpy as np
        import tensorflow as tf
    except (ImportError, OSError) as error:
        print(f"Image-classifier dependency unavailable: {error}", file=sys.stderr)
        _MODEL_FAILURES[model_path] = "dependencies_missing"
        return None, "dependencies_missing"

    cv2.setNumThreads(1)
    class_names_path = model_path.with_name("class_names.json")
    if not class_names_path.is_file():
        _MODEL_FAILURES[model_path] = "class_names_not_found"
        return None, "class_names_not_found"

    try:
        class_names = json.loads(class_names_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        print(f"Could not read classifier labels: {error}", file=sys.stderr)
        _MODEL_FAILURES[model_path] = "class_names_invalid"
        return None, "class_names_invalid"
    if class_names != list(CLASS_NAMES):
        _MODEL_FAILURES[model_path] = "class_names_mismatch"
        return None, "class_names_mismatch"

    try:
        model = tf.keras.models.load_model(model_path, compile=False)
        model(np.zeros((1, 224, 224, 3), dtype=np.float32), training=False)
    except Exception as error:
        print(f"Local image model could not be loaded: {error}", file=sys.stderr)
        _MODEL_FAILURES[model_path] = "inference_failed"
        return None, "inference_failed"

    resources = (model, cv2, np)
    _MODEL_CACHE[model_path] = resources
    return resources, None


def predict_image(image_bytes: bytes, model_path: Path) -> dict[str, Any]:
    resources, reason_code = load_prediction_resources(model_path)
    if reason_code or resources is None:
        return result("unavailable", reason_code=reason_code)

    model, cv2, np = resources
    try:
        encoded = np.frombuffer(image_bytes, dtype=np.uint8)
        bgr_image = cv2.imdecode(encoded, cv2.IMREAD_COLOR)
    except cv2.error as error:
        print(f"OpenCV could not decode the uploaded image: {error}", file=sys.stderr)
        return result("invalid_image", reason_code="image_decode_failed", model_available=True)
    if bgr_image is None:
        return result("invalid_image", reason_code="image_decode_failed", model_available=True)

    try:
        rgb_image = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2RGB)
        resized = cv2.resize(rgb_image, (224, 224), interpolation=cv2.INTER_AREA)
        probabilities = np.asarray(
            model(np.expand_dims(resized.astype(np.float32), axis=0), training=False)
        )[0]
    except Exception as error:
        print(f"Local image inference failed: {error}", file=sys.stderr)
        return result("unavailable", reason_code="inference_failed")

    if len(probabilities) != len(CLASS_NAMES):
        print("The loaded model output does not match the four configured classes.", file=sys.stderr)
        return result("unavailable", reason_code="model_output_mismatch")

    top_index = int(np.argmax(probabilities))
    confidence = float(probabilities[top_index])
    candidate = CLASS_NAMES[top_index]
    if confidence < DEFAULT_THRESHOLD:
        return result(
            "low_confidence",
            candidate_category=candidate,
            confidence=confidence,
            reason_code="below_threshold",
            model_available=True,
        )

    return result(
        "predicted",
        category=candidate,
        candidate_category=candidate,
        confidence=confidence,
        model_available=True,
    )


def read_request(image_path: Path | None, model_path: Path) -> tuple[bytes, Path]:
    if image_path:
        image_bytes = image_path.read_bytes()
        if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
            raise ValueError("The image must be between 1 byte and 4 MB.")
        return image_bytes, model_path

    request_bytes = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1)
    if len(request_bytes) > MAX_REQUEST_BYTES:
        raise ValueError("The request exceeds the 6 MB limit.")
    request = json.loads(request_bytes)
    data_url = request.get("imageBase64") if isinstance(request, dict) else None
    if not isinstance(data_url, str):
        raise ValueError("The request must include an imageBase64 data URL.")
    return decode_data_url(data_url), model_path


def serve(model_path: Path) -> None:
    reason_code = load_prediction_resources(model_path)[1]
    print(
        json.dumps(
            {
                "workerReady": True,
                "modelAvailable": reason_code is None,
                "reasonCode": reason_code,
            }
        ),
        flush=True,
    )

    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            if len(line.encode("utf-8")) > MAX_REQUEST_BYTES:
                raise ValueError("The request exceeds the 6 MB limit.")
            request = json.loads(line)
            data_url = request.get("imageBase64") if isinstance(request, dict) else None
            if not isinstance(data_url, str):
                raise ValueError("The request must include an imageBase64 data URL.")
            prediction = predict_image(decode_data_url(data_url), model_path)
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError) as error:
            print(f"Invalid image-classifier request: {error}", file=sys.stderr)
            prediction = result("invalid_image", reason_code="invalid_request")
        print(json.dumps(prediction), flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", type=Path, help="Local image file for command-line testing.")
    parser.add_argument("--model", type=Path, default=DEFAULT_MODEL)
    parser.add_argument("--serve", action="store_true", help="Serve persistent JSON-lines requests.")
    args = parser.parse_args()

    if args.serve:
        serve(args.model)
        return

    try:
        image_bytes, model_path = read_request(args.image, args.model)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError) as error:
        print(json.dumps(result("invalid_image", reason_code="invalid_request")))
        print(f"Invalid image-classifier request: {error}", file=sys.stderr)
        return

    print(json.dumps(predict_image(image_bytes, model_path)))


if __name__ == "__main__":
    main()
