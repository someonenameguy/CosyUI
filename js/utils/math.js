/**
 * CosyUI v2 - Math & Geometry Utilities
 * Coordinate transforms, grid snapping, cubic Bézier cables, and AABB calculations.
 */
export const MathUtils = {
  clamp(val, min, max) {
    return Math.min(Math.max(val, min), max);
  },

  snapToGrid(val, gridSize = 16) {
    return Math.round(val / gridSize) * gridSize;
  },

  distance(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return Math.hypot(dx, dy);
  },

  /**
   * Transform container-local screen coordinates to graph world coordinates
   */
  screenToWorld(screenX, screenY, panX, panY, zoom) {
    return {
      x: (screenX - panX) / zoom,
      y: (screenY - panY) / zoom
    };
  },

  /**
   * Transform graph world coordinates to container-local screen coordinates
   */
  worldToScreen(worldX, worldY, panX, panY, zoom) {
    return {
      x: worldX * zoom + panX,
      y: worldY * zoom + panY
    };
  },

  /**
   * Calculate smooth horizontal cubic Bézier SVG path between two world points
   */
  calculateCubicBezier(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = Math.abs(y2 - y1);
    const curvature = Math.max(Math.abs(dx) * 0.5, Math.min(140, 48 + dy * 0.25));
    const cp1x = x1 + curvature;
    const cp1y = y1;
    const cp2x = x2 - curvature;
    const cp2y = y2;

    return {
      path: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      cp1x, cp1y, cp2x, cp2y
    };
  },

  /**
   * Evaluate point on cubic Bézier at parameter t in [0, 1]
   */
  evaluateCubicBezier(t, x1, y1, cp1x, cp1y, cp2x, cp2y, x2, y2) {
    const u = 1 - t;
    const tt = t * t;
    const uu = u * u;
    const uuu = uu * u;
    const ttt = tt * t;

    return {
      x: uuu * x1 + 3 * uu * t * cp1x + 3 * u * tt * cp2x + ttt * x2,
      y: uuu * y1 + 3 * uu * t * cp1y + 3 * u * tt * cp2y + ttt * y2
    };
  },

  /**
   * Hit test a point against a cubic Bézier curve
   */
  hitTestBezier(px, py, x1, y1, x2, y2, threshold = 8, steps = 20) {
    const { cp1x, cp1y, cp2x, cp2y } = this.calculateCubicBezier(x1, y1, x2, y2);
    for (let i = 0; i <= steps; i++) {
      const pt = this.evaluateCubicBezier(i / steps, x1, y1, cp1x, cp1y, cp2x, cp2y, x2, y2);
      if (this.distance(px, py, pt.x, pt.y) <= threshold) {
        return true;
      }
    }
    return false;
  },

  /**
   * Axis-aligned bounding box for a collection of nodes
   */
  calculateAABB(nodes, padding = 60) {
    if (!nodes || nodes.length === 0) {
      return {
        minX: -padding,
        minY: -padding,
        maxX: 400 + padding,
        maxY: 300 + padding,
        width: 400 + padding * 2,
        height: 300 + padding * 2,
        centerX: 200,
        centerY: 150
      };
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const node of nodes) {
      const w = node.width || 240;
      const h = node.height || 160;
      if (node.x < minX) minX = node.x;
      if (node.y < minY) minY = node.y;
      if (node.x + w > maxX) maxX = node.x + w;
      if (node.y + h > maxY) maxY = node.y + h;
    }

    minX -= padding;
    minY -= padding;
    maxX += padding;
    maxY += padding;

    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);

    return {
      minX, minY, maxX, maxY,
      width, height,
      centerX: minX + width / 2,
      centerY: minY + height / 2
    };
  },

  /**
   * Check whether two rectangles overlap (for marquee box selection)
   */
  rectsIntersect(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
};
