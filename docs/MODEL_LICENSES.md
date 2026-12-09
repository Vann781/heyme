# Model Licenses

**Product:** Event-based personal photo retrieval (facial recognition) — *A product by ITADAKI 17*.
**Scope:** The face-recognition models used by `backend/src/services/faceRecognition.js`, their licensing, and the conditions under which public automated biometric search may be enabled.
**Status:** This document records a **release gate**. It is a policy/reference document, not a code task.
**Last reviewed:** 2026-12-09.

> Nothing in this file is legal advice. It records what the authoritative sources say, what we can and cannot verify, and the engineering decisions that follow. Where a question is genuinely unresolved it is marked **BLOCKER** and must be answered in writing by the owner (with counsel where appropriate) before the gate opens.

---

## 1. Models in use

Both models are from the InsightFace project and are pulled, as ONNX files, from the **Immich** project's Hugging Face mirror. They ship as plain files in `backend/models/` and are downloaded (not committed) via `npm run models:download`. The service is deliberately built so the model can be swapped without touching the rest of the app (`MODEL_SETS` in `faceRecognition.js`).

### 1.1 `large` set — default, what the threshold is calibrated against

| Field | Detector | Recognizer |
|---|---|---|
| Role | Face **detection** (find faces + 5 landmarks) | Face **recognition** (embedding) |
| Architecture | SCRFD-10g | ArcFace **ResNet-50 (r50)** |
| Pack | InsightFace **buffalo_l** | InsightFace **buffalo_l** |
| Source repo | `huggingface.co/immich-app/buffalo_l` → `detection/model.onnx` | `huggingface.co/immich-app/buffalo_l` → `recognition/model.onnx` |
| Local file | `backend/models/scrfd_10g.onnx` | `backend/models/arcface_r50.onnx` |
| Approx. size | ~16 MB | ~170 MB |
| Output | boxes, scores, 5 landmarks | **512-d** embedding |

### 1.2 `small` set — optional, fits a 512 MB host

| Field | Detector | Recognizer |
|---|---|---|
| Architecture | SCRFD-500m | **MobileFaceNet** |
| Pack | InsightFace **buffalo_s** | InsightFace **buffalo_s** |
| Source repo | `huggingface.co/immich-app/buffalo_s` → `detection/model.onnx` | `huggingface.co/immich-app/buffalo_s` → `recognition/model.onnx` |
| Local file | `backend/models/scrfd_500m.onnx` | `backend/models/mobilefacenet.onnx` |
| Approx. size | ~2 MB | ~12 MB |
| Output | boxes, scores, 5 landmarks | **512-d** embedding |

Both sets originate from InsightFace and are therefore governed by the **same model-weight licensing conclusion** below. Switching from `large` to `small` does **not** change the licensing posture.

---

## 2. Embedding properties and the compatibility rule

- **Dimensionality:** every embedding is a **512-dimensional** float vector (`generateEmbedding` → `normalize`).
- **Normalization:** vectors are **L2-normalized**, so cosine similarity reduces to a dot product (`compareEmbeddings`). Values near `1.0` mean "same face"; near `0` means "unrelated".
- **Threshold:** matching compares the dot product against `FACE_MATCH_THRESHOLD`. The default threshold was calibrated **against the `large` (ArcFace r50) set only**.

### Embedding compatibility rule (hard rule)

> **Never compare embeddings produced by different models or different model versions.** A 512-d vector from ArcFace r50 is not comparable to a 512-d vector from MobileFaceNet, nor to a future replacement model, even though both are "512-d, L2-normalized." Same dimensionality does **not** mean same vector space.

Operational consequences:
1. The similarity threshold must be **re-calibrated** whenever the recognizer changes. The code comment in `faceRecognition.js` already states this ("Recalibrate `FACE_MATCH_THRESHOLD` when switching: the two models do not produce comparable similarity scores").
2. An event's face index is **bound to the model that produced it**. Record the model/version alongside the stored embeddings so an event indexed under one model is never searched with another.
3. Any model change invalidates every existing event face index built under the old model — they must be re-indexed, not mixed.

---

## 3. Source-code license vs. model-weight license — the distinction that matters

These are two different things and are licensed separately. Conflating them is the single most common mistake here.

| | Covers | License | Commercial use? |
|---|---|---|---|
| **InsightFace source code / Python library** | The code, the `insightface` PyPI package | **MIT** | **Yes** — explicitly "for academic and commercial use" |
| **InsightFace pretrained models / weights** (buffalo_l, buffalo_s, and the ONNX conversions of them) | The trained `.onnx` weight files we actually run | **Non-commercial research only** | **No** |

**Verified authoritative wording** (InsightFace PyPI page, `pypi.org/project/insightface/`, retrieved 2026-12-09):

> "The pretrained models provided with this library are for **non-commercial research only**."
> "Model licenses apply **separately** from the library's MIT license."

