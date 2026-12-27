import Fastify from "fastify";
import websocket from "@fastify/websocket";
import cors from "@fastify/cors";
import { chromium, type BrowserContext, type Page } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";

const app = Fastify({ logger: true, bodyLimit: 1024 * 1024 });
await app.register(cors, { origin: false });
await app.register(websocket);

const port = Number(process.env.PORT ?? 8787);
const dataDir = resolve(process.env.BROWSER_DATA_DIR ?? "./data/profiles");
const authToken = process.env.B_AUTH_TOKEN;
const contexts = new Map<string, BrowserContext>();
const pages = new Map<string, Page>();

function authorize(header?: string) {
  if (!authToken) throw new Error("B_AUTH_TOKEN must be configured");
  if (header !== `Bearer ${authToken}`) throw new Error("Unauthorized");
}
async function profile(profileId: string) {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(profileId)) throw new Error("Invalid profile id");
  let context = contexts.get(profileId);
  if (!context) {
    const dir = resolve(dataDir, profileId);
    if (!dir.startsWith(dataDir + "/")) throw new Error("Invalid profile path");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    context = await chromium.launchPersistentContext(dir, {
      headless: true, viewport: { width: 1440, height: 900 },
      args: ["--no-sandbox", "--disable-dev-shm-usage"]
    });
    contexts.set(profileId, context);
    context.on("page", page => pages.set(profileId, page));
  }
  let page = pages.get(profileId);
  if (!page || page.isClosed()) page = context.pages()[0] ?? await context.newPage();
  pages.set(profileId, page);
  return { context, page };
}
function fail(reply: any, error: unknown) {
  return reply.code(error instanceof Error && error.message === "Unauthorized" ? 401 : 400)
    .send({ error: error instanceof Error ? error.message : "Request failed" });
}
app.get("/health", async () => ({ ok: true, service: "b-server" }));
app.post("/v1/profiles/:profileId/navigate", async (request, reply) => {
  try {
    authorize(request.headers.authorization);
    const { profileId } = z.object({ profileId: z.string() }).parse(request.params);
    const { url } = z.object({ url: z.string().url() }).parse(request.body);
    const target = new URL(url);
    if (!["http:", "https:"].includes(target.protocol)) return reply.code(400).send({ error: "Only HTTP(S) URLs are supported" });
    const { page } = await profile(profileId);
    await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 45000 });
    return { url: page.url(), title: await page.title() };
  } catch (error) { return fail(reply, error); }
});
app.post("/v1/profiles/:profileId/input", async (request, reply) => {
  try {
    authorize(request.headers.authorization);
    const { profileId } = z.object({ profileId: z.string() }).parse(request.params);
    const msg = z.discriminatedUnion("type", [
      z.object({ type: z.literal("click"), x: z.number().min(0).max(10000), y: z.number().min(0).max(10000) }),
      z.object({ type: z.literal("scroll"), deltaX: z.number(), deltaY: z.number() }),
      z.object({ type: z.literal("type"), text: z.string().max(10000) })
    ]).parse(request.body);
    const { page } = await profile(profileId);
    if (msg.type === "click") await page.mouse.click(msg.x, msg.y);
    if (msg.type === "scroll") await page.mouse.wheel(msg.deltaX, msg.deltaY);
    if (msg.type === "type") await page.keyboard.type(msg.text);
    return { url: page.url(), title: await page.title() };
  } catch (error) { return fail(reply, error); }
});
app.get("/v1/profiles/:profileId/snapshot", async (request, reply) => {
  try {
    authorize(request.headers.authorization);
    const { profileId } = z.object({ profileId: z.string() }).parse(request.params);
    const { page } = await profile(profileId);
    return { url: page.url(), title: await page.title(), text: await page.locator("body").innerText().catch(() => "") };
  } catch (error) { return fail(reply, error); }
});
app.get("/v1/profiles/:profileId/screenshot", async (request, reply) => {
  try {
    authorize(request.headers.authorization);
    const { profileId } = z.object({ profileId: z.string() }).parse(request.params);
    const { page } = await profile(profileId);
    reply.header("content-type", "image/jpeg").send(await page.screenshot({ type: "jpeg", quality: 65 }));
  } catch (error) { return fail(reply, error); }
});
app.register(async instance => {
  instance.get("/v1/profiles/:profileId/events", { websocket: true }, (socket, request) => {
    try {
      authorize(request.headers.authorization);
      const { profileId } = z.object({ profileId: z.string() }).parse(request.params);
      socket.send(JSON.stringify({ type: "connected", profileId }));
      socket.on("message", async raw => {
        try {
          const msg = z.discriminatedUnion("type", [
            z.object({ type: z.literal("navigate"), url: z.string().url() }),
            z.object({ type: z.literal("click"), x: z.number().min(0), y: z.number().min(0) }),
            z.object({ type: z.literal("scroll"), deltaX: z.number(), deltaY: z.number() }),
            z.object({ type: z.literal("type"), text: z.string().max(10000) })
          ]).parse(JSON.parse(raw.toString()));
          const { page } = await profile(profileId);
          if (msg.type === "navigate") {
            const target = new URL(msg.url);
            if (!["http:", "https:"].includes(target.protocol)) throw new Error("Only HTTP(S) URLs are supported");
            await page.goto(target.href, { waitUntil: "domcontentloaded" });
          }
          if (msg.type === "click") await page.mouse.click(msg.x, msg.y);
          if (msg.type === "scroll") await page.mouse.wheel(msg.deltaX, msg.deltaY);
          if (msg.type === "type") await page.keyboard.type(msg.text);
          socket.send(JSON.stringify({ type: "state", url: page.url(), title: await page.title() }));
        } catch (error) { socket.send(JSON.stringify({ type: "error", message: error instanceof Error ? error.message : "Invalid event" })); }
      });
    } catch { socket.close(1008, "Unauthorized"); }
  });
});
await mkdir(dataDir, { recursive: true, mode: 0o700 });
await app.listen({ port, host: "0.0.0.0" });
