import "./style.css";
import { SelectionManager } from "./ui-utils.js";
import { EvaluationManager } from "./evaluation-manager.js";

export interface Point {
  x: number;
  y: number;
}

export interface DetectedShape {
  type: "circle" | "triangle" | "rectangle" | "pentagon" | "star";
  confidence: number;
  boundingBox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  center: Point;
  area: number;
}

export interface DetectionResult {
  shapes: DetectedShape[];
  processingTime: number;
  imageWidth: number;
  imageHeight: number;
}

type ShapeKind = DetectedShape["type"];

interface ComponentStats {
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  sumX: number;
  sumY: number;
  perimeter: number;
  boundaryPoints: Point[];
}

export class ShapeDetector {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private readonly shapeColors: Record<ShapeKind, string> = {
    circle: "#1f77b4",
    triangle: "#2ca02c",
    rectangle: "#ff7f0e",
    pentagon: "#9467bd",
    star: "#d62728",
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
  }

  /**
   * MAIN ALGORITHM TO IMPLEMENT
   * Method for detecting shapes in an image
   * @param imageData - ImageData from canvas
   * @returns Promise<DetectionResult> - Detection results
   *
   * TODO: Implement shape detection algorithm here
   */
  async detectShapes(imageData: ImageData): Promise<DetectionResult> {
    const startTime = performance.now();
    const { width, height } = imageData;
    const mask = this.createBinaryMask(imageData);
    const components = this.extractComponents(mask, width, height);
    const imageArea = width * height;
    const minComponentArea = Math.max(120, Math.floor(imageArea * 0.0012));
    const shapes: DetectedShape[] = [];

    for (const component of components) {
      if (component.area < minComponentArea) {
        continue;
      }

      const boundingWidth = component.maxX - component.minX + 1;
      const boundingHeight = component.maxY - component.minY + 1;
      const boundingArea = boundingWidth * boundingHeight;
      const fillRatio = component.area / Math.max(1, boundingArea);
      const minDimension = Math.min(boundingWidth, boundingHeight);
      const elongation =
        Math.max(boundingWidth, boundingHeight) / Math.max(1, minDimension);

      // Thin lines and text have very small fill ratio in their bounding boxes.
      if (fillRatio < 0.16) {
        continue;
      }

      // Reject tiny glyph-like components and highly elongated fragments.
      if (minDimension < 8 || (elongation > 5 && fillRatio < 0.4)) {
        continue;
      }

      const center = {
        x: component.sumX / component.area,
        y: component.sumY / component.area,
      };

      const hull = this.convexHull(component.boundaryPoints);
      if (hull.length < 3) {
        continue;
      }

      const hullArea = Math.abs(this.polygonArea(hull));
      if (hullArea <= 0) {
        continue;
      }

      const solidity = component.area / hullArea;
      const aspectRatio = boundingWidth / Math.max(1, boundingHeight);
      const boundaryCircularity =
        (4 * Math.PI * component.area) /
        Math.max(1, component.perimeter * component.perimeter);
      const hullPerimeter = this.polygonPerimeter(hull);
      const hullCircularity =
        (4 * Math.PI * component.area) /
        Math.max(1, hullPerimeter * hullPerimeter);
      const circularity = Math.max(boundaryCircularity, hullCircularity * 0.9);
      const simplifiedHull = this.simplifyClosedPolygon(
        hull,
        Math.max(1.5, Math.min(6, Math.sqrt(component.area) * 0.08))
      );
      const vertices = simplifiedHull.length;

      const classification = this.classifyShape({
        vertices,
        solidity,
        circularity,
        aspectRatio,
        fillRatio,
      });

      if (!classification) {
        continue;
      }

      shapes.push({
        type: classification.type,
        confidence: classification.confidence,
        boundingBox: {
          x: component.minX,
          y: component.minY,
          width: boundingWidth,
          height: boundingHeight,
        },
        center,
        area: component.area,
      });
    }

    shapes.sort((a, b) => b.area - a.area);

    const processingTime = performance.now() - startTime;

    return {
      shapes,
      processingTime,
      imageWidth: width,
      imageHeight: height,
    };
  }

