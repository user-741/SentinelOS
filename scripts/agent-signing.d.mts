export const SIGNED_FILES: string[];
export const KEY_FILE: string;
export function canonical(buf: Buffer): Buffer;
export function sha256Hex(text: string): string;
export function buildCommandManifest(templates: { key: string; script: string; platforms?: string[]; parameters?: unknown[] }[]): string;
export function signFile(file: string, privateKeyPem: string | import("node:crypto").KeyObject): string;
export function checkSignatures(agentDir: string): string[];
export function publicKeyForms(pem: string): { xml: string; pem: string };
