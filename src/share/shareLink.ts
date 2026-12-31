/** Puts a whole project into a link: JSON → deflate → base64url in the URL fragment. */
import type { CircuitState } from '../circuit/circuitTypes';
import { IS_STANDALONE, ONLINE_URL } from '../edition';

const HASH_PREFIX = '#project=';
const MAX_DECODED_BYTES = 8 * 1024 * 1024;
/** Some chat apps cut off links longer than this. */
export const LONG_LINK_LENGTH = 8000;

export interface SharedProject {
  projectName: string;
  workspace: Record<string, unknown>;
  circuit: CircuitState;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Block ids are random and barely compress; Blockly creates new ones when loading. */
function withoutBlockIds(block: unknown): unknown {
  if (!isObject(block)) return block;
  const { id: _id, ...rest } = block;
  const strip = (slot: unknown) =>
    isObject(slot)
      ? Object.fromEntries(
          Object.entries(slot).map(([k, v]) => [k, k === 'block' || k === 'shadow' ? withoutBlockIds(v) : v]),
        )
      : slot;
  if (isObject(rest.inputs)) {
    rest.inputs = Object.fromEntries(Object.entries(rest.inputs).map(([k, v]) => [k, strip(v)]));
  }
  if (rest.next) rest.next = strip(rest.next);
  return rest;
}

function compactWorkspace(workspace: Json): Json {
  const { blocks } = workspace;
  if (!isObject(blocks) || !Array.isArray(blocks.blocks)) return workspace;
  return { ...workspace, blocks: { ...blocks, blocks: blocks.blocks.map(withoutBlockIds) } };
}

function compactCircuit(circuit: CircuitState): CircuitState {
  const ids = new Map(circuit.components.map((c, i) => [c.id, `c${i}`]));
  const endpoint = (ep: { componentId: string; pinId: string }) => ({
    componentId: ids.get(ep.componentId) ?? ep.componentId,
    pinId: ep.pinId,
  });
  return {
    components: circuit.components.map((c) => ({ ...c, id: ids.get(c.id)! })),
    wires: circuit.wires.map((w, i) => ({ ...w, id: `w${i}`, from: endpoint(w.from), to: endpoint(w.to) })),
  };
}

async function pipe(
  bytes: Uint8Array<ArrayBuffer>,
  transform: CompressionStream | DecompressionStream,
  limit = Infinity,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      void reader.cancel();
      throw new Error('專案資料過大');
    }
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

export async function createShareLink(project: SharedProject): Promise<string> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('此瀏覽器版本過舊，無法產生分享連結，請改用「儲存」分享 .json 檔');
  }
  const json = JSON.stringify({
    v: 1,
    projectName: project.projectName,
    workspace: compactWorkspace(project.workspace),
    circuit: compactCircuit(project.circuit),
  });
  const packed = await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw'));
  let binary = '';
  for (const byte of packed) binary += String.fromCharCode(byte);
  const code = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  // The standalone edition's own address only works on this computer, so point to the online edition.
  const base = IS_STANDALONE ? ONLINE_URL : `${window.location.origin}${window.location.pathname}`;
  return `${base}${HASH_PREFIX}${code}`;
}

export function hasSharedProject(hash: string): boolean {
  return hash.startsWith(HASH_PREFIX);
}

/** Decodes a link. The caller must still validate the circuit and the workspace. */
export async function readShareHash(hash: string): Promise<Record<string, unknown>> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('此瀏覽器版本過舊，無法開啟分享連結，請更新瀏覽器');
  }
  let parsed: unknown;
  try {
    const code = hash.slice(HASH_PREFIX.length).trim().replace(/-/g, '+').replace(/_/g, '/');
    const packed = Uint8Array.from(atob(code), (ch) => ch.charCodeAt(0));
    const json = await pipe(packed, new DecompressionStream('deflate-raw'), MAX_DECODED_BYTES);
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    throw new Error('連結不完整或已損壞，請重新複製完整的連結');
  }
  if (!isObject(parsed) || !isObject(parsed.workspace)) throw new Error('連結中沒有專案資料');
  if (parsed.v !== 1) throw new Error('這個連結來自較新的版本，請先更新網頁');
  return parsed;
}
