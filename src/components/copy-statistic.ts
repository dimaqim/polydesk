function drawWrapped(
  context: CanvasRenderingContext2D,
  value: string,
  x: number,
  top: number,
  width: number,
) {
  let line = "";
  let y = top;
  for (const word of value.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > width) {
      context.fillText(line, x, y);
      y += 21;
      line = word;
    } else line = next;
  }
  context.fillText(line, x, y, width);
  return y;
}
async function renderImage(
  svg: SVGSVGElement,
  title: string,
  subtitle: string,
  scope: string,
) {
  const canvas = document.createElement("canvas");
  const width = 800;
  const height = 430;
  canvas.width = width * 3;
  canvas.height = height * 3;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Canvas unavailable");
  ctx.scale(3, 3);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#202736";
  ctx.font = "600 27px system-ui";
  ctx.fillText(title, 32, 46);
  ctx.font = "500 16px system-ui";
  ctx.fillText(subtitle, 32, 74, width - 64);
  ctx.fillStyle = "#505d70";
  ctx.font = "14px system-ui";
  const scopeEnd = drawWrapped(ctx, scope, 32, 102, width - 64);
  const source = svg.cloneNode(true) as SVGSVGElement;
  source.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  source.setAttribute("width", "736");
  source.setAttribute("height", "252");
  source
    .querySelectorAll("[data-interactive]")
    .forEach((node) => node.remove());
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(source)], {
      type: "image/svg+xml;charset=utf-8",
    }),
  );
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const top = Math.min(scopeEnd + 12, 162);
    ctx.drawImage(image, 32, top, 736, Math.min(252, height - top - 25));
  } finally {
    URL.revokeObjectURL(url);
  }
  ctx.font = "12px system-ui";
  ctx.fillText("PolyDesk", 32, height - 15);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error("PNG unavailable"))),
      "image/png",
    ),
  );
}

export async function copyStatistic(
  svg: SVGSVGElement,
  title: string,
  subtitle: string,
  scope: string,
) {
  const png = renderImage(svg, title, subtitle, scope);
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": png }),
      ]);
      return "Скопировано";
    } catch {
      // Saving the same PNG keeps the chart usable when a browser blocks image paste.
    }
  }
  const url = URL.createObjectURL(await png);
  const link = document.createElement("a");
  link.href = url;
  link.download = `PolyDesk — ${title}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "PNG скачан";
}