The InsightFace model-zoo README carries the same restriction ("all models... available for non-commercial research purposes only"). A third-party Hugging Face conversion of these weights repeats it verbatim and additionally notes that the *converted* copies inherit the same restriction.

**The MIT license on the code does NOT grant any rights to the weights.** Our clean, swappable `faceRecognition.js` is fine to use commercially; the **weights it loads are not**.

---

## 4. The release gate (model licensing)

### 4.1 The blocker

> **BLOCKER — model weights.** The InsightFace pretrained weights (both `buffalo_l` and `buffalo_s`, and the Immich ONNX mirror of them) are published for **non-commercial / research use only**. A **public, multi-tenant** deployment that serves automated biometric search on these weights is **very likely outside their permitted use — regardless of whether money changes hands.** "Free" is not the same as "non-commercial"; a public multi-tenant service operated as a product offering is not plausibly "non-commercial research." Treat public redistribution/deployment of these specific weights as **not approved** until rights are confirmed in writing or the weights are replaced.

This matches `CURRENT_SYSTEM_AUDIT.md` §7 and is the authoritative record of that finding.

### 4.2 The organizer-local-inference nuance (does NOT clear the gate)

The target architecture moves indexing to an **organizer-local indexer**: the organizer runs inference on their own machine, over their own photos. That is a materially different — and more defensible — posture than the platform operator serving inference to the public.

**However:** the weights' license still governs *who may use the weights and for what*. Running them locally does not convert a non-commercial license into a commercial-use grant, and if the organizer is using the platform as part of a commercial/public offering the non-commercial restriction is still in play. The local-inference argument may reduce, but does not by itself eliminate, the risk.

> **BLOCKER — needs a real answer, not an assumption.** Whether organizer-local inference on these weights is permissible for this product's use must be confirmed in writing by the owner (with counsel). Do not launch on the assumption that "local = fine."

### 4.3 The gate, stated as a rule

> **Public, unrestricted automated biometric search stays DISABLED until one of the following is true, in writing:**
> 1. **Rights are confirmed** — explicit written confirmation that these specific weights may be used for this product's deployment model; **or**
> 2. **A permissively-licensed replacement model is adopted** — with its own **accuracy re-evaluation**, **privacy re-evaluation**, and **threshold re-calibration** (because, per §2, scores are not comparable across models, and detection/recognition quality differs).

Keep the model behind the existing swappable interface (already true). The gate is a deployment/launch decision, not a code change.

---

## 5. Candidate permissively-licensed alternatives (to EVALUATE — not endorsed)

These are starting points for investigation **only**. None is endorsed, none has been accuracy- or privacy-evaluated for this product, and each would require its own threshold re-calibration (§2) and a fresh license review of *its own* weights (a permissive code license does not guarantee permissive weights — verify the weight file, not just the repo).

| Candidate | Type | Why it's a candidate | What must be verified before use |
|---|---|---|---|
| **YuNet** (OpenCV Zoo) | Detector | Commonly cited as a permissively-licensed face **detector**; widely distributed with OpenCV | Exact weight license; detection quality at event scale; still needs a licensed **recognizer** to pair with |
| **OpenCV Zoo face recognition (SFace)** | Recognizer | Distributed in OpenCV Zoo alongside YuNet; intended for pairing | Exact weight license; recognition accuracy vs. ArcFace r50; embedding dimensionality + re-calibration |
| **Training/fine-tuning our own weights** | Both | The InsightFace *code* is MIT, so training original weights avoids the weight-license problem entirely | Training data rights and privacy; cost; accuracy; whether zero-budget makes this realistic |
| Other permissively-licensed open models | — | Market moves; re-survey at decision time | License of the **weights**, accuracy, privacy, maintenance |

> **Marked as needing evaluation, not a recommendation.** Treat this table as a research backlog. The InsightFace community itself points to permissively-licensed alternatives (e.g. YuNet) for commercial use; that is a lead to verify, not an endorsement to copy.

---

## 6. What was verified vs. not

**Verified (authoritative, 2026-12-09):**
- InsightFace **code is MIT**; **pretrained models are non-commercial research only**; model licenses apply separately from the MIT code license. Source: InsightFace PyPI page (`pypi.org/project/insightface/`), corroborated by the InsightFace model-zoo README and a third-party weight conversion.
- The exact models and HF source repos in use, embedding dimensionality (512-d), and L2-normalization — read directly from `backend/src/services/faceRecognition.js`.

**Not verified / open:**
- **BLOCKER:** whether any written grant exists (or can be obtained) permitting these weights in this deployment model. None is on file.
- **BLOCKER:** whether organizer-local inference materially changes the permission for this product — needs the owner + counsel.
- The precise weight licenses of every §5 alternative — each must be checked against the actual weight file at decision time.

**Sources:**
- https://pypi.org/project/insightface/
- https://github.com/deepinsight/insightface/blob/master/model_zoo/README.md
- https://huggingface.co/immich-app/buffalo_l
- https://huggingface.co/rupeshs/antelopev2 (third-party conversion noting the same restriction; secondary)
