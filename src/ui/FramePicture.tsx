import { useEffect, useRef } from "react";
import type { Doc, El } from "../document/types";
import { drawElement } from "../canvas/render";

/**
 * A small picture of a frame or a scene, drawn whole and centred in a box of this size: the page strip's pages
 * and the scenes in Media's grid (#529) use this one piece.
 */
export default function FramePicture({ doc, frame, width, height, pad = 0, className }: { doc: Doc; frame: El; width: number; height: number; pad?: number; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);
    const scale = Math.min((width - pad * 2) / Math.max(1, frame.width), (height - pad * 2) / Math.max(1, frame.height));
    ctx.translate((width - frame.width * scale) / 2, (height - frame.height * scale) / 2);
    ctx.scale(scale, scale);
    drawElement(ctx, doc, { ...frame, x: 0, y: 0 }, 0, 0);
    ctx.restore();
  }, [doc, frame, width, height, pad]);

  return <canvas ref={canvasRef} className={className} style={className ? undefined : { width, height }} aria-hidden />;
}
