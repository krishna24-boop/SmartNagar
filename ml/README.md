# Local civic image classifier

This module trains and runs a four-class MobileNetV2 image classifier. The repository includes trained weights at `ml/models/civic_mobilenetv2.keras` and the matching `class_names.json`; source photographs remain local and are not committed. The model is experimental and should not be treated as reliable for real-world complaints without further validation.

## Dataset layout

Obtain images by collecting locally representative photos through an authorized municipal or community effort, or by sourcing a public dataset whose license permits this use. Public pothole/garbage datasets may not contain the drainage and streetlight classes needed here, so check the actual labels and coverage before using one. Get consent where needed, avoid faces/license plates and other personal data, and keep separate photographs of the same incident/person in only one split to prevent train/validation leakage. No dataset is downloaded automatically.

Put JPEG, PNG, or BMP files in this layout:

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

Each class needs at least one image in both splits to start training; a meaningful model needs many diverse, accurately labelled images per class. These folder names are the class labels and must remain aligned with `image_labels.py`.

## Locally staged dataset notes

The dataset is not included in Git. This workspace currently has 1,040 flood images in `train/drainage`, 253 in `val/drainage`, and 35 held out in `test/drainage`, sourced from Yidi Wang's 2024 [Urban Flood Image Dataset](https://www.hydroshare.org/resource/24866122a6ee456c8f7c80aa87a9abcb), licensed CC BY 4.0. The source images are paired with flood-segmentation masks; they represent urban waterlogging/flooding, not specifically blocked drains. The train, validation, and test sets use separate source subsets.

There are also 100 fault-labeled images from Mavromatis et al.'s [public streetlight monitoring dataset](https://zenodo.org/records/6046759), licensed CC BY 4.0. They show fixed, upward-facing cameras in Bristol and label lamp ON/OFF faults; they are not citizen complaint photos or examples of general pole/wiring damage. They are split by lamp node (80 train, 20 validation) only to allow an experimental training run. Just 56 have source confidence of at least 0.9, all nighttime images from four nodes, so this is not a representative streetlight class and validation results must not be treated as field accuracy.

Per-image source paths, SHA-256 hashes, and license notes are in the local, Git-ignored `ml/dataset/source_manifest.csv`. Keep that manifest with the dataset and honor each source's license if redistributing images or derived materials. Since the dataset is not committed, a fresh clone needs its own dataset before retraining.

## Install and train

From the repository root in PowerShell:

```powershell
python -m pip install -r ml/image-requirements.txt
python ml/train.py --epochs 20 --batch-size 32
```

Training defaults to ImageNet-pretrained MobileNetV2 weights. Keras may download those public weights the first time training runs; this is a one-time training dependency, not an inference API. To train the backbone from scratch without downloading pretrained weights:

```powershell
python ml/train.py --weights none
```

The script resizes images to 224×224, applies on-the-fly augmentation to training data, freezes the MobileNetV2 backbone, trains a four-class head, evaluates on `val`, and saves `ml/models/civic_mobilenetv2.keras` plus its class order. The dataset path is ignored by Git; the trained model and label-order artifact are included so deployments can run inference without training. Evaluation is only as representative as the supplied dataset; do not treat validation metrics as a guarantee of real-world accuracy.

## Local prediction

The Express endpoint starts `ml/predict.py` as a persistent local worker on the first image request and sends each uploaded image as a JSON-lines request. The worker loads TensorFlow and the model once, then reuses them for subsequent predictions. Configure `PYTHON_EXECUTABLE` in `.env.local` if `python` is not on the Node process PATH. Inference uses only the saved local model and OpenCV; no cloud inference is called.

For a manual prediction:

```powershell
python ml/predict.py --image .\path\to\your-image.jpg
```

The JSON response includes `status`, `category`, `candidateCategory`, `confidence`, and `reasonCode`. Confidence is the model's softmax score, not a calibrated probability or a measure of real-world accuracy. Predictions below 65% require citizen confirmation; missing model/dependencies and unreadable images return explicit non-prediction statuses.

## Windows notes

The requirements install TensorFlow for CPU inference and training. For supported NVIDIA GPU training, use TensorFlow inside WSL2. Render installs TensorFlow and OpenCV during the build and runs the bundled model locally.
