import { useEffect, useRef } from "react";
import type { Graphics3DMesh, GraphicsAsset } from "../types";
import { projectFaceUV, projectUV, type UVProjection } from "../mesh/uv";

interface ThreeDUVInspectorProps {
  mesh: Graphics3DMesh;
  asset?: GraphicsAsset;
  onChange: (uv: number[], faceUv: number[]) => void;
}

export function ThreeDUVInspector({ mesh, asset, onChange }: ThreeDUVInspectorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uv = mesh.geometry.uv ?? [];
  const faceUv = mesh.geometry.faceUv;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const draw = (image?: HTMLImageElement) => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#22252b";
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (image) context.drawImage(image, 0, 0, canvas.width, canvas.height);
      context.strokeStyle = "#f4c95d";
      context.lineWidth = 1;
      for (let offset = 0; offset + 2 < mesh.geometry.indices.length; offset += 3) {
        context.beginPath();
        for (let corner = 0; corner < 4; corner++) {
          const vertex = mesh.geometry.indices[offset + (corner % 3)];
          const cornerOffset = offset * 2 + (corner % 3) * 2;
          const x = (faceUv?.[cornerOffset] ?? uv[vertex * 2] ?? 0) * canvas.width;
          const y = (1 - (faceUv?.[cornerOffset + 1] ?? uv[vertex * 2 + 1] ?? 0)) * canvas.height;
          if (corner === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.stroke();
      }
    };
    if (asset?.type === "image") {
      const image = new Image();
      image.onload = () => draw(image);
      image.onerror = () => draw();
      image.src = asset.url;
    } else draw();
  }, [asset, faceUv, mesh.geometry.indices, uv]);

  const projections: UVProjection[] = ["box", "planar", "cylindrical", "spherical"];
  return (
    <details style={{ marginTop: 8 }}>
      <summary>UV editor</summary>
      <label style={{ display: "block", marginTop: 6 }}>
        Projection{" "}
        <select
          aria-label="UV projection"
          value=""
          onChange={event => {
            if (!event.target.value) return;
            const projection = event.target.value as UVProjection;
            onChange(
              projectUV(mesh.geometry.vertices, projection),
              projectFaceUV(mesh.geometry.vertices, mesh.geometry.indices, projection),
            );
          }}
        >
          <option value="">Choose projection</option>
          {projections.map(projection => (
            <option key={projection} value={projection}>
              {projection}
            </option>
          ))}
        </select>
      </label>
      <canvas
        ref={canvasRef}
        width={240}
        height={200}
        aria-label="UV island preview"
        style={{ display: "block", width: "100%", marginTop: 6, border: "1px solid #30343b" }}
      />
    </details>
  );
}