  private createBinaryMask(imageData: ImageData): Uint8Array {
    const { data, width, height } = imageData;
    const totalPixels = width * height;
    const grayscale = new Uint8Array(totalPixels);
    let sumGray = 0;

    for (let i = 0; i < totalPixels; i++) {
      const offset = i * 4;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      grayscale[i] = gray;
      sumGray += gray;
    }

    const meanGray = sumGray / Math.max(1, totalPixels);
    const threshold = Math.max(75, Math.min(120, meanGray * 0.72));
    const mask = new Uint8Array(totalPixels);

    for (let i = 0; i < totalPixels; i++) {
      const alpha = data[i * 4 + 3];
      mask[i] = alpha > 20 && grayscale[i] <= threshold ? 1 : 0;
    }

    return mask;
  }

  private extractComponents(
    mask: Uint8Array,
    width: number,
    height: number
  ): ComponentStats[] {
    const visited = new Uint8Array(mask.length);
    const components: ComponentStats[] = [];
    const neighbors = [
      [-1, -1],
      [0, -1],
      [1, -1],
      [-1, 0],
      [1, 0],
      [-1, 1],
      [0, 1],
      [1, 1],
    ] as const;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const startIndex = y * width + x;
        if (mask[startIndex] === 0 || visited[startIndex] === 1) {
          continue;
        }

        const stack = [startIndex];
        visited[startIndex] = 1;

        const component: ComponentStats = {
          area: 0,
          minX: x,
          minY: y,
          maxX: x,
          maxY: y,
          sumX: 0,
          sumY: 0,
          perimeter: 0,
          boundaryPoints: [],
        };

        while (stack.length > 0) {
          const current = stack.pop();
          if (current === undefined) {
            continue;
          }

          const cx = current % width;
          const cy = Math.floor(current / width);

          component.area++;
          component.sumX += cx;
          component.sumY += cy;
          component.minX = Math.min(component.minX, cx);
          component.minY = Math.min(component.minY, cy);
          component.maxX = Math.max(component.maxX, cx);
          component.maxY = Math.max(component.maxY, cy);

          let isBoundary = false;
          const left = cx > 0 ? mask[current - 1] : 0;
          const right = cx < width - 1 ? mask[current + 1] : 0;
          const up = cy > 0 ? mask[current - width] : 0;
          const down = cy < height - 1 ? mask[current + width] : 0;
          const perimeterContribution =
            (left === 0 ? 1 : 0) +
            (right === 0 ? 1 : 0) +
            (up === 0 ? 1 : 0) +
            (down === 0 ? 1 : 0);

          if (perimeterContribution > 0) {
            component.perimeter += perimeterContribution;
            isBoundary = true;
          }

          for (const [dx, dy] of neighbors) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
              continue;
            }

            const nextIndex = ny * width + nx;
            if (mask[nextIndex] === 1 && visited[nextIndex] === 0) {
              visited[nextIndex] = 1;
              stack.push(nextIndex);
            }
          }

