import tempfile
import unittest
from pathlib import Path

from predict import decode_data_url, predict_image


class LocalImagePredictionTests(unittest.TestCase):
    def test_missing_model_returns_unavailable_without_a_category(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            response = predict_image(b"image-bytes", Path(temporary_directory) / "missing.keras")

        self.assertEqual(response["status"], "unavailable")
        self.assertEqual(response["reasonCode"], "model_not_found")
        self.assertIsNone(response["category"])

    def test_data_url_decoder_rejects_non_image_mime_types(self):
        with self.assertRaises(ValueError):
            decode_data_url("data:text/plain;base64,SGVsbG8=")

    def test_data_url_decoder_rejects_invalid_base64(self):
        with self.assertRaises(ValueError):
            decode_data_url("data:image/png;base64,not base64")


if __name__ == "__main__":
    unittest.main()
