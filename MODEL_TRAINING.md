# Local Model Training

## Current model status

The repository includes trained four-class MobileNetV2 weights at `ml/models/civic_mobilenetv2.keras` and their label order at `ml/models/class_names.json`. Training photos are not included. The model is experimental; its predictions are not a claim of real-world accuracy, and citizens should review suggestions and manually confirm uncertain categories.

The Python text-model experiment uses a small illustrative CSV dataset and TF-IDF plus Logistic Regression. It is not trained on real civic data and is not the backend's runtime classifier; `/api/ai/diagnose` currently uses the TypeScript rule-based classifier.

## Install Python dependencies

From the project root in PowerShell:

```powershell
python --version
python -m pip install -r ml/requirements.txt
python -m pip install -r ml/image-requirements.txt
```

The first requirements file supports the illustrative text pipeline; the second installs TensorFlow and headless OpenCV for image training/inference. These are local open-source dependencies, not paid inference APIs. The Render Blueprint installs the image requirements during deployment.

## Illustrative text pipeline

```powershell
python ml/train_classifier.py
```

The script splits the bundled synthetic examples into a deterministic holdout set, reports classification metrics, then fits and saves a local TF-IDF/Logistic Regression pipeline under `ml/artifacts/`. These metrics only describe this tiny illustrative dataset; they are not real-world accuracy or proof of generalization.

## Prepare image data

Collect or obtain images only when the source license permits this use. Confirm labels, consent, and privacy; avoid including identifiable faces, vehicle plates, or other unnecessary personal information. Keep images from the same incident/person in only one split to reduce train/validation leakage.

Create these folders, with JPEG, PNG, or BMP images in each class:

```text
ml/dataset/
  train/
    pothole/
    garbage/
    drainage/
    streetlight_electrical/
  val/
    pothole/
    garbage/
    drainage/
    streetlight_electrical/
```

Every class must contain at least one supported image in both splits for the script to start. That is only a structural minimum; a useful model needs many diverse and accurately labelled images per class. No dataset is downloaded automatically.

## Train and evaluate the image model

```powershell
python ml/train.py --epochs 20 --batch-size 32
```

The pipeline resizes inputs to 224×224, applies random flip/rotation/zoom/contrast augmentation to training data, freezes a MobileNetV2 backbone, trains a four-class head, evaluates on `val/`, and saves:

- `ml/models/civic_mobilenetv2.keras`
- `ml/models/class_names.json`

The default `--weights imagenet` may download public MobileNetV2 ImageNet weights on the first run. For training without that download:

```powershell
python ml/train.py --weights none
```

Training from scratch requires a sufficiently large, representative dataset. Validation metrics reflect only the supplied split and must not be presented as civic-wide accuracy.

## Local inference

```powershell
python ml/predict.py --image .\path\to\your-image.jpg
```

The Express server starts this script as a persistent local worker on the first image request and sends each uploaded image as a JSON-lines request. The worker loads TensorFlow and the model once, then reuses them for subsequent predictions. `PYTHON_EXECUTABLE` may be set in `.env.local` if Python is not on the Node process PATH. Inference uses only the local saved model and OpenCV; no cloud inference is called.

Responses include `status`, `category`, `candidateCategory`, `confidence`, `threshold`, `modelAvailable`, and `reasonCode`. The 0.65 threshold is a softmax score threshold, not a calibrated probability. A missing model/dependency, malformed image, or below-threshold result does not confirm a category.

## Test model fallback

```powershell
python -m unittest discover -s ml -p "test_predict.py"
```

The current tests cover invalid image data and the missing-model fallback. They do not measure category accuracy. The committed model has not been validated against a representative set of real citizen complaint photos, so review predictions and manually confirm uncertain categories.

On Windows, the configured TensorFlow package supports CPU use; for supported NVIDIA GPU training, use TensorFlow under WSL2. The model runs on CPU on Render; inference performance depends on the selected Render plan.