          if (isBoundary) {
            component.boundaryPoints.push({ x: cx, y: cy });
          }
        }

        components.push(component);
      }
    }

    return components;
  }

  private classifyShape(features: {
    vertices: number;
    solidity: number;
    circularity: number;
    aspectRatio: number;
    fillRatio: number;
  }): { type: ShapeKind; confidence: number } | null {
    const { vertices, solidity, circularity, aspectRatio, fillRatio } = features;

    if (
      solidity < 0.82 &&
      fillRatio < 0.55 &&
      circularity <= 0.72 &&
      vertices >= 4 &&
      vertices <= 8
    ) {
      const confidence = 0.62 + 0.3 * this.clamp((0.9 - solidity) / 0.35, 0, 1);
      return { type: "star", confidence: this.clamp(confidence, 0.55, 0.95) };
    }

    if (
      circularity >= 0.68 &&
      aspectRatio >= 0.7 &&
      aspectRatio <= 1.32 &&
      solidity >= 0.86 &&
      fillRatio >= 0.52
    ) {
      const circleScore =
        0.4 * this.clamp((circularity - 0.62) / 0.32, 0, 1) +
        0.35 * (1 - this.clamp(Math.abs(1 - aspectRatio) / 0.34, 0, 1)) +
        0.25 * this.clamp((solidity - 0.82) / 0.18, 0, 1);
      return {
        type: "circle",
        confidence: this.clamp(0.58 + 0.37 * circleScore, 0.55, 0.98),
      };
    }

    if (
      aspectRatio >= 0.78 &&
      aspectRatio <= 1.24 &&
      fillRatio >= 0.68 &&
      fillRatio <= 0.86 &&
      solidity >= 0.9 &&
      circularity >= 0.56
    ) {
      const confidence =
        0.62 +
        0.2 * this.clamp((circularity - 0.52) / 0.25, 0, 1) +
        0.18 * (1 - this.clamp(Math.abs(1 - aspectRatio) / 0.28, 0, 1));
      return {
        type: "circle",
        confidence: this.clamp(confidence, 0.58, 0.93),
      };
    }

    if (vertices === 3) {
      const confidence =
        0.6 +
        0.25 * this.clamp(solidity, 0, 1) +
        0.1 * this.clamp(fillRatio / 0.6, 0, 1);
      return { type: "triangle", confidence: this.clamp(confidence, 0.55, 0.95) };
    }

    if (
      (vertices === 4 || (vertices === 5 && solidity > 0.95 && fillRatio > 0.72)) &&
      (circularity < 0.84 || Math.abs(1 - aspectRatio) > 0.14)
    ) {
      const confidence =
        0.6 +
        0.22 * this.clamp(solidity, 0, 1) +
        0.13 * this.clamp(fillRatio / 0.75, 0, 1);
      return {
        type: "rectangle",
        confidence: this.clamp(confidence, 0.55, 0.97),
      };
    }

    if (vertices === 5 && solidity >= 0.84) {
      const confidence =
        0.58 +
        0.24 * this.clamp(solidity, 0, 1) +
        0.16 * this.clamp(fillRatio / 0.8, 0, 1);
      return { type: "pentagon", confidence: this.clamp(confidence, 0.55, 0.96) };
    }

    if (
      vertices >= 5 &&
      circularity >= 0.62 &&
      solidity >= 0.84 &&
      aspectRatio >= 0.68 &&
      aspectRatio <= 1.38 &&
      fillRatio >= 0.5
    ) {
      const vertexPenalty = vertices <= 5 ? 0.08 : 0;
      const fallbackCircleConfidence =
        0.55 + 0.35 * this.clamp((circularity - 0.58) / 0.34, 0, 1) - vertexPenalty;
      return {
        type: "circle",
        confidence: this.clamp(fallbackCircleConfidence, 0.55, 0.94),
      };
    }

    return null;
  }

  private convexHull(points: Point[]): Point[] {
    if (points.length <= 1) {
      return points;
    }

    const unique = Array.from(
      new Map(points.map((p) => [`${p.x},${p.y}`, p])).values()
    ).sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));

    if (unique.length <= 2) {
      return unique;
    }

    const cross = (o: Point, a: Point, b: Point): number =>
      (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

    const lower: Point[] = [];
    for (const p of unique) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
        lower.pop();
      }
      lower.push(p);
    }

    const upper: Point[] = [];
    for (let i = unique.length - 1; i >= 0; i--) {
      const p = unique[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
        upper.pop();
      }
      upper.push(p);
    }

    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  private polygonArea(points: Point[]): number {
    if (points.length < 3) {
      return 0;
    }

    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const current = points[i];
      const next = points[(i + 1) % points.length];
      area += current.x * next.y - next.x * current.y;
    }
    return area / 2;
  }

  private polygonPerimeter(points: Point[]): number {
    if (points.length < 2) {
      return 0;
    }

    let perimeter = 0;
    for (let i = 0; i < points.length; i++) {
      const current = points[i];
      const next = points[(i + 1) % points.length];
      perimeter += Math.hypot(next.x - current.x, next.y - current.y);
    }

    return perimeter;
  }

  private simplifyClosedPolygon(points: Point[], epsilon: number): Point[] {
    if (points.length <= 3) {
      return points;
    }

    const open = points.concat(points[0]);
    const simplifiedOpen = this.ramerDouglasPeucker(open, epsilon);

    if (simplifiedOpen.length < 4) {
      return points;
    }

    const simplified = simplifiedOpen.slice(0, -1);
    return simplified.length >= 3 ? simplified : points;
  }

  private ramerDouglasPeucker(points: Point[], epsilon: number): Point[] {
    if (points.length < 3) {
      return points;
    }

    let maxDistance = 0;
    let index = 0;
    const start = points[0];
    const end = points[points.length - 1];

    for (let i = 1; i < points.length - 1; i++) {
      const distance = this.pointToSegmentDistance(points[i], start, end);
      if (distance > maxDistance) {
        index = i;
        maxDistance = distance;
      }
    }

    if (maxDistance > epsilon) {
      const first = this.ramerDouglasPeucker(points.slice(0, index + 1), epsilon);
      const second = this.ramerDouglasPeucker(points.slice(index), epsilon);
      return first.slice(0, -1).concat(second);
    }

    return [start, end];
  }

  private pointToSegmentDistance(point: Point, a: Point, b: Point): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;

    if (dx === 0 && dy === 0) {
      return Math.hypot(point.x - a.x, point.y - a.y);
    }

    const t = this.clamp(
      ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy),
      0,
      1
    );
    const projX = a.x + t * dx;
    const projY = a.y + t * dy;
    return Math.hypot(point.x - projX, point.y - projY);
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }

  loadImage(file: File): Promise<ImageData> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        this.canvas.width = img.width;
        this.canvas.height = img.height;
        this.ctx.drawImage(img, 0, 0);
        const imageData = this.ctx.getImageData(0, 0, img.width, img.height);
        resolve(imageData);
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  renderDetections(shapes: DetectedShape[]): void {
    this.ctx.save();
    this.ctx.lineWidth = 2;
    this.ctx.font = "12px Arial";

    for (const shape of shapes) {
      const color = this.shapeColors[shape.type] ?? "#000000";
      const { x, y, width, height } = shape.boundingBox;

      this.ctx.strokeStyle = color;
      this.ctx.strokeRect(x, y, width, height);

      this.ctx.fillStyle = color;
      this.ctx.beginPath();
      this.ctx.arc(shape.center.x, shape.center.y, 2.5, 0, Math.PI * 2);
      this.ctx.fill();

      const label = `${shape.type} ${(shape.confidence * 100).toFixed(0)}%`;
      this.ctx.fillText(label, x, Math.max(12, y - 4));
    }

    this.ctx.restore();
  }
}

