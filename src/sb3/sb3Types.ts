/**
 * Scratch 3.0 project.json schema types (subset needed for .sb3 importing).
 */

export interface Sb3ProjectJson {
  targets: Sb3Target[];
  meta?: {
    semver?: string;
    vm?: string;
    agent?: string;
  };
}

export interface Sb3Target {
  isStage: boolean;
  name: string;
  variables: Record<string, [string, string | number | boolean]>;
  lists?: Record<string, [string, unknown[]]>;
  blocks: Record<string, Sb3Block | Sb3TopLevelPrimitive>;
}

export type Sb3TopLevelPrimitive = [number, ...unknown[]];

export interface Sb3Block {
  opcode: string;
  next: string | null;
  parent: string | null;
  inputs: Record<string, Sb3Input>;
  fields: Record<string, [unknown, (string | null)?]>;
  shadow: boolean;
  topLevel: boolean;
  x?: number;
  y?: number;
  mutation?: {
    tagName?: string;
    proccode?: string;
    argumentids?: string;
    argumentnames?: string;
    argumentdefaults?: string;
  };
}

/**
 * Scratch 3 input array:
 * [shadowStatus (1=shadow, 2=no shadow, 3=obscured shadow), valueOrBlockId, optionalShadowValue]
 */
export type Sb3Input = [number, string | Sb3Primitive | null, (string | Sb3Primitive | null)?];

/**
 * Scratch 3 inline literal primitive:
 * [typeTag, value, optionalVarId]
 * 4=number, 5=positive num, 6=positive int, 7=int, 8=angle, 9=color, 10=string, 11=broadcast, 12=variable, 13=list
 */
export type Sb3Primitive = [number, string | number, string?];

export interface Sb3TargetSummary {
  index: number;
  name: string;
  isStage: boolean;
  blockCount: number;
  topHatCount: number;
  variableCount: number;
}

export interface Sb3ImportResult {
  targetName: string;
  workspaceState: Record<string, unknown>;
  convertedBlocks: number;
  unsupportedOpcodes: string[];
  warnings: string[];
}
