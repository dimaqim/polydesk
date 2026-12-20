"use client";
import { useEffect, type RefObject } from "react";
import { ribbonFragment, ribbonUniforms } from "@/domain/ribbon-field";

function renderer() {
  const scope = self as unknown as {
    onmessage: (event: MessageEvent) => void;
    postMessage: (data: unknown) => void;
    requestAnimationFrame?: (callback: FrameRequestCallback) => number;
    cancelAnimationFrame?: (id: number) => void;
  };
  const field = new OffscreenCanvas(1, 1);
  const gl = field.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) {
    scope.postMessage({ state: "fallback" });
    return;
  }
  let outputs: {
    canvas: OffscreenCanvas;
    ctx: OffscreenCanvasRenderingContext2D;
  }[] = [];
  let timer: number | undefined,
    timeout: ReturnType<typeof setTimeout> | undefined;
  let active = false,
    reduced = false,
    time = 0,
    last: number | undefined,
    ready = false;
  let clock: WebGLUniformLocation | null,
    resolution: WebGLUniformLocation | null;
  function cancel() {
    if (timer !== undefined) scope.cancelAnimationFrame?.(timer);
    clearTimeout(timeout);
    timer = undefined;
    timeout = undefined;
  }
  function draw(now: number) {
    if (!active || !ready) return;
    if (!reduced && last !== undefined) time += (now - last) / 1000;
    last = now;
    gl!.uniform1f(clock, time);
    gl!.uniform2f(resolution, field.width, field.height);
    gl!.viewport(0, 0, field.width, field.height);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    for (const output of outputs)
      output.ctx.drawImage(
        field,
        0,
        0,
        output.canvas.width,
        output.canvas.height,
      );
    if (!reduced) {
      if (scope.requestAnimationFrame)
        timer = scope.requestAnimationFrame(draw);
      else timeout = setTimeout(() => draw(performance.now()), 1000 / 60);
    }
  }
  scope.onmessage = ({ data }) => {
    try {
      if (data.type !== "init" && !ready) return;
      if (data.type === "init") {
        outputs = data.canvases.map((canvas: OffscreenCanvas) => {
          const ctx = canvas.getContext("2d", { alpha: false });
          if (!ctx) throw Error();
          return { canvas, ctx };
        });
        const compile = (type: number, source: string) => {
          const shader = gl.createShader(type);
          if (!shader) throw Error();
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error();
          return shader;
        };
        const vertex = compile(
            gl.VERTEX_SHADER,
            "attribute vec2 a_position;void main(){gl_Position=vec4(a_position,0.0,1.0);}",
          ),
          fragment = compile(gl.FRAGMENT_SHADER, data.fragment),
          program = gl.createProgram();
        if (!program) throw Error();
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error();
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 3, -1, -1, 3]),
          gl.STATIC_DRAW,
        );
        const attr = gl.getAttribLocation(program, "a_position");
        gl.enableVertexAttribArray(attr);
        gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0);
        const uniform = (name: string) => gl.getUniformLocation(program, name);
        clock = uniform("u_time");
        resolution = uniform("u_resolution");
        gl.uniform3fv(uniform("u_colors[0]"), data.uniforms.colors);
        gl.uniform3fv(uniform("u_divisions"), data.uniforms.divisions);
        gl.uniform1f(uniform("u_softness"), data.uniforms.softness);
        gl.uniform1f(uniform("u_wave"), data.uniforms.wave);
        gl.uniform1f(uniform("u_angle"), data.uniforms.angle);
        field.addEventListener("webglcontextlost", () => {
          ready = false;
          cancel();
          scope.postMessage({ state: "fallback", animated: false });
        });
        ready = true;
      } else if (data.type === "resize") {
        for (let i = 0; i < outputs.length; i++) {
          outputs[i].canvas.width = data.sizes[i].width;
          outputs[i].canvas.height = data.sizes[i].height;
        }
        field.width = data.sizes[0].width;
        field.height = data.sizes[0].height;
        cancel();
        last = undefined;
        draw(performance.now());
      } else if (data.type === "visibility") {
        cancel();
        active = data.visible;
        reduced = data.reduced;
        last = undefined;
        draw(performance.now());
        scope.postMessage({
          state: active ? "ready" : "paused",
          animated: active && !reduced,
          pixels: field.width * field.height,
        });
      }
    } catch {
      ready = false;
      cancel();
      scope.postMessage({ state: "fallback", animated: false });
    }
  };
}

/** Four cards share one GPU field and animation clock. No React render or layout read per frame. */
export function useRibbonField(
  ref: RefObject<HTMLDivElement | null>,
  count: number,
) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const cards = [...root.querySelectorAll<HTMLElement>(".metric-card")];
    if (!cards.length) return;
    root.dataset.ribbonState = "loading";
    const canvases = cards.map((card) => {
      const canvas = document.createElement("canvas");
      canvas.className = "metric-ribbon-canvas";
      canvas.setAttribute("aria-hidden", "true");
      card.prepend(canvas);
      return canvas;
    });
    if (
      typeof Worker === "undefined" ||
      !canvases.every((c) => c.transferControlToOffscreen)
    ) {
      root.dataset.ribbonState = "fallback";
      return () => canvases.forEach((c) => c.remove());
    }
    const url = URL.createObjectURL(
      new Blob([`(${renderer.toString()})()`], { type: "text/javascript" }),
    );
    let worker: Worker | undefined;
    try {
      worker = new Worker(url);
      const surfaces = canvases.map((c) => c.transferControlToOffscreen());
      worker.postMessage(
        {
          type: "init",
          canvases: surfaces,
          fragment: ribbonFragment,
          uniforms: ribbonUniforms(),
        },
        surfaces,
      );
    } catch {
      worker?.terminate();
      root.dataset.ribbonState = "fallback";
      URL.revokeObjectURL(url);
      canvases.forEach((c) => c.remove());
      return;
    }
    const runningWorker = worker;
    runningWorker.onmessage = ({ data }) => {
      root.dataset.ribbonState = data.state;
      root.dataset.ribbonAnimated = String(!!data.animated);
      if (data.pixels) root.dataset.ribbonPixels = String(data.pixels);
    };
    runningWorker.onerror = () => {
      root.dataset.ribbonState = "fallback";
      runningWorker.terminate();
    };
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const visibility = () =>
      runningWorker.postMessage({
        type: "visibility",
        visible: document.visibilityState === "visible",
        reduced: media.matches,
      });
    const resize = () => {
      const sizes = cards.map((card) => {
        const r = card.getBoundingClientRect();
        const scale = Math.min(
          1,
          Math.sqrt(96000 / Math.max(1, r.width * r.height)),
        );
        return {
          width: Math.max(1, Math.floor(r.width * scale)),
          height: Math.max(1, Math.floor(r.height * scale)),
        };
      });
      runningWorker.postMessage({ type: "resize", sizes });
      visibility();
    };
    const observer = new ResizeObserver(resize);
    cards.forEach((c) => observer.observe(c));
    resize();
    visibility();
    document.addEventListener("visibilitychange", visibility);
    media.addEventListener("change", visibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      media.removeEventListener("change", visibility);
      runningWorker.terminate();
      URL.revokeObjectURL(url);
      canvases.forEach((c) => c.remove());
    };
  }, [ref, count]);
}