class ShapeDetectionApp {
  private detector: ShapeDetector;
  private imageInput: HTMLInputElement;
  private resultsDiv: HTMLDivElement;
  private testImagesDiv: HTMLDivElement;
  private evaluateButton: HTMLButtonElement;
  private evaluationResultsDiv: HTMLDivElement;
  private selectionManager: SelectionManager;
  private evaluationManager: EvaluationManager;

  constructor() {
    const canvas = document.getElementById(
      "originalCanvas"
    ) as HTMLCanvasElement;
    this.detector = new ShapeDetector(canvas);

    this.imageInput = document.getElementById("imageInput") as HTMLInputElement;
    this.resultsDiv = document.getElementById("results") as HTMLDivElement;
    this.testImagesDiv = document.getElementById(
      "testImages"
    ) as HTMLDivElement;
    this.evaluateButton = document.getElementById(
      "evaluateButton"
    ) as HTMLButtonElement;
    this.evaluationResultsDiv = document.getElementById(
      "evaluationResults"
    ) as HTMLDivElement;

    this.selectionManager = new SelectionManager();
    this.evaluationManager = new EvaluationManager(
      this.detector,
      this.evaluateButton,
      this.evaluationResultsDiv
    );

    this.setupEventListeners();
    this.loadTestImages().catch(console.error);
  }

  private setupEventListeners(): void {
    this.imageInput.addEventListener("change", async (event) => {
      const file = (event.target as HTMLInputElement).files?.[0];
      if (file) {
        await this.processImage(file);
      }
    });

    this.evaluateButton.addEventListener("click", async () => {
      const selectedImages = this.selectionManager.getSelectedImages();
      await this.evaluationManager.runSelectedEvaluation(selectedImages);
    });
  }

