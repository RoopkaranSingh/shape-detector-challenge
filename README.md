# Shape Detection Challenge

## Overview

This project implements shape detection algorithms to identify and classify geometric shapes in images.

## Setup Instructions

### Prerequisites

- Node.js (version 16 or higher)
- npm or yarn package manager

### Installation

```bash
# Install dependencies
npm install

# Start development server
npm run dev
```

### Project Structure

```
shape-detector-main/
├── src/
│   ├── main.ts               # Shape detector implementation
│   ├── evaluation.ts         # Evaluation runner and scoring
│   ├── evaluation-utils.ts   # Metric helpers (IoU, precision/recall, etc.)
│   ├── evaluation-manager.ts # UI evaluation flow
│   ├── test-images-data.ts   # Embedded test images
│   └── style.css             # App styling
├── ground_truth.json         # Ground-truth annotations
├── index.html                # Application UI
└── README.md                 # This file
```

## Challenge Requirements

### Primary Task

The core implementation is `detectShapes()` in `ShapeDetector` (`src/main.ts`). This method should:

1. Analyze the provided `ImageData` object
2. Detect all geometric shapes present in the image
3. Classify each shape into one of the five required categories
4. Return detection results with specified format

### Implementation Location

```typescript
// File: src/main.ts
async detectShapes(imageData: ImageData): Promise<DetectionResult> {
  // Implemented in this project
}
```

## Approach Notes (Implemented)

`src/main.ts` uses a geometry-first pipeline:

1. Convert image pixels into a foreground mask using grayscale thresholding.
2. Extract connected components and compute region statistics (area, bounding box, center, perimeter).
3. Build convex hull and simplified polygon features per component.
4. Classify shape type using geometric heuristics (`vertices`, `solidity`, `circularity`, `aspectRatio`, `fillRatio`).
5. Output `DetectedShape[]` with confidence, area, center, and bounding box.
6. Render optional debug overlays (bbox + label) on the canvas for visual tuning.


## Test Images

The built-in dataset (`src/test-images-data.ts`) contains 10 test images with varying complexity:

1. **Simple shapes** - Clean, isolated geometric shapes
2. **Mixed scenes** - Multiple shapes in one image
3. **Complex scenarios** - Overlapping shapes, noise, rotated shapes
4. **Edge cases** - Very small shapes, partial occlusion
5. **Negative cases** - Images with no detectable shapes

See `ground_truth.json` for detailed expected outcomes for each test image.

## Evaluation Criteria

Your implementation will be assessed on:

### 1. Shape Detection Accuracy (40%)

- Correctly identifying all shapes present in test images
- Minimizing false positives (detecting shapes that aren't there)
- Handling various shape sizes, orientations, and positions

### 2. Classification Accuracy (30%)

- Correctly classifying detected shapes into the right categories
- Distinguishing between similar shapes (e.g., square vs. rectangle)
- Handling edge cases and ambiguous shapes

### 3. Precision Metrics (20%)

- **Bounding Box Accuracy**: IoU > 0.7 with expected bounding boxes
- **Center Point Accuracy**: < 10 pixels distance from expected centers
- **Area Calculation**: < 15% error from expected area values
- **Confidence Calibration**: Confidence scores should reflect actual accuracy

### 4. Code Quality & Performance (10%)

- Clean, readable, well-documented code
- Efficient algorithms (< 2000ms processing time per image)
- Proper error handling

## Requirement Alignment

- **Clean, readable, well-documented code**
  - Detection logic is split into focused helpers in `src/main.ts` (`createBinaryMask`, `extractComponents`, `classifyShape`, geometry utilities).
  - Feature naming is explicit (`solidity`, `circularity`, `fillRatio`, `aspectRatio`) to keep rules understandable.

- **Efficient algorithms (< 2000ms processing time per image)**
  - The pipeline is lightweight and mostly linear: mask creation, connected components, then geometric classification.
  - No external CV libraries are used; implementation relies on browser-native APIs and math operations.
  - `processingTime` is measured and returned in `DetectionResult` for each inference.

- **Proper error handling**
  - Image loading and test-image loading paths use guarded `try/catch` flows in `src/main.ts`.
  - Evaluation catches per-image failures in `src/evaluation.ts`, with UI-safe handling in `src/evaluation-manager.ts`.
  - UI fallback messages are shown for loading/evaluation failures instead of crashing the app.

## Implementation Guidelines

### Allowed Approaches

- Computer vision algorithms (edge detection, contour analysis)
- Mathematical shape analysis (geometric properties, ratios)
- Pattern recognition techniques
- Image processing operations
- Any algorithm you can implement from scratch

### Constraints

- No external computer vision libraries (OpenCV, etc.)
- Use only browser-native APIs and basic math operations
- No pre-trained machine learning models
- Work with the provided `ImageData` object format


## Testing Your Solution

1. Use the web interface to upload and test images.
2. Compare results against `ground_truth.json`.
3. Run selected/full evaluation from the UI.
4. Verify detection accuracy and confidence scores.
5. Check processing time performance.

### Quick Verification

```bash
npm run build
npm run dev
```

Expected outcome:

- `npm run build` completes without TypeScript/Vite errors.
- In the UI, test images load and detection results render with shape labels.
- Evaluation modal shows per-image metrics and overall grade.

## Submission Guidelines

Your final submission should include:

- Completed implementation in `src/main.ts`
- Any additional helper functions or classes you created
- Brief documentation of your approach (comments in code)
- Test results or performance notes (optional)
- See `SUBMISSION_NOTES.md` for an implementation summary and verification checklist.


