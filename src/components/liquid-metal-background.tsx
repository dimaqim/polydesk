"use client";
import { useEffect, useRef } from "react";
import { fragment, vertex } from "./liquid-metal-source";
function renderer() {
  const scope = self as unknown as {
    onmessage: (event: MessageEvent) => void;
    postMessage: (data: unknown) => void;
    requestAnimationFrame?: (callback: FrameRequestCallback) => number;
    cancelAnimationFrame?: (id: number) => void;
  };
  let canvas: OffscreenCanvas, gl: WebGLRenderingContext, program: WebGLProgram;
  let frame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined,
    visible = false,
    reduced = false,
    ready = false,
    elapsed = 0,
    last = 0,
    announced = false;
  let time: WebGLUniformLocation | null;
  function stop() {
    if (frame !== undefined) scope.cancelAnimationFrame?.(frame);
    frame = undefined;
    clearTimeout(timer);
    timer = undefined;
  }
  function draw() {
    stop();
    if (!ready || !visible) return;
    const now = performance.now();
    if (!reduced && last) elapsed += ((now - last) / 1000) * 0.72;
    last = now;
    gl.uniform1f(time, elapsed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!announced) {
      scope.postMessage({
        state: "ready",
        animated: !reduced,
        width: canvas.width,
        height: canvas.height,
      });
      announced = true;
    }
    if (!reduced) {
      if (scope.requestAnimationFrame)
        frame = scope.requestAnimationFrame(draw);
      else timer = setTimeout(draw, 1000 / 60);
    }
  }
  scope.onmessage = ({ data }) => {
    try {
      if (data.type === "init") {
        canvas = data.canvas;
        const context = canvas.getContext("webgl", {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: "low-power",
        });
        if (!context) throw Error();
        gl = context as WebGLRenderingContext;
        const compile = (type: number, source: string) => {
          const shader = gl.createShader(type);
          if (!shader) throw Error();
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error();
          return shader;
        };
        const p = gl.createProgram();
        if (!p) throw Error();
        program = p;
        const v = compile(gl.VERTEX_SHADER, data.vertex),
          f = compile(gl.FRAGMENT_SHADER, data.fragment);
        gl.attachShader(p, v);
        gl.attachShader(p, f);
        gl.linkProgram(p);
        gl.deleteShader(v);
        gl.deleteShader(f);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error();
        gl.useProgram(p);
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 3, -1, -1, 3]),
          gl.STATIC_DRAW,
        );
        const location = gl.getAttribLocation(p, "a_position");
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
        const uniform = (name: string) => gl.getUniformLocation(p, name);
        gl.uniform2f(uniform("u_pointer"), 0.5, 0.5);
        gl.uniform1f(uniform("u_pointer_strength"), 0);
        gl.uniform1f(uniform("u_scale"), 0.92);
        gl.uniform1f(uniform("u_distortion"), 0.6);
        gl.uniform3fv(uniform("u_base"), [26 / 255, 26 / 255, 26 / 255]);
        gl.uniform3fv(uniform("u_metal"), [204 / 255, 208 / 255, 226 / 255]);
        gl.uniform3fv(uniform("u_highlight"), [1, 1, 1]);
        time = uniform("u_time");
        canvas.addEventListener("webglcontextlost", () => {
          ready = false;
          stop();
          scope.postMessage({ state: "fallback" });
        });
        ready = true;
      } else if (data.type === "resize") {
        announced = false;
        canvas.width = data.width;
        canvas.height = data.height;
        gl.viewport(0, 0, data.width, data.height);
        gl.uniform2f(
          gl.getUniformLocation(program, "u_resolution"),
          data.width,
          data.height,
        );
        draw();
      } else if (data.type === "visibility") {
        announced = false;
        visible = data.visible;
        reduced = data.reduced;
        last = 0;
        if (visible) draw();
        else {
          stop();
          scope.postMessage({ state: "paused", animated: false });
        }
      }
    } catch {
      ready = false;
      stop();
      scope.postMessage({ state: "fallback" });
    }
  };
}
export default function LiquidMetalBackground() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    root.replaceChildren(canvas);
    if (!canvas.transferControlToOffscreen || typeof Worker === "undefined") {
      root.dataset.state = "fallback";
      return;
    }
    let worker: Worker | undefined;
    const url = URL.createObjectURL(
      new Blob([`(${renderer.toString()})()`], { type: "text/javascript" }),
    );
    try {
      worker = new Worker(url);
      worker.onmessage = ({ data }) => {
        if (data.width && data.height)
          root.dataset.pixels = String(data.width * data.height);
        if (root.dataset.state !== data.state) root.dataset.state = data.state;
        if (root.dataset.animated !== String(!!data.animated))
          root.dataset.animated = String(!!data.animated);
      };
      worker.onerror = () => {
        root.dataset.state = "fallback";
        worker?.terminate();
      };
      const surface = canvas.transferControlToOffscreen();
      worker.postMessage({ type: "init", canvas: surface, vertex, fragment }, [
        surface,
      ]);
    } catch {
      root.dataset.state = "fallback";
      worker?.terminate();
      URL.revokeObjectURL(url);
      return;
    }
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const visibility = () =>
      worker?.postMessage({
        type: "visibility",
        visible: document.visibilityState === "visible",
        reduced: media.matches,
      });
    const resize = () => {
      const bounds = root.getBoundingClientRect();
      const scale = Math.min(
        1,
        Math.sqrt(64000 / Math.max(1, bounds.width * bounds.height)),
      );
      worker?.postMessage({
        type: "resize",
        width: Math.max(1, Math.floor(bounds.width * scale)),
        height: Math.max(1, Math.floor(bounds.height * scale)),
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    resize();
    visibility();
    document.addEventListener("visibilitychange", visibility);
    media.addEventListener("change", visibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      media.removeEventListener("change", visibility);
      worker?.terminate();
      URL.revokeObjectURL(url);
      root.replaceChildren();
    };
  }, []);
  return (
    <div
      ref={ref}
      className="liquid-metal-background"
      data-state="loading"
      aria-hidden="true"
    />
  );
}