  private async processImage(file: File): Promise<void> {
    try {
      this.resultsDiv.innerHTML = "<p>Processing...</p>";

      const imageData = await this.detector.loadImage(file);
      const results = await this.detector.detectShapes(imageData);

      this.detector.renderDetections(results.shapes);
      this.displayResults(results);
    } catch (error) {
      this.resultsDiv.innerHTML = `<p>Error: ${error}</p>`;
    }
  }

  private displayResults(results: DetectionResult): void {
    const { shapes, processingTime } = results;

    let html = `
      <p><strong>Processing Time:</strong> ${processingTime.toFixed(2)}ms</p>
      <p><strong>Shapes Found:</strong> ${shapes.length}</p>
    `;

    if (shapes.length > 0) {
      html += "<h4>Detected Shapes:</h4><ul>";
      shapes.forEach((shape) => {
        html += `
          <li>
            <strong>${
              shape.type.charAt(0).toUpperCase() + shape.type.slice(1)
            }</strong><br>
            Confidence: ${(shape.confidence * 100).toFixed(1)}%<br>
            Center: (${shape.center.x.toFixed(1)}, ${shape.center.y.toFixed(
          1
        )})<br>
            Area: ${shape.area.toFixed(1)}px²
          </li>
        `;
      });
      html += "</ul>";
    } else {
      html += "<p>No shapes detected.</p>";
    }

    this.resultsDiv.innerHTML = html;
  }

  private async loadTestImages(): Promise<void> {
    try {
      const module = await import("./test-images-data.js");
      const testImages = module.testImages;
      const imageNames = module.getAllTestImageNames();

      let html =
        '<h4>Click to upload your own image or use test images for detection. Right-click test images to select/deselect for evaluation:</h4><div class="evaluation-controls"><button id="selectAllBtn">Select All</button><button id="deselectAllBtn">Deselect All</button><span class="selection-info">0 images selected</span></div><div class="test-images-grid">';

      // Add upload functionality as first grid item
      html += `
        <div class="test-image-item upload-item" onclick="triggerFileUpload()">
          <div class="upload-icon">📁</div>
          <div class="upload-text">Upload Image</div>
          <div class="upload-subtext">Click to select file</div>
        </div>
      `;

      imageNames.forEach((imageName) => {
        const dataUrl = testImages[imageName as keyof typeof testImages];
        const displayName = imageName
          .replace(/[_-]/g, " ")
          .replace(/\.(svg|png)$/i, "");
        html += `
          <div class="test-image-item" data-image="${imageName}" 
               onclick="loadTestImage('${imageName}', '${dataUrl}')" 
               oncontextmenu="toggleImageSelection(event, '${imageName}')">
            <img src="${dataUrl}" alt="${imageName}">
            <div>${displayName}</div>
          </div>
        `;
      });

      html += "</div>";
      this.testImagesDiv.innerHTML = html;

      this.selectionManager.setupSelectionControls();

      (window as any).loadTestImage = async (name: string, dataUrl: string) => {
        try {
          const response = await fetch(dataUrl);
          const blob = await response.blob();
          const file = new File([blob], name, { type: "image/svg+xml" });

          const imageData = await this.detector.loadImage(file);
          const results = await this.detector.detectShapes(imageData);
          this.detector.renderDetections(results.shapes);
          this.displayResults(results);

          console.log(`Loaded test image: ${name}`);
        } catch (error) {
          console.error("Error loading test image:", error);
        }
      };

      (window as any).toggleImageSelection = (
        event: MouseEvent,
        imageName: string
      ) => {
        event.preventDefault();
        this.selectionManager.toggleImageSelection(imageName);
      };

      // Add upload functionality
      (window as any).triggerFileUpload = () => {
        this.imageInput.click();
      };
    } catch (error) {
      this.testImagesDiv.innerHTML = `
        <p>Test images not available. Run 'node convert-svg-to-png.js' to generate test image data.</p>
        <p>SVG files are available in the test-images/ directory.</p>
      `;
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  new ShapeDetectionApp();
});
